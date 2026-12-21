"""Download every automatable data source for the nutrition module (Phase 0).

    python scripts/download_all.py                  # everything that is allowed
    python scripts/download_all.py --only usda_fdc pakistan_fct_2001
    python scripts/download_all.py --list           # sizes + status, download nothing
    python scripts/download_all.py --allow-large khana   # a source > 5 GB

Rules:
  * Idempotent: a finished source (a .done marker in its folder) is skipped.
  * Resumable: HTTP downloads go to <file>.part and continue with a Range request.
  * Every source's status goes to manifest/sources.csv.
  * Size gate: a source estimated above 5 GB is NOT downloaded unless named in
    --allow-large. The size is recorded so it can be reviewed first.
  * Disk gate: a source is skipped if it would leave less than RESERVE_GB (3 GB, or
    --reserve-gb) free.
  * Kaggle / Google Drive need credentials or may be blocked: their status says
    exactly what a person must do (manual_action_needed).
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
import tarfile
import time
import zipfile
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (EVIDENCE, FOOD, NUTRITION, RAW, dir_size, free_bytes, human,  # noqa: E402
                    update_source)

LARGE_BYTES = 5 * 1024**3
RESERVE_GB = 3
UA = {"User-Agent": "Mozilla/5.0 (research data download; MotionForge FYP)"}

# Food-101 classes we keep (a superset of what class_mapping.csv uses). Food-101 is a
# 5 GB tarball; we stream the Hugging Face parquet shards one at a time and keep only
# these classes, so ~0.5 GB lands on disk instead of 5 GB.
FOOD101_KEEP = [
    "samosa", "omelette", "hamburger", "pizza", "french_fries", "club_sandwich",
    "grilled_cheese_sandwich", "greek_salad", "caesar_salad", "chicken_curry",
    "chicken_wings", "fried_rice", "deviled_eggs",
]

# Khana dishes that map to our dish list (folder names as in labels.txt).
KHANA_KEEP = [
    "aloo gobi", "aloo paratha", "biryani", "chapati", "chana masala", "chole bhature",
    "garlic naan", "gulab jamun", "kheer", "phirni", "palak paneer", "samosa",
    "seekh kebab", "onion pakoda", "papdi chaat", "puri bhaji", "margherita pizza",
    "pepperoni pizza", "chicken pizza", "grilled sandwich", "chaas", "gajar ka halwa",
    "jalebi", "dal khichdi", "rajma chawal", "anda curry", "chicken wings",
    "hara bhara kabab", "thali",
]

USDA = "https://fdc.nal.usda.gov/fdc-datasets/"
SOURCES = [
    # ── A. nutrition ──
    dict(id="pakistan_fct_2001", name="Food Composition Table for Pakistan (2001)", section="A1",
         method="http", target=NUTRITION / "pakistan_fct_2001",
         files=[("https://www.fao.org/fileadmin/templates/food_composition/documents/regional/"
                 "Book_Food_Composition_Table_for_Pakistan_.pdf", "pakistan_fct_2001.pdf")]),
    dict(id="ifct_2017", name="Indian Food Composition Tables 2017 (NIN)", section="A2",
         method="http", target=NUTRITION / "ifct_2017",
         files=[("https://www.nin.res.in/ebooks/IFCT2017.pdf", "IFCT2017.pdf")]),
    dict(id="usda_fdc", name="USDA FoodData Central: Foundation, SR Legacy, FNDDS (CSV)", section="A3",
         method="http", target=NUTRITION / "usda_fdc", extract=True,
         files=[(USDA + "FoodData_Central_foundation_food_csv_2026-10-29.zip", "foundation_2026-10-29.zip"),
                (USDA + "FoodData_Central_sr_legacy_food_csv_2018-04.zip", "sr_legacy_2018-04.zip"),
                (USDA + "FoodData_Central_survey_food_csv_2024-10-31.zip", "fndds_survey_2024-10-31.zip")]),
    dict(id="open_food_facts", name="Open Food Facts: Pakistan coverage check (no import)", section="A6",
         method="off_check", target=NUTRITION / "open_food_facts"),
    # ── B. portions ──
    dict(id="nutrition5k", name="Nutrition5k: metadata + overhead RGB/depth only", section="B5",
         method="gcs", target=RAW / "nutrition5k", bucket="nutrition5k_dataset",
         prefixes=["nutrition5k_dataset/metadata/", "nutrition5k_dataset/dish_ids/",
                   "nutrition5k_dataset/imagery/realsense_overhead/"],
         keep=r"(metadata/|dish_ids/|/rgb\.png$|/depth_raw\.png$)"),
    dict(id="ecustfd", name="ECUSTFD (resized)", section="B6", method="http", extract=True,
         target=RAW / "ecustfd",
         files=[("https://github.com/liang-yc/ecustfd-resized-/archive/refs/heads/master.zip",
                 "ecustfd-resized-master.zip")]),
    # ── C. recognition images ──
    dict(id="khana", name="Khana (South Asian dishes)", section="C1", method="gdrive_folder",
         target=RAW / "khana",
         folder="https://drive.google.com/drive/folders/1PWyJdkizw5ABBd8BIAnr_FZq91YZ2Uo0",
         extra=[("https://khana.omkarprabhu.in/files/labels.txt", "labels.txt"),
                ("https://khana.omkarprabhu.in/files/taxonomy.csv", "taxonomy.csv")],
         size_hint=int(6.4 * 1024**3)),
    dict(id="food101", name=f"Food-101 (subset: {len(FOOD101_KEEP)} classes)", section="C2",
         method="hf_food101", target=RAW / "food101", repo="ethz/food101"),
    dict(id="kaggle_indian_food", name="Indian Food Images Dataset (Kaggle)", section="C3",
         method="kaggle", target=RAW / "kaggle_indian_food",
         slug="iamsouravbanerjee/indian-food-images-dataset"),
    dict(id="kaggle_izbaiman", name="izbaiman food-images (Kaggle, CC0)", section="C4",
         method="kaggle", target=RAW / "kaggle_izbaiman", slug="izbaiman/food-images"),
    # ── D. segmentation ──
    dict(id="foodseg103", name="FoodSeg103 (HF mirror of the official zip)", section="D1",
         method="hf_parquet", target=RAW / "foodseg103", repo="EduardoPacheco/FoodSeg103",
         official="https://research.larc.smu.edu.sg/downloads/datarepo/FoodSeg103.zip"),
    dict(id="uecfoodpix_complete", name="UECFoodPix Complete", section="D2", method="http",
         target=RAW / "uecfoodpix_complete", extract=True,
         files=[("https://mm.cs.uec.ac.jp/uecfoodpix/UECFOODPIXCOMPLETE.tar", "UECFOODPIXCOMPLETE.tar")]),
    dict(id="uec_food_256", name="UEC FOOD 256", section="D3", method="manual",
         target=RAW / "uec_food_256",
         note="http://foodcam.mobi/dataset256.html: the zip link (dataset256.zip) returns 404 "
              "and the page gives no direct download; it needs the form or a mirror."),
]


# ── helpers ────────────────────────────────────────────────────────────────
def done_marker(t: Path) -> Path:
    return t / ".done"


def http_size(url: str) -> int | None:
    try:
        r = requests.head(url, headers=UA, allow_redirects=True, timeout=30)
        if r.ok and r.headers.get("Content-Length"):
            return int(r.headers["Content-Length"])
    except requests.RequestException:
        pass
    return None


def http_get(url: str, dest: Path) -> int:
    """Resumable download to dest (via dest.part). Returns bytes on disk."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        return dest.stat().st_size
    part = dest.with_suffix(dest.suffix + ".part")
    have = part.stat().st_size if part.exists() else 0
    headers = dict(UA)
    if have:
        headers["Range"] = f"bytes={have}-"
    with requests.get(url, headers=headers, stream=True, timeout=60) as r:
        if r.status_code == 416:          # already complete
            part.rename(dest)
            return dest.stat().st_size
        r.raise_for_status()
        mode = "ab" if have and r.status_code == 206 else "wb"
        total = int(r.headers.get("Content-Length", 0)) + (have if mode == "ab" else 0)
        got = have if mode == "ab" else 0
        last = time.time()
        with open(part, mode) as fh:
            for chunk in r.iter_content(1 << 20):
                fh.write(chunk)
                got += len(chunk)
                if time.time() - last > 15:
                    print(f"    {dest.name}: {human(got)} / {human(total)}", flush=True)
                    last = time.time()
    if total and part.stat().st_size != total:
        raise IOError(f"incomplete: {part.stat().st_size} of {total} bytes")
    part.rename(dest)
    return dest.stat().st_size


