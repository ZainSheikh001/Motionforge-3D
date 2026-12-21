"""Phase 3 shared code (Colab notebook + local scripts): mask -> YOLO-seg conversion and
food-count scoring.

Class-agnostic detector: every food region is class 0 "food" (class 1 "reference" = coin
exists only in the Roboflow fine-tune data). FoodSeg103 / UECFoodPix masks are SEMANTIC
(one id per pixel), so each class's mask is split into connected regions: every separate
piece of food becomes its own instance (two kababs -> two instances).
"""
from __future__ import annotations

import numpy as np

MIN_AREA_FRAC = 0.002      # regions smaller than 0.2 % of the image are dropped (mask noise)
EPS_FRAC = 0.004           # polygon simplification: epsilon = 0.4 % of the region perimeter


def mask_to_polygons(class_mask: np.ndarray, background: tuple = (0,)) -> list[np.ndarray]:
    """Semantic mask (H x W, class id per pixel) -> list of polygons (N x 2, pixel coords),
    one per connected region of each non-background class."""
    import cv2
    h, w = class_mask.shape
    out = []
    for cls in np.unique(class_mask):
        if cls in background:
            continue
        binary = (class_mask == cls).astype(np.uint8)
        n, lab, stats, _ = cv2.connectedComponentsWithStats(binary, connectivity=8)
        for i in range(1, n):
            if stats[i, cv2.CC_STAT_AREA] < MIN_AREA_FRAC * h * w:
                continue
            comp = (lab == i).astype(np.uint8)
            cnts, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if not cnts:
                continue
            c = max(cnts, key=cv2.contourArea)
            c = cv2.approxPolyDP(c, EPS_FRAC * cv2.arcLength(c, True), True)
            if len(c) >= 3:
                out.append(c.reshape(-1, 2))
    return out


def yolo_seg_lines(polys: list[np.ndarray], w: int, h: int, cls: int = 0) -> list[str]:
    lines = []
    for p in polys:
        xy = " ".join(f"{x / w:.6f} {y / h:.6f}" for x, y in p)
        lines.append(f"{cls} {xy}")
    return lines


def count_from_label(label_text: str, cls: int = 0) -> int:
    return sum(1 for line in label_text.splitlines() if line.strip() and int(line.split()[0]) == cls)


def count_scores(pairs: list[tuple[int, int]]) -> dict:
    """pairs = (true food count, predicted food count) per image."""
    t = np.array([p[0] for p in pairs])
    p = np.array([p[1] for p in pairs])
    return dict(images=int(len(t)), exact_count_accuracy=float((t == p).mean()) if len(t) else None,
                within_one=float((np.abs(t - p) <= 1).mean()) if len(t) else None,
                count_mae=float(np.abs(t - p).mean()) if len(t) else None,
                true_total=int(t.sum()), predicted_total=int(p.sum()))
