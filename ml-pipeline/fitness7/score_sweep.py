"""Scores sweep_<exercise>.csv against the reference rep count (python score_sweep.py push_up [views])."""
import sys
import pandas as pd
from features import load_frames
from reps import reference_count

ex = sys.argv[1]
views = sys.argv[2].split(",") if len(sys.argv) > 2 else None
s = pd.read_csv(f"sweep_{ex}.csv")
fr = load_frames([ex]); fr = fr[fr.found == 1]
meta = fr.groupby("id")[["quality", "view"]].first()
ref = {vid: reference_count(g.sort_values("frame").reset_index(drop=True), ex, 15.0) for vid, g in fr.groupby("id")}
s = s.join(meta, on="id"); s["ref"] = s.id.map(ref)
if views: s = s[s.view.isin(views)]
rows = []
for (var, q), g in s.groupby(["variant", "quality"]):
    e = (g.reps - g.ref).abs()
    rows.append((var, q, 1 - e.sum() / g.ref.sum(), (e <= 1).mean(), (g.strict > 0).mean(), g.reps.sum(), g.ref.sum()))
r = pd.DataFrame(rows, columns=["variant", "quality", "count_acc", "within1", "strict_confirms", "app", "ref"])
print(r.pivot(index="variant", columns="quality", values=["count_acc", "within1", "strict_confirms"]).round(3).to_string())
vv = s.groupby(["variant", "view"]).apply(lambda g: 1 - (g.reps - g.ref).abs().sum() / g.ref.sum(), include_groups=False).unstack().round(3)
print(vv.to_string())
