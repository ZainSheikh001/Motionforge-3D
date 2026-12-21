"""
Derives the bands for utils/movementSpecs.js from good-form footage replayed through the
app's own calculateAllAngles() (angles.csv):
  movers      — 5th / 50th / 95th percentile of the value at rep start and at the working
                end of the rep, and of the range of motion
  stabilizers — 97th percentile of the largest drift from the rep-start value
                (relative checks) and the 2nd / 98th percentile of the absolute value
                during reps (absolute checks)
Bad-form reps are summarised alongside for contrast.

Data: fitness7 dataset (push-up, side bend [front only], row, squat, bicep curl) and the
Kaggle frame sequences (deadlift, hip thrust).

  python derive_specs.py            → prints tables, writes spec_bands.json
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.ndimage import median_filter
from scipy.signal import find_peaks

from features import load_frames

ROOT = Path(__file__).resolve().parent

# exercise → units (one rep stream each): (unit, mover column, 'min'|'max'|'absmax', min prominence)
UNITS = {
    "squat": [("body", "avgKneeAngle", "min", 25)],
    "deadlift": [("body", "avgHipAngle", "min", 25)],
    "bicep_curl": [("left", "leftElbowAngle", "min", 35), ("right", "rightElbowAngle", "min", 35)],
    "hip_thrust": [("body", "avgHipAngle", "max", 20)],
    "push_up": [("body", "avgElbowAngle", "min", 25)],
    "abs": [("body", "trunkSideBendDeg", "max", 8)],
    "back": [("left", "leftElbowAngle", "min", 25), ("right", "rightElbowAngle", "min", 25)],
    # dumbbell shoulder press (dataset folder "shoulder", added 2026-12-05): the rep peaks when the elbow is extended
    "shoulder": [("left", "leftElbowAngle", "max", 30), ("right", "rightElbowAngle", "max", 30)],
}

# columns summarised per rep; {s} expands to left/right for per-arm units
FIELDS = {
    "squat": ["avgKneeAngle", "avgHipAngle", "trunkInclineDeg", "trunkSagittalDeg", "leftKneeValgus", "rightKneeValgus",
              "kneeDiff", "leftHeelLift", "rightHeelLift", "minElbowAngle", "leftShoulderFlexionDeg", "rightShoulderFlexionDeg"],
    "deadlift": ["avgHipAngle", "trunkInclineDeg", "avgKneeAngle", "minElbowAngle", "spineAngle",
                 "leftWristThighDist", "rightWristThighDist", "leftShoulderFlexionDeg"],
    "bicep_curl": ["{s}ElbowAngle", "{s}ShoulderFlexionDeg", "{s}ShoulderAbductionDeg", "{s}ElbowTorsoDist",
                   "trunkInclineDeg", "trunkSagittalDeg", "{s}ShoulderElevation", "avgHipAngle", "avgKneeAngle"],
    "hip_thrust": ["avgHipAngle", "avgKneeAngle", "trunkInclineDeg", "minElbowAngle"],
    "push_up": ["avgElbowAngle", "avgHipAngle", "avgKneeAngle", "trunkInclineDeg", "bodyLineHipOffset",
                "leftShoulderAbductionDeg", "rightShoulderAbductionDeg", "fhpAngle"],
    "abs": ["trunkSideBendDeg", "trunkSagittalDeg", "shoulderFacingRatio", "minElbowAngle",
            "leftShoulderAbductionDeg", "rightShoulderAbductionDeg", "avgKneeAngle", "avgHipAngle", "torsoTwistDeg"],
    "back": ["{s}ElbowAngle", "{s}ElbowBehindTorso", "{s}ShoulderFlexionDeg", "{s}ShoulderAbductionDeg",
             "trunkInclineDeg", "avgHipAngle", "avgKneeAngle", "{s}WristTravel", "spineAngle"],
    "shoulder": ["{s}ElbowAngle", "{s}WristUp", "{s}ShoulderAbductionDeg", "{s}ElbowTorsoDist", "{s}ShoulderElevation",
                 "trunkInclineDeg", "trunkSagittalDeg", "avgHipAngle", "avgKneeAngle", "elbowDiff", "wristUpDiff",
                 "shoulderTilt", "otherElbowAngle"],
}


def fill(x):
    return pd.Series(x).interpolate(limit_direction="both").to_numpy()


def segment(x, kind, prom, fps):
    x = median_filter(fill(x), size=5, mode="nearest")
    sig = -x if kind == "min" else x
    peaks, _ = find_peaks(sig, prominence=prom, distance=max(1, int(0.6 * fps)))
    troughs, _ = find_peaks(-sig, distance=max(1, int(0.3 * fps)))
    out = []
    for p in peaks:
        b, a = troughs[troughs < p], troughs[troughs > p]
        out.append((int(b[-1]) if len(b) else 0, int(p), int(a[0]) if len(a) else len(x) - 1))
    return out


def add_derived(g, side):
    g = g.copy()
    g["kneeDiff"] = (g.leftKneeAngle - g.rightKneeAngle).abs()
    if "leftWristUp" in g:                          # shoulder press: uneven arms
        g["elbowDiff"] = (g.leftElbowAngle - g.rightElbowAngle).abs()
        g["wristUpDiff"] = (g.leftWristUp - g.rightWristUp).abs()
    for s in ("left", "right"):
        g[f"{s}WristTravel"] = np.nan
    return g


def rep_rows(df, ex):
    rows = []
    for vid, g in df.groupby("id", sort=False):
        g = add_derived(g.sort_values("frame").reset_index(drop=True), None)
        fps = float(g.fps.iloc[0])
        for unit, col, kind, prom in UNITS[ex]:
            side = unit if unit in ("left", "right") else "left"
            for s, b, e in segment(g[col].to_numpy(float), kind, prom, fps):
                win = g.iloc[s:e + 1]
                st = g.iloc[s:min(s + 3, e + 1)]
                r = {"id": vid, "unit": unit, "quality": g.quality.iloc[0], "view": g.view.iloc[0],
                     "dur_s": (e - s) / fps}
                # wrist travel: largest horizontal distance from the rep-start wrist position
                wx, wz = win[f"{side}WristHX"].to_numpy(), win[f"{side}WristHZ"].to_numpy()
                g.loc[s:e, f"{side}WristTravel"] = np.hypot(wx - np.nanmedian(wx[:3]), wz - np.nanmedian(wz[:3]))
                win = g.iloc[s:e + 1]
                for f in FIELDS[ex]:
                    c = f.format(s=side)
                    if c == "otherElbowAngle":           # the other arm's elbow (both arms press together?)
                        c = f"{'right' if side == 'left' else 'left'}ElbowAngle"
                    if c not in g:
                        continue
                    x0 = st[c].median()
                    v = win[c]
                    key = f.replace("{s}", "")
                    r[f"{key}@start"] = x0
                    r[f"{key}@end"] = g[c].iloc[max(0, b - 2):b + 3].median()
                    r[f"{key}@dev"] = (v - x0).abs().max()
                    r[f"{key}@min"] = v.min()
                    r[f"{key}@max"] = v.max()
                rows.append(r)
    return pd.DataFrame(rows)


def main():
    import sys
    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
    # --only <exercise>: derive that exercise alone and MERGE it into spec_bands.json (the others stay byte-for-byte)
    bands = json.loads((ROOT / "spec_bands.json").read_text()) if only else {}
    pd.set_option("display.width", 220)
    for ex in ([only] if only else UNITS):
        df = load_frames([ex])
        df = df[(df.found == 1) & (df.view != "user")]
        if ex == "abs":
            df = df[df.view == "front"]
        r = rep_rows(df, ex)
        good, bad = r[r.quality == "good"], r[r.quality == "bad"]
        print(f"\n=== {ex}: {len(good)} good reps / {good.id.nunique()} videos"
              + (f", {len(bad)} bad reps" if len(bad) else ""))
        stats = {}
        for c in [c for c in r.columns if "@" in c]:
            q = good[c].quantile([.02, .05, .5, .95, .97, .98])
            stats[c] = {f"p{int(k*100)}": round(float(v), 3) for k, v in q.items()}
            if len(bad):
                stats[c]["bad_p50"] = round(float(bad[c].median()), 3)
                stats[c]["bad_p90"] = round(float(bad[c].quantile(.9)), 3)
        tbl = pd.DataFrame(stats).T
        print(tbl.to_string())
        bands[ex] = {"reps": int(len(good)), "videos": int(good.id.nunique()), "stats": stats}
    (ROOT / "spec_bands.json").write_text(json.dumps(bands, indent=1))


if __name__ == "__main__":
    main()
