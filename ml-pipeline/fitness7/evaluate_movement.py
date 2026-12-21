"""
Before/after comparison on real footage:
  before = previous app pipeline (validation_before_redesign.json, lenient RepCounter count)
  after  = movement validator + mismatch detector (movement_validation.json, counted valid reps)
Reference rep counts: reps.reference_count (independent of both pipelines' thresholds).

  python evaluate_movement.py [--md out.md]
"""
import os
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from features import load_frames
from reps import reference_count

ROOT = Path(__file__).resolve().parent
COUNTED = ["push_up", "abs", "back", "squat", "bicep_curl"]   # have reference counts
SUPPORTED_VIEWS = {"abs": {"front"}}

after = pd.DataFrame(json.loads((ROOT / os.environ.get("MV", "movement_validation.json")).read_text()))   # MV=<file> to score another run
before = pd.DataFrame(json.loads((ROOT / "validation_before_redesign.json").read_text()))[["id", "reps"]].rename(columns={"reps": "before"})
df = after.merge(before, on="id", how="left")
df = df[[v in SUPPORTED_VIEWS.get(e, {v}) for e, v in zip(df.exercise, df.view)]]

ref = {}
fr = load_frames(COUNTED)
for vid, g in fr[(fr.found == 1)].groupby("id"):
    g = g.sort_values("frame").reset_index(drop=True)
    ref[vid] = reference_count(g, g.exercise.iloc[0], float(g.fps.iloc[0]))
df["ref"] = df.id.map(ref)

lines = []
def out(s=""):
    print(s); lines.append(s)

out("### Rep counting on good-form videos (count accuracy vs reference)")
out("")
out("| Exercise | Videos | Before | After (counted valid reps) | After (all rep attempts) |")
out("|---|---|---|---|---|")
for ex in COUNTED:
    d = df[(df.exercise == ex) & (df.quality == "good") & (df.view != "user") & df.ref.notna()]
    if d.empty:
        continue
    acc = lambda col: 1 - (d[col] - d.ref).abs().sum() / d.ref.sum()
    out(f"| {ex} | {len(d)} | {acc('before'):.1%} | {acc('counted'):.1%} | {acc('attempts'):.1%} |")

out("")
out("### Rejections (share of rep attempts not counted)")
out("")
out("| Exercise | Good-form videos: rejected | Bad-form videos: rejected | Top reasons on good / bad |")
out("|---|---|---|---|")
for ex in ["squat", "deadlift", "bicep_curl", "hip_thrust", "push_up", "abs", "back"]:
    d = df[(df.exercise == ex) & (df.view != "user")]
    g, b = d[d.quality == "good"], d[d.quality == "bad"]
    rate = lambda x: x.rejected.sum() / max(1, x.attempts.sum())
    def top(x):
        tally = {}
        for r in x.reasons:
            for k, v in r.items():
                tally[k] = tally.get(k, 0) + v
        return ", ".join(f"{k} {v}" for k, v in sorted(tally.items(), key=lambda kv: -kv[1])[:4]) or "—"
    bad_txt = f"{rate(b):.1%} ({b.rejected.sum()}/{b.attempts.sum()})" if len(b) else "—"
    out(f"| {ex} | {rate(g):.1%} ({g.rejected.sum()}/{g.attempts.sum()}) | {bad_txt} | {top(g)} / {top(b) if len(b) else '—'} |")

out("")
out("### False wrong-exercise alerts on genuine videos (exercise selected = exercise performed)")
out("")
out("| Exercise | Videos | Any alert (all) | Any alert (good form) | Any alert (bad form) | Time in alert |")
out("|---|---|---|---|---|---|")
for ex in ["squat", "deadlift", "bicep_curl", "hip_thrust", "push_up", "abs", "back"]:
    d = df[(df.exercise == ex) & (df.view != "user")]
    g, b = d[d.quality == "good"], d[d.quality == "bad"]
    bt = f"{(b.mismatchFraction > 0).mean():.1%}" if len(b) else "—"
    out(f"| {ex} | {len(d)} | {(d.mismatchFraction > 0).mean():.1%} | {(g.mismatchFraction > 0).mean():.1%} | {bt} | {d.mismatchFraction.mean():.1%} |")
allg = df[df.view != "user"]
gg = allg[allg.quality == "good"]
out(f"| **all** | {len(allg)} | {(allg.mismatchFraction > 0).mean():.1%} | {(gg.mismatchFraction > 0).mean():.1%} | {(allg[allg.quality == 'bad'].mismatchFraction > 0).mean():.1%} | {allg.mismatchFraction.mean():.1%} |")

u = df[df.view == "user"]
if len(u):
    out("")
    out("### User test clips (heavy model, exercise selected = exercise performed)")
    out("")
    out("| Clip | Counted | Rejected (reasons) | Alert |")
    out("|---|---|---|---|")
    for r in u.itertuples():
        out(f"| {r.exercise} {r.id[8:11]} | {r.counted} | {r.rejected} {r.reasons or ''} | {('yes ' + str(r.mismatchNames)) if r.mismatchFraction > 0 else 'no'} |")

if "--md" in sys.argv:
    Path(sys.argv[sys.argv.index("--md") + 1]).write_text("\n".join(lines) + "\n", encoding="utf-8")
