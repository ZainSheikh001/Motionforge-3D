"""Item 4: grams per cm2 of food area, calibrated with OUR detector's masks, and the portion error.

    data/venv_p3/Scripts/python scripts/phase3/portion_calibration.py --model <food_detector.pt> [--limit N] [--tag test]

Nutrition5k (heaped / plated food, US cafeteria):
  - overhead RealSense RGB 640x480; the paper (Thames et al. 2021, sec. 4.4) gives the camera at 35.9 cm
    from the capture plane and 5.957e-3 cm2 per pixel there -> food area = food-mask pixels x 5.957e-3.
    (Food surfaces sit above the plane, so the true area per pixel is slightly smaller: area is a little
    OVER-estimated, the same way for fitting and testing.)
  - dish type from the ingredient list (share of the dish weight): rice >= 40 % -> rice; lentils / beans /
    chickpeas / hummus >= 40 % -> legume; else mixed.
  - grams / cm2 = median(mass / area) over the depth TRAIN split, per type; error on the depth TEST split.
ECUSTFD (countable items: fruit, egg, bread, bun ...): top-view images; the 1-yuan coin (25.0 mm, README)
  gives cm per pixel from its annotated box; the food area = our detector's food mask inside the annotated
  food box. grams / cm2 per type, error by leave-one-item-out (all images of the held-out item are excluded
  from the fit). The detector's own coin size is compared with the annotated coin (the app's coin path).
Reported: MAE in grams and as % of the true weight, and kcal MAE (Nutrition5k: the dish's own kcal per g x
the weight error), next to the baseline "every dish = the median training weight".
"""
from __future__ import annotations

import argparse
import csv
import json
import statistics
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pandas as pd

FOOD = Path(__file__).resolve().parents[2]
N5K = FOOD / "data" / "raw" / "nutrition5k"
ECU = FOOD / "data" / "raw" / "ecustfd" / "ECUSTFD-resized--master"
EVID = FOOD / "reports" / "evidence"
CM2_PER_PX_N5K = 5.957e-3
COIN_MM = 25.0
CONF = 0.25


def n5k_meta() -> pd.DataFrame:
    rows = []
    for f in ("dish_metadata_cafe1.csv", "dish_metadata_cafe2.csv"):
        for r in csv.reader(open(N5K / "metadata" / f, encoding="utf-8")):
            ing = [(r[i + 1].lower(), float(r[i + 2])) for i in range(6, len(r) - 6, 7)]
            mass = float(r[2])
            share = lambda keys: sum(g for n, g in ing if any(k in n for k in keys)) / mass if mass else 0
            typ = "rice" if share(["rice"]) >= 0.4 else "legume" if share(["lentil", "bean", "chickpea", "hummus", "garbanzo"]) >= 0.4 else "mixed"
            rows.append(dict(dish_id=r[0], kcal=float(r[1]), mass=mass, type=typ))
    return pd.DataFrame(rows).drop_duplicates("dish_id").set_index("dish_id")


def food_mask(model, img, box=None) -> tuple[int, list]:
    """Pixels covered by the union of 'food' masks (class 0), optionally only inside box; coin boxes (class 1)."""
    r = model.predict(img, conf=CONF, imgsz=640, verbose=False, retina_masks=True)[0]
    h, w = r.orig_shape
    m = np.zeros((h, w), bool)
    coins = []
    if r.masks is not None:
        for k, c in enumerate(r.boxes.cls.cpu().numpy().astype(int)):
            if c == 0:
                m |= r.masks.data[k].cpu().numpy() > 0.5
            else:
                coins.append(r.boxes.xyxy[k].cpu().numpy().tolist())
    if box is not None:
        x0, y0, x1, y1 = box
        inside = np.zeros_like(m)
        inside[y0:y1, x0:x1] = True
        m &= inside
    return int(m.sum()), coins


def mae(pred, true):
    e = np.abs(np.asarray(pred) - np.asarray(true))
    return float(e.mean()), float((e / np.asarray(true)).mean() * 100)


