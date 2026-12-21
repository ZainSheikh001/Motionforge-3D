"""Phase 3: prepare our Roboflow "Pakistan Foods" export (COCO segmentation) for the detector.

    python scripts/phase3/prepare_roboflow.py

Input (never modified): data/raw/roboflow_pakistan_foods/{train,valid,test}/_annotations.coco.json + images
Output: data/processed/phase3/roboflow_yolo/
          images/{train,val,desi_test}/*.jpg   labels/{train,val,desi_test}/*.txt   (YOLO-seg)
          data.yaml   manifest.csv (one row per image: split, classes, dedup info)
        reports/evidence/phase3_roboflow_prep.json

Rules (decision 2026-11-23):
  * Detector classes: 0 = food (every food class), 1 = reference (Coin).
  * Duplicates: exact (SHA-1) and near (pHash <= 4) duplicates WITHIN Roboflow are reduced to one
    image; duplicates of OTHER datasets (ECUSTFD, web images, Khana, Food-101, Kaggle sets,
    FoodSight hashes) are recorded. They may stay in detector training, but never in the
    desi test set.
  * Desi test set: images that contain a desi class (Biryani, Samosa, Roti, Channey, Qourma,
    Jalebi) and are NOT duplicates of any other dataset. DESI_TEST_FRAC of them per rarest desi
    class (seeded) are held out; never trained on.
  * The original Roboflow train / valid / test split is ignored (it is random and tiny for
    valid); our split: desi_test as above, then 15 % of the rest as val, stratified by the
    image's rarest class.
"""
from __future__ import annotations

import hashlib
import json
import random
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "phase2"))
from common import EVIDENCE, PROCESSED, RAW  # noqa: E402
from phase2_lib import duplicate_clusters  # noqa: E402

SRC = RAW / "roboflow_pakistan_foods"
OUT = PROCESSED / "phase3" / "roboflow_yolo"
DESI = {"Biryani", "Samosa", "Roti", "Channey", "Qourma", "Jalebi"}
REFERENCE = {"Coin"}
DESI_TEST_FRAC = 0.4
VAL_FRAC = 0.15
SEED = 20261123
OTHER_SOURCES = {"ecustfd", "web_images", "web_images_rejected", "khana", "food101", "kaggle_indian_food",
                 "kaggle_izbaiman"}


def load() -> pd.DataFrame:
    import imagehash
    from PIL import Image
    rows = []
    for ann_file in sorted(SRC.glob("*/_annotations.coco.json")):
        coco = json.loads(ann_file.read_text(encoding="utf-8"))
        cats = {c["id"]: c["name"] for c in coco["categories"]}
        anns = defaultdict(list)
        for a in coco["annotations"]:
            anns[a["image_id"]].append(dict(cls=cats[a["category_id"]], seg=a["segmentation"], bbox=a["bbox"],
                                            area=a.get("area")))
        for im in coco["images"]:
            p = ann_file.parent / im["file_name"]
            data = p.read_bytes()
            with Image.open(p) as pil:
                ph = str(imagehash.phash(pil.convert("RGB")))
            rows.append(dict(rf_split=ann_file.parent.name, file=im["file_name"], path=str(p),
                             width=im["width"], height=im["height"], anns=anns[im["id"]],
                             classes=sorted({a["cls"] for a in anns[im["id"]]}),
                             sha1=hashlib.sha1(data).hexdigest(), phash=ph))
    return pd.DataFrame(rows)


def yolo_lines(anns: list[dict], w: int, h: int) -> list[str]:
    out = []
    for a in anns:
        cls = 1 if a["cls"] in REFERENCE else 0
        for poly in a["seg"]:                      # COCO polygon list(s), absolute pixels
            if len(poly) < 6:
                continue
            xy = [f"{(poly[i] / w):.6f} {(poly[i + 1] / h):.6f}" for i in range(0, len(poly), 2)]
            out.append(f"{cls} " + " ".join(xy))
    return out


