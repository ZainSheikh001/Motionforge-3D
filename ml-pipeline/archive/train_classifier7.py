"""
Candidate exercise classifier: the existing 6-class model (ml-pipeline/export_classifier.py,
Kaggle frames) plus pushup / dumbbell_side_bend / dumbbell_bent_over_row from the
Multi-View Fitness dataset (JS-replayed angles, so features match the browser exactly).

A joint model can't keep the existing classes at their validated accuracy (deadlift
fell from 85% to 61-74% in every configuration tried — a row and a deadlift are both
hip hinges at the frame level), so the shipped 6-class model stays untouched for the
existing exercises and this extended 9-class model is used ONLY when one of the new
exercises is selected (see utils/exerciseClassifier.js).

Writes utils/exerciseClassifierModelExtended.json. The report compares old-class
accuracy against a baseline retrained with the shipped recipe, for reference.

  python train_classifier7.py
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import classification_report

ROOT = Path(__file__).resolve().parent

# Copied from ../export_classifier.py — that script trains and overwrites the shipped
# model at import time, so it can't be imported here.
FEATURES = [
    "leftKneeAngle", "rightKneeAngle", "avgKneeAngle",
    "leftHipAngle", "rightHipAngle", "avgHipAngle",
    "leftElbowAngle", "rightElbowAngle", "avgElbowAngle",
    "leftShoulderAbductionAngle", "rightShoulderAbductionAngle", "avgShoulderAbductionAngle",
    "leftShoulderElevationAngle", "rightShoulderElevationAngle", "avgShoulderElevationAngle",
    "spineAngle", "shoulderTilt", "trunkForwardLeanDeg", "hipShoulderLateralDeg",
]
TRUSTED_CLASSES = {
    "squat": "squat", "hip thrust": "hip_thrust", "barbell biceps curl": "dumbbell_bicep_curl",
    "deadlift": "deadlift", "plank": "plank", "leg raises": "leg_raises",
}


def serialize_tree(tree, node_id=0):
    feature = tree.feature[node_id]
    if feature == -2:
        return {"leaf": True, "votes": [round(v, 3) for v in tree.value[node_id][0]]}
    return {"leaf": False, "f": int(feature), "t": round(float(tree.threshold[node_id]), 3),
            "l": serialize_tree(tree, tree.children_left[node_id]),
            "r": serialize_tree(tree, tree.children_right[node_id])}

DATA = ROOT.parent / "data"
NEW = {"push_up": "pushup", "abs": "dumbbell_side_bend", "back": "dumbbell_bent_over_row"}
PER_CLASS_TRAIN = 4000       # ~ the size of the Kaggle classes, so no class dominates
TEST_EVERY = 4               # every 4th subject held out


def old_data():
    tr, te = pd.read_csv(DATA / "train_angles.csv"), pd.read_csv(DATA / "test_angles.csv")
    out = []
    for d in (tr, te):
        d["label"] = d["label"].replace({"romanian deadlift": "deadlift"})
        d = d[d["label"].isin(TRUSTED_CLASSES)].copy()
        d["app_label"] = d["label"].map(TRUSTED_CLASSES)
        out.append(d)
    return out


def new_data():
    idx = pd.DataFrame(json.loads((ROOT / "bin" / "index.json").read_text()))
    ang = pd.read_csv(ROOT / "angles.csv")
    ang = ang[ang.found == 1].merge(idx[["id", "exercise", "subject", "view"]], on="id")
    ang = ang[ang.exercise.isin(NEW)].copy()
    # Side bends are front-view only in the app (see evaluate.py).
    ang = ang[~((ang.exercise == "abs") & (ang.view != "front"))]
    ang["app_label"] = ang.exercise.map(NEW)
    subs = sorted(ang.subject.unique())
    test_subs = set(subs[::TEST_EVERY])
    tr, te = ang[~ang.subject.isin(test_subs)], ang[ang.subject.isin(test_subs)]
    tr = pd.concat([g.sample(min(len(g), PER_CLASS_TRAIN), random_state=42)
                    for _, g in tr.groupby("app_label")])
    return tr, te


def fit(X, y, max_depth=8):
    imp = SimpleImputer(strategy="median").fit(X)
    clf = RandomForestClassifier(n_estimators=50, max_depth=max_depth, class_weight="balanced",
                                 random_state=42, n_jobs=-1).fit(imp.transform(X), y)
    return imp, clf


def per_class(y, pred):
    rep = classification_report(y, pred, output_dict=True, zero_division=0)
    return {k: round(v["recall"], 3) for k, v in rep.items() if isinstance(v, dict) and k not in ("macro avg", "weighted avg")}


def main():
    otr, ote = old_data()
    ntr, nte = new_data()

    base_imp, base = fit(otr[FEATURES], otr.app_label)
    tr = pd.concat([otr[FEATURES + ["app_label"]], ntr[FEATURES + ["app_label"]]])
    # Depth 10 (vs 8 for the shipped model): 9 classes instead of 6, and row vs deadlift
    # are close in joint-angle space. ~2.6 MB, loaded only when a new exercise is selected.
    imp, clf = fit(tr[FEATURES], tr.app_label, max_depth=10)

    print("Old Kaggle test frames — per-class recall (accuracy of that class)")
    b = per_class(ote.app_label, base.predict(base_imp.transform(ote[FEATURES])))
    c = per_class(ote.app_label, clf.predict(imp.transform(ote[FEATURES])))
    for k in sorted(b):
        print(f"  {k:24s} baseline={b[k]:.3f}  candidate={c.get(k, float('nan')):.3f}")

    print(f"\nNew classes — held-out subjects ({nte.subject.nunique()}), all frames")
    pred = clf.predict(imp.transform(nte[FEATURES]))
    for k in NEW.values():
        m = nte.app_label == k
        conf = pd.Series(pred[m.to_numpy()]).value_counts(normalize=True).round(3).head(4).to_dict()
        print(f"  {k:24s} recall={np.mean(pred[m.to_numpy()] == k):.3f}  predicted as: {conf}")

    model = {
        "features": FEATURES,
        "classes": list(clf.classes_),
        "medians": {f: round(float(m), 2) for f, m in zip(FEATURES, imp.statistics_)},
        "trees": [serialize_tree(est.tree_) for est in clf.estimators_],
    }
    out = ROOT.parent.parent / "motionforge-frontend" / "src" / "utils" / "exerciseClassifierModelExtended.json"
    out.write_text(json.dumps(model))
    print(f"\nclasses: {model['classes']}\nwrote {out.name} ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
