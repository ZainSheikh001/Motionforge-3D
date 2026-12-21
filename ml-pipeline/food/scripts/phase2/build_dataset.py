"""Phase 2: build the recognition dataset + the Google Drive upload folder.

    python scripts/phase2/build_dataset.py

1. Collect every usable image of the 40 classes:
   * C1–C4 public classes mapped by name / alias / manual (manifest/class_mapping.csv),
     plus the approved recognition merges palak paneer -> saag and chana masala -> chana_chaat;
   * ALL web images (C5), checked or not (the team check decides later which are used).
2. Remove duplicates across ALL sources and splits:
   * exact: same SHA-1 of the file bytes;
   * near: perceptual hash (pHash, 64 bit) Hamming distance <= NEAR_DIST (4). Found with an
     8-byte bucket index: two hashes within 4 bits share at least 4 identical bytes, so
     every such pair meets in some bucket (no pair is missed).
   Each cluster keeps ONE image (public sources first). A cluster whose images carry
   different class labels is dropped entirely (ambiguous label).
3. Per class: all web images + up to PUBLIC_CAP public images (seeded sample), then a
   stratified 85 / 15 train / val split. (The 800-per-class training cap is applied at
   training time, after the unchecked web images are filtered out.)
4. Write phase2_upload/: phase2_dataset.zip (images/<image_id>.jpg, 384 px, JPEG q90,
   stored), split.csv, classes.json, public_hashes.csv, phase2_lib.py + the notebook.
Evidence: reports/evidence/phase2_dedup.json.
"""
from __future__ import annotations

import io
import json
import random
import shutil
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from common import EVIDENCE, FOOD, MANIFEST, PROCESSED, RAW, TEAM  # noqa: E402
sys.path.insert(0, str(HERE))
from phase2_lib import duplicate_clusters  # noqa: E402

UPLOAD = FOOD / "phase2_upload"
OUT = PROCESSED / "phase2"
SOURCES = ["khana", "food101", "kaggle_indian_food", "kaggle_izbaiman", "web_images"]  # keep-priority
APPROVED_MERGES = {"palak paneer": "saag", "chana masala": "chana_chaat"}
NEAR_DIST = 4
PUBLIC_CAP = 941           # 800 train + 141 val at 85 / 15
VAL_FRAC = 0.15
SEED = 20261122
SIZE = 384


def norm(s: str) -> str:
    return " ".join(s.replace("_", " ").replace("-", " ").lower().split())


def collect() -> pd.DataFrame:
    hashes = pd.read_csv(PROCESSED / "image_hashes.csv", dtype=str)
    hashes = hashes[hashes.ok == "1"]
    hashes["source"] = hashes.path.str.split("/").str[0]
    hashes = hashes[hashes.source.isin(SOURCES)].copy()
    hashes["source_class"] = hashes.path.str.split("/").str[-2]
    cm = pd.read_csv(MANIFEST / "class_mapping.csv", dtype=str).fillna("")
    lookup = {}
    for r in cm.itertuples():
        if r.match in ("name", "alias", "manual"):
            lookup[(r.source, r.source_class)] = r.dish
        elif r.match == "candidate" and norm(r.source_class) in APPROVED_MERGES:
            lookup[(r.source, r.source_class)] = APPROVED_MERGES[norm(r.source_class)]
    dishes = set(pd.read_csv(TEAM / "dish_list.csv").dish)
    hashes["cls"] = [lookup.get((s, c), c if s == "web_images" and c in dishes else "")
                     for s, c in zip(hashes.source, hashes.source_class)]
    return hashes[hashes.cls != ""].reset_index(drop=True)


