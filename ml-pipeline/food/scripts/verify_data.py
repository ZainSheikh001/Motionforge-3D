"""Verify every downloaded image source and write manifest/inventory.csv.

    python scripts/verify_data.py              # all sources under data/raw
    python scripts/verify_data.py --only food101

Per source:
  * number of classes and images
  * corrupt images (PIL cannot open / verify / load them)
  * duplicates by hash: exact (SHA-1 of the bytes) and perceptual (pHash equal),
    within the source and across sources
  * which labels exist (class / box / mask / weight / nutrients)
  * size on disk
Evidence: reports/evidence/corrupt_images.csv, reports/evidence/duplicates.csv.
Duplicates: the FIRST copy (sources in name order) is the original; later copies count as
duplicates, so source_classes.csv's unique_images counts each picture once.
Hash cache: data/processed/image_hashes.csv (path, size, mtime, sha1, phash), reused by
clean_with_clip.py for cross-source de-duplication.
"""
from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (EVIDENCE, MANIFEST, PROCESSED, RAW, dir_size, human,  # noqa: E402
                    iter_images, read_csv, write_csv)

# What each source is labelled with, and where the class name sits in its path.
#   class_from: "parent" = image's folder name, None = no class labels,
#               callable(path relative to the source root) -> class name
SOURCE_INFO = {
    "khana":               dict(labels="class (no masks in the Drive archive)", class_from="parent"),
    "food101":             dict(labels="class", class_from="parent"),
    "kaggle_indian_food":  dict(labels="class", class_from="parent"),
    "kaggle_izbaiman":     dict(labels="class", class_from="parent"),
    "web_images":          dict(labels="class (crawler search term, CLIP-cleaned)", class_from="parent"),
    "web_images_rejected": dict(labels="none (rejected by CLIP)", class_from="parent"),
    "foodseg103":          dict(labels="mask (103 ingredients)", class_from=None,
                                skip=lambda rel: rel.parts[0] == "masks"),
    "uecfoodpix_complete": dict(labels="mask (102 dishes, per-pixel class id)", class_from=None,
                                skip=lambda rel: "mask" in [p.lower() for p in rel.parts]),
    "uec_food_256":        dict(labels="class, box", class_from="parent"),
    "nutrition5k":         dict(labels="weight, nutrients (per dish + ingredient), depth",
                                class_from=None,
                                skip=lambda rel: rel.name != "rgb.png"),
    "ecustfd":             dict(labels="box (food + coin reference), weight, volume",
                                class_from=lambda rel: "".join(c for c in rel.stem.split("(")[0]
                                                               if c.isalpha()).lower()),
    "own_photos":          dict(labels="class (labels.csv)", class_from=None),
    "own_weighed":         dict(labels="weight (portions.csv)", class_from=None),
}

HASH_CACHE = PROCESSED / "image_hashes.csv"
HASH_FIELDS = ["path", "size", "mtime", "sha1", "phash", "ok", "error"]


def load_cache() -> dict[str, dict]:
    return {r["path"]: r for r in read_csv(HASH_CACHE)}


def hash_image(p: Path) -> dict:
    """SHA-1 of the bytes, pHash of the pixels, and whether PIL can decode it."""
    import hashlib

    import imagehash
    from PIL import Image
    data = p.read_bytes()
    row = dict(sha1=hashlib.sha1(data).hexdigest(), phash="", ok="1", error="")
    try:
        with Image.open(p) as im:
            im.verify()                       # header / structure
        with Image.open(p) as im:
            im.load()                         # actually decode the pixels
            row["phash"] = str(imagehash.phash(im.convert("RGB")))
    except Exception as e:  # noqa: BLE001 — any decode failure = corrupt
        row["ok"] = "0"
        row["error"] = f"{type(e).__name__}: {e}"[:200]
    return row


