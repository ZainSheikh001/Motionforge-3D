"""
QA Part D — landmark stability on the evaluation clips (MediaPipe FULL model = the app's model,
the pipeline's bin/ landmarks): jitter while the person is still and tracking loss.
  jitter     = for each clip, the stillest 1-s window (least total key-joint motion); per key joint
               the frame-to-frame displacement std in that window (normalised image units and px
               of a 640-px-wide frame) — what remains when the body barely moves
  tracking loss = frames without a pose / all frames
  python ml-pipeline/fitness7/part_d/stability.py → docs/testing/results/part-d/stability.csv
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

REPO = Path(__file__).resolve().parents[3]
BIN = REPO / "ml-pipeline" / "fitness7" / "bin"
RES = REPO / "docs" / "testing" / "results" / "part-d"
KEY = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
index = {v["id"]: v for v in json.loads((BIN / "index.json").read_text())}
man = pd.read_csv(RES / "manifest.csv")
rows = []
for m in man.itertuples():
    v = index.get(m.id) or next((x for k, x in index.items() if k.startswith(f"subject_{m.subject}_")), None) if m.source == "team" else index.get(m.id)
    if v is None:
        continue
    a = np.fromfile(BIN / f"{v['id']}.bin", dtype=np.float32).reshape(v["frames"], 33, 8)
    img = a[:, :, :2]
    found = ~np.isnan(a[:, 0, 0])
    fps = float(v["fps"])
    win = max(3, int(round(fps)))
    xy = img[:, KEY, :]
    step = np.linalg.norm(np.diff(xy, axis=0), axis=-1)            # frames-1 × joints
    motion = np.nansum(step, axis=1)
    best, bi = None, None
    for i in range(0, len(motion) - win):
        seg = motion[i:i + win]
        if np.isnan(step[i:i + win]).any():
            continue
        s = seg.sum()
        if best is None or s < best:
            best, bi = s, i
    jit = float(np.nanmean(np.nanstd(step[bi:bi + win], axis=0))) if bi is not None else np.nan
    rows.append({"id": m.id, "exercise": m.exercise, "quality": m.quality, "view": m.view, "source": m.source,
                 "tracking_loss_pct": round(100 * (1 - found.mean()), 2),
                 "still_jitter_norm": round(jit, 5), "still_jitter_px640": round(jit * 640, 2)})
d = pd.DataFrame(rows)
d.to_csv(RES / "stability.csv", index=False)
print(d.groupby("exercise")[["tracking_loss_pct", "still_jitter_px640"]].agg(["mean", "max"]).round(2))