def extract(archive: Path, into: Path) -> None:
    marker = into / f".extracted_{archive.name}"
    if marker.exists():
        return
    print(f"    extracting {archive.name}", flush=True)
    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as z:
            z.extractall(into)
    else:
        with tarfile.open(archive) as t:
            t.extractall(into, filter="data")
    marker.write_text("ok")


def count_files(path: Path) -> int:
    return sum(len(f) for _r, _d, f in os.walk(path))


def gate(src: dict, size: int | None, allow_large: set[str]) -> str | None:
    """Return a status string if the source must NOT be downloaded now."""
    if size is None:
        return None
    if size > LARGE_BYTES and src["id"] not in allow_large:
        return "size_check_needed"
    if size > free_bytes() - RESERVE_GB * 1024**3:
        return "insufficient_disk"
    return None


# ── methods ────────────────────────────────────────────────────────────────
def m_http(src, allow_large, list_only):
    files = src["files"]
    sizes = [http_size(u) for u, _ in files]
    size = sum(s for s in sizes if s) or None
    if list_only:
        return dict(status="listed", size_bytes=size)
    blocked = gate(src, size, allow_large)
    if blocked:
        return dict(status=blocked, size_bytes=size,
                    note=f"estimated {human(size)}; free {human(free_bytes())}")
    for (url, name) in files:
        print(f"  GET {url}", flush=True)
        p = src["target"] / name
        if (src["target"] / f".extracted_{name}").exists():
            continue                       # extracted earlier (archive may have been removed)
        http_get(url, p)
        if src.get("extract") and p.suffix in (".zip", ".tar", ".gz"):
            extract(p, src["target"])
            if src["id"] in ("uecfoodpix_complete", "ecustfd"):
                p.unlink()                 # keep only the extracted copy (disk)
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]))


