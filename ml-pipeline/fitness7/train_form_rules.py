"""
Derives the form-check thresholds that ship in utils/constants.js (THRESHOLDS.PUSHUP_FORM,
SIDE_BEND, BENT_OVER_ROW) and reports their subject-grouped cross-validated accuracy.
Squat and bicep curl (video dataset only) are scored per rep with summaries matching their
live movement-spec checks (utils/movementSpecs.js) — the report says whether each check
separates good from bad form (rep- and video-level AUC; < 0.6 → advisory).

Each rule is "feature beyond threshold" on a per-rep summary (value at the working end
of the rep, max/min over the rep, or change from the rep's start). The shipped
threshold is set from GOOD reps of all 26 subjects so that ~FP of good reps trip it;
the CV report sets it from training-fold subjects only and scores unseen subjects.

  python train_form_rules.py           → prints report, writes form_rules.json
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupKFold

ROOT = Path(__file__).resolve().parent

# rule key (= ERRORS key in constants.js) → (rep feature, direction, target false-alarm rate)
RULES = {
    "push_up": {
        # Push-up good/bad is only weakly separable in this data (best model AUC ~0.70),
        # so these run at a stricter 2% false-alarm budget. Head drop (fhpAngle) was
        # tested and dropped: no separation at all (3.3% bad vs 3.2% good reps).
        "pushup_hip_pike":   ("bodyLineHipOffset@min", "lo", 0.02),
        "pushup_knees_bent": ("avgKneeAngle@bot", "lo", 0.02),
        "elbow_flare":       ("avgShoulderAbductionAngle@bot", "hi", 0.02),
    },
    "abs": {
        "side_bend_forward_lean": ("trunkInclineDeg@max", "hi", 0.03),
        "side_bend_arm_drift":    ("avgShoulderAbductionAngle@max", "hi", 0.03),
        "side_bend_over_bend":    ("hipShoulderLateralDeg@max", "hi", 0.03),
    },
    "back": {
        "row_too_upright":    ("trunkInclineDeg@bot", "lo", 0.02),
        "row_torso_too_low":  ("trunkInclineDeg@max", "hi", 0.02),
        "row_torso_swing":    ("trunkInclineDeg@d", "lo", 0.02),
        # A torso-twist rule (|change in signed side bend|) was tested and dropped: once
        # the side-bend angle stopped wrapping around near horizontal, it no longer
        # separated (4.2% bad vs 2.4% good reps).
    },
    # squat / curl: one rule per live check (movementSpecs.js), 3% false-alarm budget
    "squat": {
        "squat_shallow":       ("avgKneeAngle@bot", "hi", 0.03),          # depth (mover end)
        "squat_hips_high":     ("avgHipAngle@min", "hi", 0.03),           # hip depth (travel, per view)
        "squat_knee_valgus":   ("kneeAnkleWidthRatio@d", "lo", 0.03),     # knee/ankle width drop
        "squat_forward_lean":  ("trunkInclineDeg@max", "hi", 0.03),
        "squat_heel_lift":     ("heelLift@d", "hi", 0.03),                # worse heel, rise from start
        "squat_asymmetry":     ("kneeDiff@bot", "hi", 0.03),              # |L − R knee| at depth
    },
    "bicep_curl": {
        "curl_partial":        ("minElbowAngle@bot", "hi", 0.03),
        "curl_upper_arm_swing": ("shoulderFlex@d", "hi", 0.03),           # working arm = worse side
        "curl_elbow_flare":    ("shoulderAbd@d", "hi", 0.03),
        "curl_elbow_drift":    ("elbowTorso@d", "hi", 0.03),
        "curl_body_swing":     ("trunkSagittal@absd", "hi", 0.03),        # lean forward OR back
        "curl_shrug":          ("shoulderElev@d", "lo", 0.03),
        "curl_hips_moving":    ("hip@absd", "hi", 0.03),
        "curl_knees_moving":   ("knee@absd", "hi", 0.03),
    },
    # dumbbell shoulder press (dataset folder "shoulder", 2026-12-05): one rule per live check, 3% false-alarm budget
    "shoulder": {
        "press_partial":       ("maxElbowAngle@bot", "lo", 0.03),         # lockout at the top (working arm)
        "press_elbow_flare":   ("shoulderAbd@min", "hi", 0.03),           # elbows out wide the whole rep (worse arm)
        "press_back_arch":     ("trunkSagittal@max", "hi", 0.03),         # leaning back / arching
        "press_shrug":         ("shoulderElev@d", "lo", 0.03),            # ear-to-shoulder gap drop (worse arm)
        "press_uneven_arms":   ("elbowDiff@bot", "hi", 0.03),             # |L − R elbow| at the top
        "press_leg_drive":     ("knee@absd", "hi", 0.03),                 # knees bending / driving
    },
}
ADVISORY_AUC = 0.6


def load(ex):
    r = pd.read_csv(ROOT / f"reps_{ex}.csv")
    r["subject"] = r.subject.astype(str)
    r = r[~r.subject.str.startswith("U")].copy()     # team clips: validation only
    r["trunkSideBendSignedDeg@absd"] = r["trunkSideBendSignedDeg@d"].abs()
    if ex == "squat":
        r["heelLift@d"] = r[["leftHeelLift@d", "rightHeelLift@d"]].max(axis=1)
        r["kneeDiff@bot"] = (r["leftKneeAngle@bot"] - r["rightKneeAngle@bot"]).abs()
    if ex == "bicep_curl":
        pair = lambda f: [f"left{f}@d", f"right{f}@d"]
        r["shoulderFlex@d"] = r[pair("ShoulderFlexionDeg")].max(axis=1)
        r["shoulderAbd@d"] = r[pair("ShoulderAbductionDeg")].max(axis=1)
        r["elbowTorso@d"] = r[pair("ElbowTorsoDist")].max(axis=1)
        r["shoulderElev@d"] = r[pair("ShoulderElevation")].min(axis=1)
        r["trunkSagittal@absd"] = r["trunkSagittalDeg@d"].abs()
        r["hip@absd"] = r["avgHipAngle@d"].abs()
        r["knee@absd"] = r["avgKneeAngle@d"].abs()
    if ex == "shoulder":
        pair = lambda f: [f"left{f}", f"right{f}"]
        r["shoulderAbd@min"] = r[pair("ShoulderAbductionDeg@min")].max(axis=1)
        r["shoulderElev@d"] = r[pair("ShoulderElevation@d")].min(axis=1)
        r["trunkSagittal@max"] = r["trunkSagittalDeg@max"]
        r["knee@absd"] = r["avgKneeAngle@d"].abs()
    return r


def auc(score, bad):
    """P(a bad item scores past a good one); NaN-safe."""
    from sklearn.metrics import roc_auc_score
    m = score.notna()
    return float(roc_auc_score(bad[m], score[m])) if m.any() and bad[m].nunique() == 2 else float("nan")


def thresholds(good, rules):
    out = {}
    for k, (col, d, fp) in rules.items():
        v = good[col].dropna()
        out[k] = float(v.quantile(1 - fp) if d == "hi" else v.quantile(fp))
    return out


def flags(df, rules, th):
    f = pd.DataFrame(index=df.index)
    for k, (col, d, _) in rules.items():
        f[k] = df[col] > th[k] if d == "hi" else df[col] < th[k]
    return f


def main():
    report, shipped = {}, {}
    for ex, rules in RULES.items():
        r = load(ex)
        shipped[ex] = thresholds(r[r.quality == "good"], rules)
        # 5-fold, grouped by subject
        oof = pd.DataFrame(False, index=r.index, columns=list(rules))
        for tr, te in GroupKFold(5).split(r, groups=r.subject):
            th = thresholds(r.iloc[tr][r.iloc[tr].quality == "good"], rules)
            oof.iloc[te] = flags(r.iloc[te], rules, th).to_numpy()
        anyf = oof.any(axis=1)
        good, bad = r.quality == "good", r.quality == "bad"
        vid = r.assign(f=anyf).groupby("id").agg(f=("f", "mean"), q=("quality", "first"))
        rep = {
            "reps": int(len(r)), "videos": int(r.id.nunique()),
            "per_rule": {k: {"good": float(oof.loc[good, k].mean()), "bad": float(oof.loc[bad, k].mean())} for k in rules},
            "any_rule": {"good_reps_flagged": float(anyf[good].mean()), "bad_reps_flagged": float(anyf[bad].mean())},
            "videos_25pct_flagged": {"good": float((vid[vid.q == "good"].f >= .25).mean()),
                                     "bad": float((vid[vid.q == "bad"].f >= .25).mean())},
        }
        # does each check separate good from bad? oriented so "past the threshold" is high
        for k, (col, d, _) in rules.items():
            sc = r[col] if d == "hi" else -r[col]
            v = r.assign(sc=sc).groupby("id").agg(sc=("sc", "mean"), q=("quality", "first"))
            rep["per_rule"][k]["auc_rep"] = auc(sc, r.quality == "bad")
            rep["per_rule"][k]["auc_video"] = auc(v.sc, v.q == "bad")
            rep["per_rule"][k]["advisory"] = bool(rep["per_rule"][k]["auc_video"] < ADVISORY_AUC)
        rep["per_view"] = {vw: {"good_reps_flagged": float(anyf[good & (r.view == vw)].mean()),
                                "bad_reps_flagged": float(anyf[bad & (r.view == vw)].mean())}
                           for vw in sorted(r.view.unique())}
        report[ex] = rep
        print(f"\n{ex}: {rep['reps']} reps / {rep['videos']} videos (5-fold, grouped by subject)")
        for k in rules:
            pr = rep['per_rule'][k]
            print(f"  {k:24s} thr={shipped[ex][k]:9.3f}  good={pr['good']:.3f}  bad={pr['bad']:.3f}  "
                  f"AUC rep {pr['auc_rep']:.2f} / video {pr['auc_video']:.2f}{'  ADVISORY' if pr['advisory'] else ''}")
        a = rep["any_rule"]; v = rep["videos_25pct_flagged"]
        print(f"  ANY: good reps flagged {a['good_reps_flagged']:.1%}, bad reps flagged {a['bad_reps_flagged']:.1%} | "
              f"videos >=25% flagged: good {v['good']:.1%}, bad {v['bad']:.1%}")
        for vw, x in rep["per_view"].items():
            print(f"    {vw:9s} good reps flagged {x['good_reps_flagged']:.1%}, bad {x['bad_reps_flagged']:.1%}")
    (ROOT / "form_rules.json").write_text(json.dumps({"thresholds": shipped, "cv": report}, indent=2))


if __name__ == "__main__":
    main()