def main() -> None:
    df = load()
    n_images = len(df)
    # 1) duplicates inside Roboflow
    cid, hist_in = duplicate_clusters(list(df.sha1), list(df.phash), 4)
    df["cluster"] = cid
    keep = df.sort_values(["cluster", "rf_split", "file"]).drop_duplicates("cluster", keep="first").index
    dropped_within = df.loc[~df.index.isin(keep)]
    df = df.loc[keep].copy()
    # 2) duplicates of other datasets
    h = pd.read_csv(PROCESSED / "image_hashes.csv", dtype=str)
    h = h[(h.ok == "1") & h.path.str.split("/").str[0].isin(OTHER_SOURCES)]
    cid2, _ = duplicate_clusters(list(h.sha1) + list(df.sha1), list(h.phash) + list(df.phash), 4)
    ref = cid2[:len(h)]
    src_of_cluster = defaultdict(set)
    for c, p in zip(ref, h.path):
        src_of_cluster[c].add(p.split("/")[0])
    df["dup_of"] = ["|".join(sorted(src_of_cluster.get(c, set()))) for c in cid2[len(h):]]
    # 3) splits
    rng = random.Random(SEED)
    freq = Counter(c for cl in df.classes for c in cl)
    df["rarest"] = [min(cl, key=lambda c: freq[c]) if cl else "" for cl in df.classes]
    df["is_desi"] = [bool(DESI & set(cl)) for cl in df.classes]
    df["split"] = ""
    desi_clean = df[df.is_desi & (df.dup_of == "")]
    desi_rarest = {i: min((c for c in df.at[i, "classes"] if c in DESI), key=lambda c: freq[c]) for i in desi_clean.index}
    by = defaultdict(list)
    for i, c in desi_rarest.items():
        by[c].append(i)
    for c, ids in by.items():
        ids.sort(key=lambda i: df.at[i, "file"])
        rng.shuffle(ids)
        n = max(1, round(len(ids) * DESI_TEST_FRAC))
        df.loc[ids[:n], "split"] = "desi_test"
    rest = df[df.split == ""]
    for c, g in rest.groupby("rarest"):
        ids = sorted(g.index, key=lambda i: df.at[i, "file"])
        rng.shuffle(ids)
        df.loc[ids[:round(len(ids) * VAL_FRAC)], "split"] = "val"
    df.loc[df.split == "", "split"] = "train"
    # 4) write YOLO-seg
    if OUT.exists():
        shutil.rmtree(OUT)
    for r in df.itertuples():
        stem = Path(r.file).stem
        (OUT / "images" / r.split).mkdir(parents=True, exist_ok=True)
        (OUT / "labels" / r.split).mkdir(parents=True, exist_ok=True)
        shutil.copy(r.path, OUT / "images" / r.split / r.file)
        (OUT / "labels" / r.split / f"{stem}.txt").write_text("\n".join(yolo_lines(r.anns, r.width, r.height)) + "\n")
    (OUT / "data.yaml").write_text(
        "# Roboflow 'Pakistan Foods' (our workspace), YOLO-seg; 0 = food (all foods), 1 = reference (coin)\n"
        "path: .\ntrain: images/train\nval: images/val\ntest: images/desi_test\nnames:\n  0: food\n  1: reference\n")
    df.drop(columns=["anns", "path"]).assign(classes=df.classes.map("|".join)).to_csv(OUT / "manifest.csv", index=False)
    stats = dict(
        images=n_images, removed_duplicates_within_roboflow=len(dropped_within),
        kept=len(df), duplicates_of_other_datasets=int((df.dup_of != "").sum()),
        duplicates_by_source=dict(Counter(s for d in df.dup_of if d for s in d.split("|"))),
        split_images=df.split.value_counts().to_dict(),
        annotations_by_split={s: dict(Counter(c for cl in g.anns for c in (a["cls"] for a in cl)))
                              for s, g in df.groupby("split")},
        desi_images_total=int(df.is_desi.sum()), desi_images_duplicate_of_other=int((df.is_desi & (df.dup_of != "")).sum()),
        detector_classes={"0": "food (all food classes)", "1": "reference (Coin)"})
    (EVIDENCE / "phase3_roboflow_prep.json").write_text(json.dumps(stats, indent=1))
    print(json.dumps(stats, indent=1))


if __name__ == "__main__":
    main()