def m_gcs(src, allow_large, list_only):
    keep = re.compile(src["keep"])
    objs = []
    for prefix in src["prefixes"]:
        token = None
        while True:
            params = {"prefix": prefix, "fields": "items(name,size),nextPageToken", "maxResults": 1000}
            if token:
                params["pageToken"] = token
            r = requests.get(f"https://storage.googleapis.com/storage/v1/b/{src['bucket']}/o",
                             params=params, timeout=60)
            r.raise_for_status()
            j = r.json()
            objs += [o for o in j.get("items", []) if keep.search(o["name"])]
            token = j.get("nextPageToken")
            if not token:
                break
    size = sum(int(o["size"]) for o in objs)
    (EVIDENCE / "nutrition5k_listing.json").write_text(json.dumps(
        {"objects": len(objs), "bytes": size, "human": human(size),
         "filter": src["keep"], "prefixes": src["prefixes"]}, indent=2))
    if list_only:
        return dict(status="listed", size_bytes=size, files=len(objs))
    blocked = gate(src, size, allow_large)
    if blocked:
        return dict(status=blocked, size_bytes=size, files=len(objs),
                    note=f"{len(objs)} objects, {human(size)}")
    from concurrent.futures import ThreadPoolExecutor
    base = "nutrition5k_dataset/"
    failed: list[str] = []

    def fetch(o):
        dest = src["target"] / o["name"][len(base):]
        if dest.exists() and dest.stat().st_size == int(o["size"]):
            return
        url = f"https://storage.googleapis.com/{src['bucket']}/{o['name']}"
        for attempt in range(3):
            try:
                http_get(url, dest)
                return
            except (requests.RequestException, IOError):
                time.sleep(2 * (attempt + 1))
        failed.append(o["name"])

    with ThreadPoolExecutor(8) as ex:
        for i, _ in enumerate(ex.map(fetch, objs)):
            if i % 1000 == 0:
                print(f"    nutrition5k {i}/{len(objs)}", flush=True)
    if failed:
        return dict(status="partial", size_bytes=dir_size(src["target"]),
                    files=count_files(src["target"]),
                    note=f"{len(failed)} objects failed; re-run to resume")
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]), note=f"subset: {src['keep']}")


