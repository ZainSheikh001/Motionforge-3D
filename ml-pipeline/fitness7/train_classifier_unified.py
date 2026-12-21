"""
One exercise classifier for the app — one data source per class:

  squat, dumbbell_bicep_curl, pushup,         Multi-View Raw Video Dataset of Seven Fitness
  dumbbell_side_bend (front view only),       Exercises (Mendeley, doi:10.17632/kgbb3yn47p.2,
  dumbbell_bent_over_row                      CC BY 4.0) — good AND bad form, all subjects
  deadlift, hip_thrust                        Kaggle frame sequences (extract_kaggle.py), the
                                              only remaining non-video-dataset source: the
                                              video dataset has no deadlift / hip thrust

Every feature comes from the app's own calculateAllAngles() (angles.csv, replay_angles.mjs).
No image-dataset squat / curl / push-up rows anywhere (asserted). No plank / leg raises —
the classifier only ever outputs selectable exercises.

Only frames from inside a rep are used: the exercise's mover (movementSpecs.js, exported by
dump_movers.mjs) at least IN_REP_FRACTION of the way from its start band to its working end,
so standing / resting frames aren't labelled as an exercise.

Splits are by subject (video dataset) or by clip (Kaggle), never by frame. The configuration
(feature set × tree depth) is chosen on subject-grouped 5-fold cross-validation; the shipped
model is then trained on all subjects. Reports: per-class and per-view held-out accuracy,
the image↔video domain check, deadlift / hip-thrust accuracy vs the retired model.

  python train_classifier_unified.py            → utils/exerciseClassifierModel.json
  python train_classifier_unified.py --report    (cross-validation only, writes nothing)
  python train_classifier_unified.py --other     experiment: + an "other" rejection class (the
        dataset's shoulder + tricep folders, frames while the arms move), same config as the
        shipped model; compares held-out per-class accuracy with / without it and writes
        other/exerciseClassifierModel.json + other/cv_models/ (never the shipped model)
  python train_classifier_unified.py --folds     also writes cv_models/fold<k>.json + folds.json:
        the fold models, so end-to-end tooling (app_classifier.mjs CLASSIFIER=cv) can classify
        every video with a model that never saw its subject
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.model_selection import GroupKFold

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent.parent / "motionforge-frontend" / "src" / "utils" / "exerciseClassifierModel.json"

VIDEO = {"squat": "squat", "bicep_curl": "dumbbell_bicep_curl", "push_up": "pushup",
         "abs": "dumbbell_side_bend", "back": "dumbbell_bent_over_row",
         "shoulder": "dumbbell_shoulder_press"}        # dumbbell shoulder press: added 2026-12-05 (front / 45° only)
KAGGLE = {"deadlift": "deadlift", "hip_thrust": "hip_thrust"}
SELECTABLE = set(VIDEO.values()) | set(KAGGLE.values())
OTHER = {"tricep": "other"}     # --other only; never shown by name in the app (shoulder is a real class since 2026-12-05)
OTHER_MOVING_FRACTION = 0.35                        # "moving" = arm angle this share of its range off the clip median
IN_REP_FRACTION = 0.3
PER_CLASS_TRAIN = 4000       # frames per class per fit, so no class dominates
FOLDS = 5

# the features of the retired models (export_classifier.py)
BASE = [
    "leftKneeAngle", "rightKneeAngle", "avgKneeAngle",
    "leftHipAngle", "rightHipAngle", "avgHipAngle",
    "leftElbowAngle", "rightElbowAngle", "avgElbowAngle",
    "leftShoulderAbductionAngle", "rightShoulderAbductionAngle", "avgShoulderAbductionAngle",
    "leftShoulderElevationAngle", "rightShoulderElevationAngle", "avgShoulderElevationAngle",
    "spineAngle", "shoulderTilt", "trunkForwardLeanDeg", "hipShoulderLateralDeg",
]
# + body-frame features (bodyKinematics.js): view- and mirror-robust trunk orientation and
# arm position relative to the torso
BODY = [
    "trunkInclineDeg", "trunkSagittalDeg", "trunkSideBendDeg", "shoulderFacingRatio", "chestUpDeg",
    "kneeAnkleWidthRatio", "bodyLineHipOffset", "minElbowAngle",
    "leftShoulderFlexionDeg", "rightShoulderFlexionDeg", "leftElbowTorsoDist", "rightElbowTorsoDist",
    "leftElbowBehindTorso", "rightElbowBehindTorso", "leftWristUp", "rightWristUp",
    "leftForearmFromDownDeg", "rightForearmFromDownDeg", "leftUpperArmWorldFlexDeg", "rightUpperArmWorldFlexDeg",
]
FEATURE_SETS = {"base19": BASE, "base+body": BASE + BODY}
DEPTHS = [8, 10, 12]


def serialize_tree(tree, node_id=0):
    feature = tree.feature[node_id]
    if feature == -2:
        return {"leaf": True, "votes": [round(v, 3) for v in tree.value[node_id][0]]}
    return {"leaf": False, "f": int(feature), "t": round(float(tree.threshold[node_id]), 3),
            "l": serialize_tree(tree, tree.children_left[node_id]),
            "r": serialize_tree(tree, tree.children_right[node_id])}


def in_rep_mask(d, movers):
    """Mover past IN_REP_FRACTION of the way from start band to working end (either arm)."""
    mask = np.zeros(len(d), bool)
    for label, m in movers.items():
        if label not in SELECTABLE:
            continue
        rows = (d.label == label).to_numpy()
        sign = -1 if m["direction"] == "decrease" else 1
        cut = sign * m["start"] + IN_REP_FRACTION * (sign * m["end"] - sign * m["start"])
        fields = [m["field"].replace("{s}", s) for s in ("left", "right")] if "{s}" in m["field"] else [m["field"]]
        past = np.zeros(len(d), bool)
        for f in fields:
            past |= (sign * d[f].to_numpy()) >= cut
        mask |= rows & past
    return mask


def other_moving_mask(d):
    """Frames of the other-class clips where the arms are moving (off the clip's own median)."""
    cols = ["avgElbowAngle", "leftShoulderFlexionDeg", "rightShoulderFlexionDeg", "avgShoulderAbductionAngle"]
    mask = np.zeros(len(d), bool)
    for _, g in d[d.label == "other"].groupby("id"):
        m = np.zeros(len(g), bool)
        for c in cols:
            x = g[c]
            rng = x.quantile(.95) - x.quantile(.05)
            if rng > 10:
                m |= ((x - x.median()).abs() > OTHER_MOVING_FRACTION * rng).to_numpy()
        mask[d.index.get_indexer(g.index)] = m
    return mask


def load(with_other=False):
    idx = pd.DataFrame(json.loads((ROOT / "bin" / "index.json").read_text()))
    idx = idx[~idx.subject.astype(str).str.startswith("U")]           # team clips: validation only
    ang = pd.read_csv(ROOT / "angles.csv")
    d = ang[ang.found == 1].merge(idx[["id", "exercise", "quality", "subject", "view"]], on="id")
    is_kaggle = d.view == "kaggle"
    d["label"] = np.where(is_kaggle, d.exercise.map(KAGGLE), d.exercise.map({**VIDEO, **(OTHER if with_other else {})}))
    d = d[d.label.notna()]
    d = d[~((d.label == "dumbbell_side_bend") & (d.view != "front"))]  # side bend: front view only (app)
    d = d[~((d.label == "dumbbell_shoulder_press") & (d.view == "side"))]  # shoulder press: front / 45° only (app)
    d["source"] = np.where(d.view == "kaggle", "kaggle", "video")
    # one source of truth per class — and never an image squat / curl / push-up
    for label, src in d.groupby("label").source.unique().items():
        assert len(src) == 1, f"{label} mixes sources {list(src)}"
    assert not ((d.source == "kaggle") & d.label.isin(["squat", "dumbbell_bicep_curl", "pushup"])).any(), \
        "image-dataset squat / curl / push-up rows must not be used"
    assert set(d.label) <= SELECTABLE | ({"other"} if with_other else set()), "the classifier may only output selectable exercises"
    movers = json.loads((ROOT / "spec_movers.json").read_text())
    d = d.reset_index(drop=True)
    d = d[in_rep_mask(d, movers) | (other_moving_mask(d) if with_other else False)].copy()
    d["group"] = d.label + "|" + d.subject.astype(str)   # Kaggle subject = clip id
    return d


def fit(tr, feats, depth, seed=42):
    tr = pd.concat([g.sample(min(len(g), PER_CLASS_TRAIN), random_state=seed) for _, g in tr.groupby("label")])
    imp = SimpleImputer(strategy="median").fit(tr[feats])
    clf = RandomForestClassifier(n_estimators=50, max_depth=depth, class_weight="balanced",
                                 random_state=seed, n_jobs=-1).fit(imp.transform(tr[feats]), tr.label)
    return imp, clf


def export(imp, clf, feats):
    return {"features": feats, "classes": list(clf.classes_),
            "medians": {f: round(float(m), 3) for f, m in zip(feats, imp.statistics_)},
            "trees": [serialize_tree(est.tree_) for est in clf.estimators_]}


def cross_val(d, feats, depth):
    """Held-out predictions for every frame: subject-grouped folds (subjects, not frames)."""
    pred = pd.Series(index=d.index, dtype=object)
    subj = d.subject.astype(str)
    for tr_i, te_i in GroupKFold(FOLDS).split(d, groups=subj):
        imp, clf = fit(d.iloc[tr_i], feats, depth)
        te = d.iloc[te_i]
        pred.loc[te.index] = clf.predict(imp.transform(te[feats]))
    return pred


def summarize(d, pred):
    ok = pred == d.label
    by_class = ok.groupby(d.label).mean()
    by_view = ok.groupby([d.label, d.view]).mean()
    return by_class, by_view


def other_experiment():
    """Held-out per-class accuracy with vs without the "other" class (shipped config)."""
    cfg = json.loads(OUT.read_text())["meta"]["config"]
    feats, depth = FEATURE_SETS[cfg["features"]], cfg["max_depth"]
    base = load()
    d = load(with_other=True)
    print(f"other-class frames: {int((d.label == 'other').sum())} from {d[d.label == 'other'].id.nunique()} clips")
    acc0, _ = summarize(base, cross_val(base, feats, depth))
    pred = cross_val(d, feats, depth)
    acc1, by_view = summarize(d, pred)
    print("| Class | without other | with other | change |\n|---|---|---|---|")
    worst = 0
    for k in acc0.index:
        ch = 100 * (acc1[k] - acc0[k]); worst = min(worst, ch)
        print(f"| {k} | {100 * acc0[k]:.1f}% | {100 * acc1[k]:.1f}% | {ch:+.1f} |")
    print(f"| other (shoulder + tricep) | — | {100 * acc1['other']:.1f}% | |")
    sel = d[d.label != "other"]
    print(f"selectable frames predicted 'other': {100 * (pred[sel.index] == 'other').mean():.1f}%")
    print(f"largest drop: {worst:+.1f} points → {'KEEP (≤ 2)' if worst >= -2 else 'DROP (> 2)'}")
    out = ROOT / "other"
    (out / "cv_models").mkdir(parents=True, exist_ok=True)
    subj = d.subject.astype(str)
    fold_of = {}
    for k, (tr_i, te_i) in enumerate(GroupKFold(FOLDS).split(d, groups=subj)):
        imp_k, clf_k = fit(d.iloc[tr_i], feats, depth)
        (out / "cv_models" / f"fold{k}.json").write_text(json.dumps(export(imp_k, clf_k, feats)))
        fold_of.update({s_: k for s_ in subj.iloc[te_i].unique()})
    (out / "cv_models" / "folds.json").write_text(json.dumps(fold_of))
    imp, clf = fit(d, feats, depth)
    (out / "exerciseClassifierModel.json").write_text(json.dumps(export(imp, clf, feats)))
    print(f"wrote {out.name}/exerciseClassifierModel.json + cv_models/")


def main():
    if "--other" in sys.argv:
        return other_experiment()
    report_only = "--report" in sys.argv
    d = load()
    print(f"in-rep frames: {d.groupby('label').size().to_dict()}")
    print(f"groups: {d.groupby('label').subject.nunique().to_dict()}\n")

    results = {}
    for fs_name, feats in FEATURE_SETS.items():
        for depth in DEPTHS:
            pred = cross_val(d, feats, depth)
            by_class, _ = summarize(d, pred)
            results[(fs_name, depth)] = (pred, by_class)
            print(f"{fs_name:10s} depth {depth:2d}  min class {by_class.min():.3f}  mean {by_class.mean():.3f}  "
                  + "  ".join(f"{k}={v:.2f}" for k, v in by_class.items()))
    # choose: best worst-class accuracy (ties → smaller model)
    best = max(results, key=lambda k: (round(results[k][1].min(), 3), round(results[k][1].mean(), 3), -k[1]))
    pred, by_class = results[best]
    feats = FEATURE_SETS[best[0]]
    print(f"\nchosen: {best[0]}, depth {best[1]}")

    _, by_view = summarize(d, pred)
    print("\nHeld-out accuracy by class and view (subject-grouped 5-fold CV, in-rep frames)")
    print("| Class | View | Frames | Accuracy | Most common wrong label |\n|---|---|---|---|---|")
    for (label, view), acc in by_view.items():
        m = (d.label == label) & (d.view == view)
        wrong = pred[m & (pred != d.label)].value_counts(normalize=False)
        top = f"{wrong.index[0]} ({100 * wrong.iloc[0] / m.sum():.0f}%)" if len(wrong) else "—"
        print(f"| {label} | {view} | {m.sum()} | {100 * acc:.1f}% | {top} |")

    # per-class precision / recall / F1 of the chosen config (held-out frames; added 2026-12-05)
    from sklearn.metrics import precision_recall_fscore_support
    labels = sorted(d.label.unique())
    pr, rc, f1, n = precision_recall_fscore_support(d.label, pred.reindex(d.index), labels=labels, zero_division=0)
    print("\nHeld-out per-class metrics (chosen config)")
    print("| Class | Frames | Accuracy (recall) | Precision | F1 |\n|---|---|---|---|---|")
    for k, p_, r_, f_, n_ in zip(labels, pr, rc, f1, n):
        print(f"| {k} | {n_} | {100 * r_:.1f}% | {100 * p_:.1f}% | {f_:.3f} |")

    print("\nDomain check (held-out predictions)")
    vid = d[(d.source == "video") & d.label.isin(["squat", "dumbbell_bicep_curl", "dumbbell_bent_over_row"])]
    for label, g in vid.groupby("label"):
        p = pred[g.index]
        print(f"  video {label:24s} → deadlift {100 * (p == 'deadlift').mean():.1f}%  hip_thrust {100 * (p == 'hip_thrust').mean():.1f}%")
    for label, g in d[d.source == "kaggle"].groupby("label"):
        p = pred[g.index]
        print(f"  kaggle {label:23s} → any video class {100 * p.isin(VIDEO.values()).mean():.1f}%  "
              f"({p[p.isin(VIDEO.values())].value_counts().head(3).to_dict()})")

    if report_only:
        return
    if "--folds" in sys.argv:
        cv = ROOT / "cv_models"
        cv.mkdir(exist_ok=True)
        subj = d.subject.astype(str)
        fold_of = {}
        for k, (tr_i, te_i) in enumerate(GroupKFold(FOLDS).split(d, groups=subj)):
            imp_k, clf_k = fit(d.iloc[tr_i], feats, best[1])
            (cv / f"fold{k}.json").write_text(json.dumps(export(imp_k, clf_k, feats)))
            fold_of.update({s_: k for s_ in subj.iloc[te_i].unique()})
        (cv / "folds.json").write_text(json.dumps(fold_of))
        print(f"wrote {FOLDS} fold models to {cv.name}/ ({len(fold_of)} subjects)")
    imp, clf = fit(d, feats, best[1])
    assert set(clf.classes_) <= SELECTABLE
    model = {
        **export(imp, clf, feats),
        "meta": {"trained_by": "ml-pipeline/fitness7/train_classifier_unified.py",
                 "sources": {**{v: "video dataset (doi:10.17632/kgbb3yn47p.2)" for v in VIDEO.values()},
                             **{v: "Kaggle frame sequences" for v in KAGGLE.values()}},
                 "cv_accuracy": {k: round(float(v), 3) for k, v in by_class.items()},
                 "config": {"features": best[0], "max_depth": best[1], "in_rep_fraction": IN_REP_FRACTION}},
    }
    OUT.write_text(json.dumps(model))
    print(f"\nclasses: {model['classes']}\nwrote {OUT.name} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
