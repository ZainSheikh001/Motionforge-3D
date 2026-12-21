"""
Scores validation.json (the real app pipeline replayed by validate_app.mjs):
  * rep counting vs the independent reference segmentation in reps.py
  * per-rep form flags: good vs bad videos
  * false "wrong exercise" alerts, incl. on squat / bicep-curl videos (negatives)

  python evaluate.py
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

from features import load_frames
from reps import reference_count

ROOT = Path(__file__).resolve().parent
NEW = ["push_up", "abs", "back"]
# Side bends are front-view only: side-on, lateral motion runs along the camera depth
# axis (MediaPipe is weakest there); diagonal skews left vs right bends so one side never registers.
SUPPORTED_VIEWS = {"abs": {"front"}}

val = pd.DataFrame(json.loads((ROOT / "validation.json").read_text()))
val["supported"] = [v in SUPPORTED_VIEWS.get(e, {v}) for e, v in zip(val.exercise, val.view)]

# Reference rep counts
ref = {}
frames = load_frames(NEW)
for vid, g in frames[frames.found == 1].groupby("id"):
    g = g.sort_values("frame").reset_index(drop=True)
    ref[vid] = reference_count(g, g.exercise.iloc[0], float(g.fps.iloc[0]))
val["ref_reps"] = val.id.map(ref)

pd.set_option("display.width", 200)
print("=" * 78)
print("REP COUNTING (app lenient counter vs reference), supported views")
print("=" * 78)
for ex in NEW:
    d = val[(val.exercise == ex) & val.supported]
    for q in ["good", "bad", "all"]:
        dq = d if q == "all" else d[d.quality == q]
        err = (dq.reps - dq.ref_reps).abs()
        acc = 1 - err.sum() / dq.ref_reps.sum()
        print(f"{ex:8s} {q:5s} n={len(dq):3d}  count accuracy={acc:6.1%}  exact={np.mean(err == 0):5.1%}  "
              f"within±1={np.mean(err <= 1):5.1%}  within±2={np.mean(err <= 2):5.1%}  "
              f"MAE={err.mean():.2f}  (app {dq.reps.sum()} vs ref {dq.ref_reps.sum()})")
    by_view = d.groupby("view").apply(lambda x: 1 - (x.reps - x.ref_reps).abs().sum() / x.ref_reps.sum(), include_groups=False)
    print("         by view:", {k: f"{v:.1%}" for k, v in by_view.items()})

print("\n" + "=" * 78)
print("FORM FLAGS (share of counted reps with >=1 form error shown), supported views")
print("=" * 78)
for ex in NEW:
    d = val[(val.exercise == ex) & val.supported]
    for q in ["good", "bad"]:
        reps = [r for rd in d[d.quality == q].repDetails for r in rd]
        flagged = np.mean([len(r["errors"]) > 0 for r in reps]) if reps else float("nan")
        keys = pd.Series([k for r in reps for k in r["errors"]]).value_counts()
        print(f"{ex:8s} {q:5s} reps={len(reps):4d}  flagged={flagged:6.1%}  top: {dict(keys.head(5))}")
    vid = d.assign(f=[np.mean([len(r["errors"]) > 0 for r in rd]) if rd else 0 for rd in d.repDetails])
    print(f"         videos with >=25% reps flagged: good={np.mean(vid[vid.quality=='good'].f >= .25):.1%}"
          f"  bad={np.mean(vid[vid.quality=='bad'].f >= .25):.1%}")

print("\n" + "=" * 78)
print("FALSE 'WRONG EXERCISE' ALERTS (share of tracked frames with mismatch active)")
print("=" * 78)
for ex in NEW + ["squat", "bicep_curl"]:
    d = val[(val.exercise == ex) & val.supported]
    if d.empty:
        continue
    any_mm = (d.mismatchFraction > 0).mean()
    print(f"{ex:10s} n={len(d):3d}  videos with any mismatch={any_mm:5.1%}  mean frames in mismatch={d.mismatchFraction.mean():5.1%}"
          f"  types={dict(d.firstMismatchType.value_counts())}")