def hf_files(repo: str, path: str = "data") -> list[dict]:
    r = requests.get(f"https://huggingface.co/api/datasets/{repo}/tree/main/{path}", timeout=60)
    r.raise_for_status()
    return [f for f in r.json() if f["path"].endswith(".parquet")]


def m_hf_food101(src, allow_large, list_only):
    import pyarrow.parquet as pq
    shards = hf_files(src["repo"])
    size = sum(f["size"] for f in shards)
    if list_only:
        return dict(status="listed", size_bytes=size,
                    note=f"full parquet {human(size)}; kept subset is far smaller")
    info = requests.get("https://datasets-server.huggingface.co/info",
                        params={"dataset": src["repo"]}, timeout=60).json()
    names = info["dataset_info"]["default"]["features"]["label"]["names"]
    keep_idx = {names.index(c): c for c in FOOD101_KEEP if c in names}
    missing = [c for c in FOOD101_KEEP if c not in names]
    biggest = max(f["size"] for f in shards)
    if biggest > free_bytes() - RESERVE_GB * 1024**3:
        return dict(status="insufficient_disk", size_bytes=size)
    tmp = src["target"] / "_shard.parquet"
    for f in shards:
        split = "train" if "/train-" in f["path"] else "validation"
        mark = src["target"] / f".shard_{Path(f['path']).name}"
        if mark.exists():
            continue
        print(f"  shard {f['path']} ({human(f['size'])})", flush=True)
        if tmp.exists():
            tmp.unlink()
        http_get(f"https://huggingface.co/datasets/{src['repo']}/resolve/main/{f['path']}", tmp)
        table = pq.read_table(tmp)
        labels = table.column("label").to_pylist()
        images = table.column("image").to_pylist()
        for n, (lab, img) in enumerate(zip(labels, images)):
            if lab in keep_idx:
                out = src["target"] / split / keep_idx[lab] / f"{Path(f['path']).stem}_{n}.jpg"
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(img["bytes"])
        del table, labels, images
        tmp.unlink()
        mark.write_text("ok")
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]),
                note=f"subset {len(keep_idx)} classes of 101 from HF parquet"
                     + (f"; not found: {missing}" if missing else ""))


def m_hf_parquet(src, allow_large, list_only):
    """FoodSeg103: parquet shards → images/<split>/*.jpg + masks/<split>/*.png."""
    import pyarrow.parquet as pq
    shards = hf_files(src["repo"])
    size = sum(f["size"] for f in shards)
    if list_only:
        return dict(status="listed", size_bytes=size)
    blocked = gate(src, size * 2, allow_large)
    if blocked:
        return dict(status=blocked, size_bytes=size)
    tmp = src["target"] / "_shard.parquet"
    for f in shards:
        split = Path(f["path"]).name.split("-")[0]
        mark = src["target"] / f".shard_{Path(f['path']).name}"
        if mark.exists():
            continue
        print(f"  shard {f['path']} ({human(f['size'])})", flush=True)
        if tmp.exists():
            tmp.unlink()
        http_get(f"https://huggingface.co/datasets/{src['repo']}/resolve/main/{f['path']}", tmp)
        table = pq.read_table(tmp)
        cols = table.column_names
        img_col = "image"
        mask_col = "label" if "label" in cols else [c for c in cols if c != img_col][0]
        ids = table.column("id").to_pylist() if "id" in cols else None
        for n, (img, mask) in enumerate(zip(table.column(img_col).to_pylist(),
                                            table.column(mask_col).to_pylist())):
            stem = str(ids[n]) if ids else f"{Path(f['path']).stem}_{n}"
            for kind, obj, ext in (("images", img, ".jpg"), ("masks", mask, ".png")):
                out = src["target"] / kind / split / f"{stem}{ext}"
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(obj["bytes"])
        del table
        tmp.unlink()
        mark.write_text("ok")
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]),
                note=f"official server {src['official']} unreachable from this network "
                     "(TCP timeout); used the Hugging Face mirror")


def kaggle_ready() -> bool:
    home = Path.home() / ".kaggle"
    return ((home / "kaggle.json").exists() or (home / "access_token").exists()
            or bool(os.environ.get("KAGGLE_USERNAME") and os.environ.get("KAGGLE_KEY"))
            or bool(os.environ.get("KAGGLE_API_TOKEN")))


