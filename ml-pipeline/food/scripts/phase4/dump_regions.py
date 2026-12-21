"""Phase 4 fix: dump detector regions + classifier names for the region-merge evaluation.

    data/venv_p3/Scripts/python scripts/phase4/dump_regions.py            # desi_test + val

For each image of the Roboflow val and desi_test splits:
  - the food detector ONNX (the browser file) with the browser's square 640 letterbox, conf 0.25;
  - each FOOD region: box (640 space), mask on the 160x160 proto grid (as the app gets it), score;
  - its crop (box in the original photo) named by BOTH shipped classifiers (Transformers.js 4-bit ONNX
    encoders, same preprocessing as the browser, via scripts/phase2/evaluate.Encoder) -> top-3.
  - the annotated food count.
Writes data/processed/phase4/regions_<split>.json (not committed: contains no images, but is large).
The merge itself runs in JS (motionforge-frontend/src/utils/nutrition/regionMerge.js) via
scripts/phase4/merge_eval.mjs, so the evaluated code is the shipped code.
"""
from __future__ import annotations

import base64
import glob
import json
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image

FOOD = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(FOOD / "scripts" / "phase2"))
sys.path.insert(0, str(FOOD / "scripts" / "phase3"))
sys.path.insert(0, str(FOOD / "scripts"))
os.environ.setdefault("HF_HOME", str(FOOD / "data" / "hf_cache"))
import phase3_lib as P  # noqa: E402
from evaluate import Encoder, load_classifier  # noqa: E402

RF = FOOD / "data" / "processed" / "phase3" / "roboflow_yolo"
MODEL = FOOD / "data" / "processed" / "phase3" / "outputs" / "stageB_kaggle" / "outputs" / "food_detector_yolov8n_seg.onnx"
OUT = FOOD / "data" / "processed" / "phase4"


def softmax(z):
    z = z - z.max(1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(1, keepdims=True)


def main() -> None:
    from ultralytics import YOLO
    OUT.mkdir(parents=True, exist_ok=True)
    det = YOLO(str(MODEL), task="segment")
    encs = {e: (Encoder(e, "q4"), load_classifier(e)) for e in ("clip", "siglip")}
    for split in ("desi_test", "val"):
        rows = []
        for ip in sorted(glob.glob(str(RF / "images" / split / "*"))):
            stem = Path(ip).stem
            true = P.count_from_label(open(RF / "labels" / split / f"{stem}.txt").read(), 0)
            r = det.predict(ip, conf=0.25, imgsz=640, verbose=False)[0]
            img = Image.open(ip).convert("RGB")
            regs = []
            if r.boxes is not None and len(r.boxes):
                cls = r.boxes.cls.cpu().numpy().astype(int)
                xyxy = r.boxes.xyxy.cpu().numpy()          # original-image pixels
                conf = r.boxes.conf.cpu().numpy()
                masks = r.masks.data.cpu().numpy() if r.masks is not None else None   # letterboxed input space
                h0, w0 = r.orig_shape
                s = 640 / max(h0, w0)
                padx, pady = (640 - w0 * s) / 2, (640 - h0 * s) / 2
                crops, keep = [], []
                for k in np.where(cls == 0)[0]:
                    x0, y0, x1, y1 = xyxy[k]
                    crops.append(img.crop((int(x0), int(y0), int(np.ceil(x1)), int(np.ceil(y1)))))
                    keep.append(k)
                names = {}
                if crops:
                    for e, (E, C) in encs.items():
                        S = softmax(E(crops) @ C["W"].T + C["b"])
                        names[e] = [[{"cls": C["classes"][j], "p": round(float(S[i, j]), 4)} for j in np.argsort(-S[i])[:3]] for i in range(len(crops))]
                for n, k in enumerate(keep):
                    m = masks[k]
                    m160 = (m.reshape(160, m.shape[0] // 160, 160, m.shape[1] // 160).max(axis=(1, 3)) > 0.5).astype(np.uint8) if m.shape[0] != 160 else (m > 0.5).astype(np.uint8)
                    x0, y0, x1, y1 = xyxy[k]
                    regs.append(dict(box=[round(float(x0 * s + padx), 1), round(float(y0 * s + pady), 1), round(float(x1 * s + padx), 1), round(float(y1 * s + pady), 1)],
                                     score=round(float(conf[k]), 4), mask=base64.b64encode(np.packbits(m160.ravel())).decode(),
                                     top={e: names[e][n] for e in names}))
            rows.append(dict(image=stem, true_food=int(true), regions=regs))
        json.dump(dict(split=split, model=MODEL.name, mask_grid=160, rows=rows), open(OUT / f"regions_{split}.json", "w"))
        print(split, len(rows), "images,", sum(len(x["regions"]) for x in rows), "food regions,", sum(x["true_food"] for x in rows), "annotated")


if __name__ == "__main__":
    main()