def run_n5k(model, limit: int | None) -> dict:
    meta = n5k_meta()
    split = {s: [l.strip() for l in open(N5K / "dish_ids" / "splits" / f"depth_{s}_ids.txt") if l.strip()] for s in ("train", "test")}
    rows = []
    for s, ids in split.items():
        ids = [i for i in ids if i in meta.index and (N5K / "imagery" / "realsense_overhead" / i / "rgb.png").exists()]
        for i in ids[:limit] if limit else ids:
            px, _ = food_mask(model, str(N5K / "imagery" / "realsense_overhead" / i / "rgb.png"))
            rows.append(dict(dish_id=i, split=s, area_cm2=px * CM2_PER_PX_N5K, **meta.loc[i].to_dict()))
    d = pd.DataFrame(rows)
    d = d[d.mass > 0]
    tr, te = d[(d.split == "train") & (d.area_cm2 > 0)], d[d.split == "test"].copy()
    gpc = {t: float((g.mass / g.area_cm2).median()) for t, g in tr.groupby("type")}
    gpc_all = float((tr.mass / tr.area_cm2).median())
    te["pred_type"] = te.area_cm2 * te.type.map(gpc).fillna(gpc_all)
    te["pred_all"] = te.area_cm2 * gpc_all
    te["pred_base"] = float(tr.mass.median())
    kpg = te.kcal / te.mass
    res = dict(n_train=len(tr), n_test=len(te), test_no_food_found=int((te.area_cm2 == 0).sum()),
               grams_per_cm2_by_type={t: round(v, 3) for t, v in gpc.items()}, grams_per_cm2_all=round(gpc_all, 3),
               type_counts_train=tr.type.value_counts().to_dict())
    for name in ("pred_type", "pred_all", "pred_base"):
        g, gp = mae(te[name], te.mass)
        res[name] = dict(mae_g=round(g, 1), mae_pct=round(gp, 1), mae_kcal=round(float((np.abs(te[name] - te.mass) * kpg).mean()), 1))
    res["by_type"] = {t: dict(n=len(g), mae_g=round(mae(g.pred_type, g.mass)[0], 1), mae_pct=round(mae(g.pred_type, g.mass)[1], 1))
                      for t, g in te.groupby("type")}
    d.to_csv(EVID / "portion_n5k_rows.csv", index=False)
    return res


def run_ecustfd(model, limit: int | None) -> dict:
    sheets = pd.read_excel(ECU / "density.xls", sheet_name=None)
    weight = {r.id: float(r["weight(g)"]) for df in sheets.values() for _, r in df.iterrows()}
    rows = []
    files = sorted(p for p in (ECU / "Annotations").glob("*.xml") if "T(" in p.name)
    for p in files[:limit] if limit else files:
        root = ET.parse(p).getroot()
        objs = [(o.findtext("name"), [int(float(o.find("bndbox").findtext(k))) for k in ("xmin", "ymin", "xmax", "ymax")]) for o in root.iter("object")]
        coin = [b for n, b in objs if n == "coin"]
        foods = [(n, b) for n, b in objs if n != "coin"]
        if len(coin) != 1 or len(foods) != 1:      # one food per image only: weights are per item
            continue
        item = p.name.split("T(")[0]
        if item not in weight:
            continue
        cb = coin[0]
        coin_px = ((cb[2] - cb[0]) + (cb[3] - cb[1])) / 2
        cm_per_px = COIN_MM / 10 / coin_px
        img = str(ECU / "JPEGImages" / root.findtext("filename"))
        px, det_coins = food_mask(model, img, foods[0][1])
        det_coin_px = None
        if det_coins:
            c = det_coins[0]
            det_coin_px = ((c[2] - c[0]) + (c[3] - c[1])) / 2
        rows.append(dict(image=p.stem, item=item, type=foods[0][0], weight_g=weight[item], area_cm2=px * cm_per_px ** 2,
                         coin_px_annot=coin_px, coin_px_detector=det_coin_px))
    d = pd.DataFrame(rows)
    d.to_csv(EVID / "portion_ecustfd_rows.csv", index=False)
    d = d[d.area_cm2 > 0]
    preds = []
    for item, g in d.groupby("item"):
        rest = d[(d.item != item) & (d.type == g.type.iloc[0])]
        if len(rest) == 0:
            continue
        gpc = float((rest.weight_g / rest.area_cm2).median())
        for r in g.itertuples():
            preds.append(dict(type=r.type, true=r.weight_g, pred=r.area_cm2 * gpc, base=float(rest.weight_g.median())))
    p = pd.DataFrame(preds)
    res = dict(n_images=len(d), n_items=d.item.nunique(),
               grams_per_cm2_by_type={t: round(float((g.weight_g / g.area_cm2).median()), 3) for t, g in d.groupby("type")},
               area_method=dict(zip(("mae_g", "mae_pct"), map(lambda x: round(x, 1), mae(p.pred, p.true)))),
               baseline_median_weight=dict(zip(("mae_g", "mae_pct"), map(lambda x: round(x, 1), mae(p.base, p.true)))),
               by_type={t: dict(n=len(g), mae_g=round(mae(g.pred, g.true)[0], 1), mae_pct=round(mae(g.pred, g.true)[1], 1),
                                base_mae_pct=round(mae(g.base, g.true)[1], 1)) for t, g in p.groupby("type")})
    dc = d.dropna(subset=["coin_px_detector"])
    res["detector_coin"] = dict(found_in=f"{len(dc)} of {len(d)} images",
                                diameter_error_pct_median=round(float((np.abs(dc.coin_px_detector - dc.coin_px_annot) / dc.coin_px_annot).median() * 100), 1) if len(dc) else None)
    return res


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--tag", default="")
    a = ap.parse_args()
    from ultralytics import YOLO
    model = YOLO(a.model)
    res = dict(model=a.model, conf=CONF, nutrition5k=run_n5k(model, a.limit), ecustfd=run_ecustfd(model, a.limit))
    out = EVID / f"portion_calibration{('_' + a.tag) if a.tag else ''}.json"
    json.dump(res, open(out, "w"), indent=1)
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