def m_kaggle(src, allow_large, list_only):
    if not kaggle_ready():
        return dict(status="manual_action_needed",
                    note="No Kaggle API token. Put kaggle.json in %USERPROFILE%\\.kaggle\\ "
                         "and re-run.")
    from kaggle.api.kaggle_api_extended import KaggleApi
    api = KaggleApi()
    api.authenticate()
    if list_only:
        return dict(status="listed")
    api.dataset_download_files(src["slug"], path=str(src["target"]), unzip=True, quiet=False)
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]))


def m_gdrive_folder(src, allow_large, list_only):
    for url, name in src.get("extra", []):
        http_get(url, src["target"] / name)
    try:
        import gdown
        listing = gdown.download_folder(url=src["folder"], skip_download=True, quiet=True)
    except Exception as e:  # noqa: BLE001 — gdown raises many kinds
        return dict(status="manual_action_needed", size_bytes=src.get("size_hint"),
                    note=f"gdown could not list the Drive folder ({type(e).__name__}: {e}). "
                         "Download it by hand into data/raw/khana/.")
    names = [Path(f.path).as_posix() for f in (listing or [])]
    (EVIDENCE / "khana_drive_listing.json").write_text(json.dumps(names, indent=2))
    if list_only:
        return dict(status="listed", size_bytes=src.get("size_hint"), files=len(names))
    # The folder is ONE dataset.tar.gz (6.4 GB). Saving it and extracting it would need
    # ~9 GB; instead stream it from Drive and extract only the dishes on our list.
    blocked = gate(src, src.get("size_hint"), allow_large)
    if blocked == "size_check_needed":
        return dict(status=blocked, size_bytes=src.get("size_hint"),
                    note="single dataset.tar.gz of 6.4 GB; re-run with --allow-large khana "
                         "(streams it, keeps only KHANA_KEEP dishes, archive never saved)")
    tar_entry = next(f for f in listing if f.path.endswith(".tar.gz"))
    keep = {k.replace(" ", "_").lower() for k in KHANA_KEEP}
    url = f"https://drive.usercontent.google.com/download?id={tar_entry.id}&export=download&confirm=t"
    kept = seen = 0
    with requests.get(url, headers=UA, stream=True, timeout=120) as r:
        r.raise_for_status()
        r.raw.decode_content = False
        with tarfile.open(fileobj=r.raw, mode="r|gz") as tar:
            for m in tar:
                seen += 1
                parts = [p.replace(" ", "_").lower() for p in Path(m.name).parts]
                if not m.isfile() or not any(p in keep for p in parts):
                    continue
                out = src["target"] / m.name
                if out.exists() and out.stat().st_size == m.size:
                    kept += 1
                    continue
                out.parent.mkdir(parents=True, exist_ok=True)
                fh = tar.extractfile(m)
                if fh:
                    out.write_bytes(fh.read())
                    kept += 1
                if kept % 5000 == 0:
                    print(f"    khana kept {kept} / seen {seen}", flush=True)
    return dict(status="downloaded", size_bytes=dir_size(src["target"]),
                files=count_files(src["target"]),
                note=f"streamed dataset.tar.gz; kept {kept} of {seen} archive entries "
                     f"({len(KHANA_KEEP)} dishes on our list)")


def off_get(params: dict) -> dict:
    """Open Food Facts search with retries (the API returns 503 under load)."""
    last = None
    for attempt in range(6):
        for url in ("https://world.openfoodfacts.org/api/v2/search",
                    "https://world.openfoodfacts.org/cgi/search.pl"):
            p = dict(params)
            if url.endswith("search.pl"):         # legacy endpoint, same filters
                p = {"action": "process", "json": 1, "tagtype_0": "countries",
                     "tag_contains_0": "contains", "tag_0": "pakistan",
                     "page_size": params.get("page_size", 1), "fields": params.get("fields", "code")}
                if "states_tags" in params:
                    p.update(tagtype_1="states", tag_contains_1="contains",
                             tag_1="en:nutrition-facts-completed")
            try:
                r = requests.get(url, params=p, headers=UA, timeout=90)
                if r.ok:
                    return r.json()
                last = f"HTTP {r.status_code} from {url}"
            except requests.RequestException as e:
                last = f"{type(e).__name__} from {url}"
        time.sleep(10 * (attempt + 1))
    raise IOError(f"Open Food Facts unavailable after retries: {last}")


