"""Shared paths and helpers for the food (nutrition) data pipeline.

Every script in this folder imports from here so the folder layout, the manifest files and
the dish list are defined once.
"""
from __future__ import annotations

import csv
import datetime as _dt
import hashlib
import os
import shutil
from pathlib import Path

import sys

# Windows consoles default to cp1252; dish names include Urdu script.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

FOOD = Path(__file__).resolve().parents[1]          # ml-pipeline/food
DATA = FOOD / "data"
RAW = DATA / "raw"
PROCESSED = DATA / "processed"
NUTRITION = FOOD / "nutrition_sources"
TEAM = FOOD / "team_inputs"
MANIFEST = FOOD / "manifest"
LICENCES = FOOD / "licences"
REPORTS = FOOD / "reports"
EVIDENCE = REPORTS / "evidence"

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}

# Our own photos are test-only and never mixed into training / crawling dedup sources.
TEST_ONLY_DIRS = {"own_photos", "own_weighed"}


def now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def today() -> str:
    return _dt.date.today().isoformat()


def human(n: float | int | None) -> str:
    if n is None:
        return "?"
    n = float(n)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            return f"{n:.1f} {unit}" if unit != "B" else f"{int(n)} B"
        n /= 1024
    return f"{n:.1f} TB"


def dir_size(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += (Path(root) / f).stat().st_size
            except OSError:
                pass
    return total


def free_bytes(path: Path = FOOD) -> int:
    return shutil.disk_usage(path).free


def sha1_file(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha1()
    with open(path, "rb") as fh:
        while True:
            b = fh.read(chunk)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def iter_images(root: Path):
    if not root.exists():
        return
    for p in root.rglob("*"):
        # Khana's files have no extension (hash names, JPEG inside): accept extensionless
        # files too; verify_data.py flags any that PIL cannot decode as corrupt.
        if p.is_file() and (p.suffix.lower() in IMAGE_EXT or (p.suffix == "" and not p.name.startswith("."))):
            yield p


def read_csv(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow(r)


def load_dishes() -> list[dict]:
    """Dish list rows (team_inputs/dish_list.csv), EXAMPLE rows dropped."""
    return [r for r in read_csv(TEAM / "dish_list.csv") if not r["dish"].startswith("EXAMPLE")]


# ── sources.csv (one row per source; download_all.py owns it) ───────────────
SOURCE_FIELDS = [
    "id", "name", "section", "method", "url", "target", "status",
    "size_bytes", "size", "files", "licence", "note", "updated_at",
]


def update_source(row: dict) -> None:
    path = MANIFEST / "sources.csv"
    rows = {r["id"]: r for r in read_csv(path)}
    old = rows.get(row["id"], {})
    merged = {**old, **{k: v for k, v in row.items() if v is not None}}
    if merged.get("size_bytes") not in (None, ""):
        merged["size"] = human(int(merged["size_bytes"]))
    merged["updated_at"] = now_iso()
    rows[row["id"]] = merged
    write_csv(path, list(rows.values()), SOURCE_FIELDS)
