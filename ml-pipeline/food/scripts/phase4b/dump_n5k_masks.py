"""Checkpoint 4b, plate scale: the food detector's masks on Nutrition5k overhead photos (browser setup:
ONNX model, square 640 letterbox, conf 0.25), so the JS plate detector can be evaluated in Node.

    data/venv_p3/Scripts/python scripts/phase4b/dump_n5k_masks.py
Writes data/processed/phase4b/n5k_masks.json: per dish id, split, mass, kcal, type, and the union of
the food masks on the 160 grid (packed bits, base64). Large, not committed.
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np

FOOD = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(FOOD / "scripts" / "phase3"))
from portion_calibration import N5K, n5k_meta  # noqa: E402

MODEL = FOOD / "data/processed/phase3/outputs/stageB_kaggle/outputs/food_detector_yolov8n_seg.onnx"
OUT = FOOD / "data" / "processed" / "phase4b"


def main() -> None:
    from ultralytics import YOLO
    OUT.mkdir(parents=True, exist_ok=True)
    det = YOLO(str(MODEL), task="segment")
    meta = n5k_meta()
    rows = []
    for split in ("train", "test"):
        ids = [l.strip() for l in open(N5K / "dish_ids" / "splits" / f"depth_{split}_ids.txt") if l.strip()]
        for i in ids:
            img = N5K / "imagery" / "realsense_overhead" / i / "rgb.png"
            if i not in meta.index or not img.exists() or meta.loc[i].mass <= 0:
                continue
            r = det.predict(str(img), conf=0.25, imgsz=640, verbose=False)[0]
            grid = np.zeros((160, 160), np.uint8)
            if r.masks is not None:
                cls = r.boxes.cls.cpu().numpy().astype(int)
                m = r.masks.data.cpu().numpy()            # letterboxed 640 x 640
                for k in np.where(cls == 0)[0]:
                    grid |= (m[k].reshape(160, 4, 160, 4).max(axis=(1, 3)) > 0.5).astype(np.uint8)
            h0, w0 = r.orig_shape
            rows.append(dict(id=i, split=split, mass=float(meta.loc[i].mass), kcal=float(meta.loc[i].kcal), type=meta.loc[i].type,
                             w=int(w0), h=int(h0), cells=int(grid.sum()), mask=base64.b64encode(np.packbits(grid.ravel())).decode()))
        print(split, sum(r["split"] == split for r in rows), flush=True)
    json.dump(rows, open(OUT / "n5k_masks.json", "w"))
    print("dishes", len(rows))


if __name__ == "__main__":
    main()