def m_off_check(src, allow_large, list_only):
    """Count Open Food Facts products sold in Pakistan. Nothing is imported."""
    out = {}
    for label, params in {
        "countries_tags=pakistan": {"countries_tags_en": "pakistan"},
        "with nutriments (energy-kcal_100g present)": {"countries_tags_en": "pakistan",
                                                      "states_tags": "en:nutrition-facts-completed"},
    }.items():
        out[label] = off_get({**params, "page_size": 1, "fields": "code"}).get("count")
    sample = off_get({"countries_tags_en": "pakistan", "page_size": 100,
                      "fields": "code,product_name,brands,categories_tags,nutriments"}
                     ).get("products", [])
    cats: dict[str, int] = {}
    for p in sample:
        for c in (p.get("categories_tags") or [])[:2]:
            cats[c] = cats.get(c, 0) + 1
    out["sample_100_top_categories"] = sorted(cats.items(), key=lambda x: -x[1])[:15]
    out["sample_100_with_kcal"] = sum(1 for p in sample
                                      if (p.get("nutriments") or {}).get("energy-kcal_100g") is not None)
    out["checked_at"] = time.strftime("%Y-%m-%d")
    src["target"].mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "open_food_facts_pakistan.json").write_text(json.dumps(out, indent=2))
    return dict(status="checked", note=f"Pakistan products: {out['countries_tags=pakistan']}; "
                                       f"nutrition complete: {out['with nutriments (energy-kcal_100g present)']}")


def m_manual(src, allow_large, list_only):
    return dict(status="manual_action_needed", note=src.get("note", ""))


METHODS = dict(http=m_http, gcs=m_gcs, hf_food101=m_hf_food101, hf_parquet=m_hf_parquet,
               kaggle=m_kaggle, gdrive_folder=m_gdrive_folder, off_check=m_off_check,
               manual=m_manual)


def main() -> None:
    global RESERVE_GB
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", help="source ids")
    ap.add_argument("--skip", nargs="*", default=[])
    ap.add_argument("--allow-large", nargs="*", default=[])
    ap.add_argument("--list", action="store_true", help="sizes / status only")
    ap.add_argument("--reserve-gb", type=float, default=RESERVE_GB,
                    help=f"keep at least this much disk free (default {RESERVE_GB})")
    args = ap.parse_args()
    RESERVE_GB = args.reserve_gb
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    print(f"free disk: {human(free_bytes())}")
    for src in SOURCES:
        if args.only and src["id"] not in args.only:
            continue
        if src["id"] in args.skip:
            continue
        t = src["target"]
        t.mkdir(parents=True, exist_ok=True)
        base = dict(id=src["id"], name=src["name"], section=src["section"], method=src["method"],
                    url=(src.get("files") or [[src.get("folder") or src.get("repo") or src.get("slug")
                                                or src.get("bucket") or ""]])[0][0],
                    target=t.relative_to(FOOD).as_posix())
        if done_marker(t).exists() and not args.list:
            print(f"[skip] {src['id']}: already done")
            update_source({**base, "status": "downloaded", "size_bytes": dir_size(t),
                           "files": count_files(t) - 1})
            continue
        print(f"[{src['id']}] {src['name']}", flush=True)
        try:
            res = METHODS[src["method"]](src, set(args.allow_large), args.list)
        except Exception as e:  # noqa: BLE001 — record any failure, keep going
            res = dict(status="failed", note=f"{type(e).__name__}: {e}"[:400])
        if res.get("status") in ("downloaded", "checked") and not args.list:
            done_marker(t).write_text(res["status"])
        res.setdefault("note", "")            # never keep a stale note from an earlier run
        update_source({**base, **{k: (str(v) if v is not None else None) for k, v in res.items()}})
        print(f"  -> {res.get('status')} {human(res.get('size_bytes')) if res.get('size_bytes') else ''} "
              f"{res.get('note', '')}", flush=True)
    print(f"free disk now: {human(free_bytes())}")


if __name__ == "__main__":
    main()
