"""
Per-rep form-rule search. For every per-rep feature, set the threshold from GOOD reps
of TRAIN subjects only (so ~5% of good reps trip it), then measure on held-out TEST
subjects: % good reps flagged (false alarms) vs % bad reps flagged (catches).

  python rules.py push_up
"""
import sys
import numpy as np
import pandas as pd
from features import load_frames
from reps import rep_table

ex = sys.argv[1]
FP = float(sys.argv[2]) if len(sys.argv) > 2 else 0.05
df = load_frames([ex])
views = sys.argv[3].split(",") if len(sys.argv) > 3 else None
if views: df = df[df.view.isin(views)]
if ex == "shoulder":                  # press (2026-12-05): working arm + left/right difference
    df = df.assign(maxElbowAngle=df[["leftElbowAngle", "rightElbowAngle"]].max(axis=1),
                   elbowDiff=(df.leftElbowAngle - df.rightElbowAngle).abs(),
                   wristUpDiff=(df.leftWristUp - df.rightWristUp).abs())
cols = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c]) and c not in
        ("frame", "found", "frames", "fps", "width", "height")]
reps = rep_table(df[df.found == 1], ex, cols)
reps = reps.copy(); reps.to_csv(f"reps_{ex}.csv", index=False)
subs = sorted(reps.subject.unique())
test_subs = set(subs[::4])          # every 4th subject held out
tr, te = reps[~reps.subject.isin(test_subs)], reps[reps.subject.isin(test_subs)]
print(f"{ex}: {len(reps)} reps from {reps.id.nunique()} videos; test subjects {sorted(test_subs)}")
print("reps/video by quality:", reps.groupby("quality").id.count().to_dict(),
      "videos:", reps.groupby("quality").id.nunique().to_dict())
print("reps per video (median):", reps.groupby("id").size().median())

rows = []
for c in [c for c in reps.columns if "@" in c]:
    g = tr[tr.quality == "good"][c].dropna()
    if len(g) < 30: continue
    for side in ("hi", "lo"):
        t = g.quantile(1 - FP) if side == "hi" else g.quantile(FP)
        flag = (lambda d: d[c] > t) if side == "hi" else (lambda d: d[c] < t)
        gt, bt = te[te.quality == "good"], te[te.quality == "bad"]
        fa, catch = flag(gt).mean(), flag(bt).mean()
        # video-level: fraction of reps flagged >= 30%
        vf = te.assign(f=flag(te)).groupby("id").agg(f=("f", "mean"), q=("quality", "first"))
        vbad = (vf[vf.q == "bad"].f >= 0.3).mean(); vgood = (vf[vf.q == "good"].f >= 0.3).mean()
        rows.append((c, side, round(t, 3), fa, catch, vgood, vbad))
r = pd.DataFrame(rows, columns=["feature", "dir", "thresh", "good_rep_flag", "bad_rep_flag", "good_vid_flag", "bad_vid_flag"])
r["gap"] = r.bad_rep_flag - r.good_rep_flag
pd.set_option("display.width", 220)
print(r.sort_values("gap", ascending=False).head(30).to_string(index=False, float_format=lambda v: f"{v:.3f}"))