def main() -> None:
    df = collect()
    print(f"candidate images: {len(df)} in {df.cls.nunique()} classes")
    roots, dist_hist = duplicate_clusters(list(df.sha1), list(df.phash), NEAR_DIST)
    df["cluster"] = roots
    df["prio"] = df.source.map({s: i for i, s in enumerate(SOURCES)})
    stats = dict(candidates=len(df), near_dist_threshold=NEAR_DIST,
                 merges_by_phash_distance={str(k): v for k, v in sorted(dist_hist.items())})
    keep_rows, conflict_clusters, removed = [], 0, Counter()
    for cid, g in df.groupby("cluster"):
        if len(g) == 1:
            keep_rows.append(g.index[0])
            continue
        if g.cls.nunique() > 1:                   # same picture, different labels -> drop
            conflict_clusters += 1
            removed["label_conflict"] += len(g)
            continue
        g = g.sort_values(["prio", "path"])
        keep_rows.append(g.index[0])
        for r in g.iloc[1:].itertuples():
            same_sha = r.sha1 == g.iloc[0].sha1
            kind = ("exact" if same_sha else "near") + ("_cross_source" if r.source != g.iloc[0].source else "_same_source")
            removed[kind] += 1
    kept = df.loc[keep_rows].copy()
    stats.update(removed=dict(removed), removed_total=sum(removed.values()),
                 label_conflict_clusters=conflict_clusters, kept_after_dedup=len(kept))

    rng = random.Random(SEED)
    sel = []
    for cls, g in kept.groupby("cls"):
        web = g[g.source == "web_images"]
        pub = g[g.source != "web_images"].sort_values("path")
        idx = list(pub.index)
        rng.shuffle(idx)
        sel.append(pd.concat([web, pub.loc[idx[:PUBLIC_CAP]]]))
    data = pd.concat(sel)
    data["image_id"] = data.sha1.str[:16]
    assert data.image_id.is_unique
    data["split"] = "train"
    for cls, g in data.groupby("cls"):                     # stratified per class + kind
        for part in (g[g.source == "web_images"], g[g.source != "web_images"]):
            ids = sorted(part.index, key=lambda i: data.at[i, "image_id"])
            rng.shuffle(ids)
            n_val = int(round(len(ids) * VAL_FRAC))
            data.loc[ids[:n_val], "split"] = "val"
    stats.update(selected=len(data), per_class={c: int(n) for c, n in data.cls.value_counts().sort_index().items()},
                 web_images_selected=int((data.source == "web_images").sum()))

    UPLOAD.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    from PIL import Image
    zpath = UPLOAD / "phase2_dataset.zip"
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_STORED) as z:
        for i, r in enumerate(data.itertuples()):
            with Image.open(RAW / r.path) as im:
                im = im.convert("RGB")
                im.thumbnail((SIZE, SIZE))
                b = io.BytesIO()
                im.save(b, "JPEG", quality=90)
            z.writestr(f"images/{r.image_id}.jpg", b.getvalue())
            if i % 5000 == 0:
                print(f"  zipped {i}/{len(data)}", flush=True)
    cols = ["image_id", "cls", "split", "source", "source_class", "path", "sha1", "phash"]
    data[cols].rename(columns={"cls": "class", "path": "orig_path"}).to_csv(OUT / "split.csv", index=False)
    shutil.copy(OUT / "split.csv", UPLOAD / "split.csv")

    dl = pd.read_csv(TEAM / "dish_list.csv")
    fi = pd.read_csv(FOOD / "nutrition" / "food_items.csv")
    classes = {r.dish: dict(name=r.dish.replace("_", " "), group=r.group,
                            foods=sorted(fi[fi.model_class == r.dish].id.tolist()))
               for r in dl.itertuples()}
    (UPLOAD / "classes.json").write_text(json.dumps(classes, indent=1, ensure_ascii=False), encoding="utf-8")
    ph = pd.read_csv(PROCESSED / "image_hashes.csv", dtype=str)
    ph = ph[(ph.ok == "1") & ph.path.str.split("/").str[0].isin(SOURCES)]
    ph[["sha1", "phash"]].to_csv(UPLOAD / "public_hashes.csv", index=False)
    shutil.copy(HERE / "phase2_lib.py", UPLOAD / "phase2_lib.py")
    nb = FOOD / "notebooks" / "phase2_recognition.ipynb"
    if nb.exists():
        shutil.copy(nb, UPLOAD / nb.name)
    stats["zip_bytes"] = zpath.stat().st_size
    (EVIDENCE / "phase2_dedup.json").write_text(json.dumps(stats, indent=1))
    print(json.dumps({k: v for k, v in stats.items() if k != "per_class"}, indent=1))


if __name__ == "__main__":
    main()
