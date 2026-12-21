"""
Exploration: for one exercise, print the distribution of candidate signals in good vs
bad videos and rank them by how well a per-video summary separates good from bad
(ROC AUC). Used to pick the rep signal / phase targets and the form-error rules.

  python explore.py push_up
"""
import sys

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

from features import load_frames

ex = sys.argv[1]
df = load_frames([ex])
df = df[df.found == 1]
num = [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c]) and c not in ("frame", "found", "frames", "fps", "width", "height")]

print(f"{ex}: {df.id.nunique()} videos, {len(df)} frames with pose")
print(df.groupby(["quality", "view"]).id.nunique().unstack())

# Per-video summaries: robust low / median / high of each signal
agg = df.groupby("id")[num].quantile([0.05, 0.5, 0.95]).unstack()
agg.columns = [f"{c}@p{int(q*100)}" for c, q in agg.columns]
meta = df.groupby("id")[["quality", "view", "subject"]].first()
agg = agg.join(meta)
y = (agg.quality == "bad").astype(int)

rows = []
for c in agg.columns[:-3]:
    x = agg[c]
    ok = x.notna()
    if ok.sum() < 20 or x[ok].nunique() < 5:
        continue
    auc = roc_auc_score(y[ok], x[ok])
    rows.append((c, max(auc, 1 - auc), "bad higher" if auc > 0.5 else "bad lower",
                 x[y == 0].median(), x[y == 1].median()))
res = pd.DataFrame(rows, columns=["feature", "auc", "direction", "good_med", "bad_med"]).sort_values("auc", ascending=False)
pd.set_option("display.width", 200)
print("\nTop good-vs-bad separating per-video features:")
print(res.head(30).to_string(index=False, float_format=lambda v: f"{v:.3f}"))

print("\nPer-view AUC of top 8:")
for f in res.feature.head(8):
    s = []
    for v in ["front", "side", "diagonal"]:
        m = (agg.view == v) & agg[f].notna()
        if m.sum() > 10 and y[m].nunique() == 2:
            a = roc_auc_score(y[m], agg.loc[m, f]); s.append(f"{v}={max(a,1-a):.2f}")
    print(f"  {f:40s} {' '.join(s)}")

key = ["avgElbowAngle", "avgHipAngle", "avgKneeAngle", "spineAngle", "trunkForwardLeanDeg",
       "hipShoulderLateralDeg", "trunkLateralBendDeg", "bodyLineHipOffset", "bodyLineAngle",
       "leftElbowBehindTorso", "torsoTwistDeg"]
print("\nSignal percentiles in GOOD videos (all frames):")
print(df[df.quality == "good"][key].quantile([0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98]).T.round(2).to_string())
