"""
Known regression vs the old two-pose engine for push-up, side bend and row: per view, where the
current validator loses reps (never detected as an attempt vs rejected by a rule) and which
triggers raise false "wrong exercise" alerts. Good-form videos, reference counts from
reps.reference_count (as evaluate_movement.py).

  python regression_breakdown.py [movement_validation.json]   → prints markdown
"""
import json
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

from features import load_frames
from reps import reference_count

ROOT = Path(__file__).resolve().parent
EX = {"push_up": "Push-up", "abs": "Side bend", "back": "Row"}
SUPPORTED = {"abs": {"front"}}

after = pd.DataFrame(json.loads((ROOT / (sys.argv[1] if len(sys.argv) > 1 else "movement_validation.json")).read_text()))
before = pd.DataFrame(json.loads((ROOT / "validation_before_redesign.json").read_text()))[["id", "reps"]].rename(columns={"reps": "old"})
df = after.merge(before, on="id", how="left")
df = df[df.exercise.isin(EX) & (df.view != "user")]
fr = load_frames(list(EX))
ref = {vid: reference_count(g.sort_values("frame").reset_index(drop=True), g.exercise.iloc[0], float(g.fps.iloc[0]))
       for vid, g in fr[fr.found == 1].groupby("id")}
df["ref"] = df.id.map(ref)

acc = lambda d, col: 1 - (d[col] - d.ref).abs().sum() / max(1, d.ref.sum())
print("| Exercise | View | Videos | Old engine | Now | Reference reps | Missed: never an attempt | Missed: rejected (top rules) | Extra counted |")
print("|---|---|---|---|---|---|---|---|---|")
for ex, name in EX.items():
    g = df[(df.exercise == ex) & (df.quality == "good") & df.ref.notna()]
    for view in sorted(g.view.unique()):
        d = g[g.view == view]
        never = (d.ref - d.attempts).clip(lower=0).sum()
        reasons = Counter()
        for r in d.reasons:
            reasons.update(r or {})
        rej = sum(reasons.values())
        extra = (d.counted - d.ref).clip(lower=0).sum()
        top = ", ".join(f"{k} {v}" for k, v in reasons.most_common(4)) or "—"
        sup = "" if view in SUPPORTED.get(ex, {view}) else " (unsupported)"
        print(f"| {name} | {view}{sup} | {len(d)} | {acc(d, 'old'):.1%} | {acc(d, 'counted'):.1%} | {int(d.ref.sum())} | "
              f"{int(never)} ({never / max(1, d.ref.sum()):.0%}) | {rej} ({rej / max(1, d.ref.sum()):.0%}): {top} | {int(extra)} |")

print("\n| Exercise | View | Videos (good + bad) | Any false alert | Triggers (videos) |")
print("|---|---|---|---|---|")
for ex, name in EX.items():
    g = df[df.exercise == ex]
    for view in sorted(g.view.unique()):
        d = g[g.view == view]
        tr = Counter(t for ts in d.triggers for t in set(ts or []))
        n = int((d.triggers.map(lambda t: bool(t))).sum())
        print(f"| {name} | {view} | {len(d)} | {n} ({n / len(d):.1%}) | {', '.join(f'{k} {v}' for k, v in tr.most_common()) or '—'} |")
