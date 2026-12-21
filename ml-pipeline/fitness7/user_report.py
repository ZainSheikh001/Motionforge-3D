"""Replays the user's clips with a chosen exercise selected and prints what the app shows."""
import json, subprocess, os, sys
import pandas as pd
SELECTIONS = sys.argv[1:] or ["dumbbell_bent_over_row", "dumbbell_side_bend", "pushup"]
for sel in SELECTIONS:
    env = dict(os.environ, SELECT=sel, LOOP_S="30", OUT="val_user.json")
    subprocess.run(["node", "--import", "./esm-loader.mjs", "validate_app.mjs", "deadlift,bicep_curl,squat,hip_thrust"],
                   env=env, capture_output=True, check=True)
    d = pd.DataFrame(json.load(open("val_user.json")))
    d = d[d.view == "user"]
    print(f"\n=== selected: {sel}")
    for r in d.itertuples():
        top = sorted(r.clsHist.items(), key=lambda kv: -kv[1])[:3] if isinstance(r.clsHist, dict) else []
        t = f"{r.firstMismatchFrame / 30:.1f}s" if r.firstMismatchFrame == r.firstMismatchFrame and r.firstMismatchFrame is not None else "-"
        print(f"  {r.exercise:10s} {r.id[8:11]} reps={r.reps:3d} strict={r.strictReps:2d}  alert_first={r.firstMismatchType} ({r.firstSource}, {t})  "
              f"alert_end={r.finalMismatchType}  frames_in_alert={r.mismatchFraction:.0%}  classifier={top}")