def scan(sources: list[str]):
    """Returns (inventory rows, corrupt rows, duplicate rows, {source: image rows})."""
    cache = load_cache()
    by_source: dict[str, list[dict]] = defaultdict(list)
    for src in sources:
        info = SOURCE_INFO.get(src, dict(labels="?", class_from="parent"))
        root = RAW / src
        n = 0
        for p in iter_images(root):
            rel = p.relative_to(root)
            if info.get("skip") and info["skip"](rel):
                continue
            st = p.stat()
            key = p.relative_to(RAW).as_posix()
            c = cache.get(key)
            if not c or c["size"] != str(st.st_size) or c["mtime"] != str(int(st.st_mtime)):
                c = dict(path=key, size=str(st.st_size), mtime=str(int(st.st_mtime)), **hash_image(p))
                cache[key] = c
            cf = info["class_from"]
            cls = (p.parent.name if cf == "parent" else cf(rel) if callable(cf) else "")
            by_source[src].append({**c, "source": src, "cls": cls})
            n += 1
            if n % 2000 == 0:
                print(f"  {src}: {n} images", flush=True)
                write_csv(HASH_CACHE, list(cache.values()), HASH_FIELDS)
    write_csv(HASH_CACHE, list(cache.values()), HASH_FIELDS)

    # duplicates: exact (sha1) and perceptual (phash equal), excluding corrupt files
    groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for rows in by_source.values():
        for r in rows:
            if r["ok"] == "1":
                groups[("sha1", r["sha1"])].append(r)
                groups[("phash", r["phash"])].append(r)
    dup_rows, within, cross = [], defaultdict(set), defaultdict(set)
    for (kind, h), rs in groups.items():
        if len(rs) < 2:
            continue
        srcs = {r["source"] for r in rs}
        for r in rs[1:]:                      # the first copy is the "original"
            (cross if len(srcs) > 1 else within)[r["source"]].add(r["path"])
        dup_rows.append(dict(kind=kind, hash=h, count=len(rs), sources="|".join(sorted(srcs)),
                             paths="|".join(r["path"] for r in rs[:10])))

    dup_paths = set().union(*within.values(), *cross.values()) if (within or cross) else set()
    for rows in by_source.values():
        for r in rows:
            r["dup"] = r["path"] in dup_paths

    inventory, corrupt = [], []
    for src in sources:
        rows = by_source.get(src, [])
        info = SOURCE_INFO.get(src, dict(labels="?"))
        bad = [r for r in rows if r["ok"] != "1"]
        corrupt += [dict(source=src, path=r["path"], error=r["error"]) for r in bad]
        classes = {r["cls"] for r in rows if r["cls"]}
        inventory.append(dict(
            source=src, classes=len(classes) if classes else "", images=len(rows),
            corrupt=len(bad), dup_within=len(within[src]), dup_cross=len(cross[src]),
            labels=info["labels"], size_bytes=dir_size(RAW / src), size=human(dir_size(RAW / src)),
            status="present" if rows else "empty"))
    return inventory, corrupt, dup_rows, by_source


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*")
    args = ap.parse_args()
    sources = args.only or sorted(p.name for p in RAW.iterdir() if p.is_dir())
    inventory, corrupt, dups, by_source = scan(sources)

    fields = ["source", "classes", "images", "corrupt", "dup_within", "dup_cross",
              "labels", "size_bytes", "size", "status"]
    if args.only:                              # merge into the existing inventory
        old = {r["source"]: r for r in read_csv(MANIFEST / "inventory.csv")}
        old.update({r["source"]: r for r in inventory})
        inventory = [old[k] for k in sorted(old)]
    write_csv(MANIFEST / "inventory.csv", inventory, fields)
    write_csv(EVIDENCE / "corrupt_images.csv", corrupt, ["source", "path", "error"])
    write_csv(EVIDENCE / "duplicates.csv", dups, ["kind", "hash", "count", "sources", "paths"])

    # per-source class counts, used by build_class_mapping.py
    cls_rows = []
    for src, rows in by_source.items():
        counts: dict[str, int] = defaultdict(int)
        unique: dict[str, int] = defaultdict(int)
        for r in rows:
            if r["cls"] and r["ok"] == "1":
                counts[r["cls"]] += 1
                unique[r["cls"]] += 0 if r["dup"] else 1
        cls_rows += [dict(source=src, source_class=c, images=n, unique_images=unique[c])
                     for c, n in sorted(counts.items())]
    if args.only:
        keep = [r for r in read_csv(MANIFEST / "source_classes.csv") if r["source"] not in by_source]
        cls_rows = keep + cls_rows
    write_csv(MANIFEST / "source_classes.csv", cls_rows, ["source", "source_class", "images", "unique_images"])

    print(f"{'source':22} {'classes':>7} {'images':>7} {'corrupt':>7} {'dupW':>5} {'dupX':>5}  size")
    for r in inventory:
        print(f"{r['source']:22} {str(r['classes']):>7} {r['images']:>7} {r['corrupt']:>7} "
              f"{r['dup_within']:>5} {r['dup_cross']:>5}  {r['size']}")


if __name__ == "__main__":
    main()
