"""C5: crawl web images for dishes the public datasets don't cover.

    python scripts/crawl_web_images.py                 # dishes marked in coverage.csv + ALWAYS_CRAWL
    python scripts/crawl_web_images.py --dishes nihari haleem --per-dish 150

Search: DuckDuckGo Images (photo filter) via the `ddgs` package, several terms per dish
(dish_config.crawl_terms). Bing was tried first (2026-11-22): icrawler's Bing parser found 0
results, and Bing's async endpoint called directly returned images unrelated to the query
(e.g. "halwa puri" -> religious posters, news photos), so its output was discarded
(reports/evidence/bing_attempt/).

Images go to data/crawl_incoming/<dish>/ (NOT yet usable). clean_with_clip.py then moves
each one to data/raw/web_images/<dish>/ (kept) or data/raw/web_images_rejected/<dish>/.
Every saved file's source URL and search term are logged in
data/crawl_incoming/<dish>/_urls.csv (research / education use only, never in the test set).
Idempotent: URLs already in _urls.csv are not fetched again; a dish that already has
>= --per-dish images (incoming + kept) is skipped.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import DATA, MANIFEST, RAW, iter_images, load_dishes, read_csv  # noqa: E402
from dish_config import ALWAYS_CRAWL, crawl_terms  # noqa: E402

INCOMING = DATA / "crawl_incoming"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
MIN_SIDE = 200
EXT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


def dishes_to_crawl() -> list[str]:
    marked = [r["dish"] for r in read_csv(MANIFEST / "coverage.csv")
              if r.get("needs_crawl") == "yes"]
    out = list(dict.fromkeys(ALWAYS_CRAWL + marked))
    known = {r["dish"] for r in load_dishes()}
    return [d for d in out if d in known]


def search_urls(term: str, want: int) -> list[str]:
    """Image URLs for one search term from DuckDuckGo Images (photos only), via `ddgs`."""
    from ddgs import DDGS
    for attempt in range(3):
        try:
            res = DDGS().images(term, max_results=want, type_image="photo")
            return [r["image"] for r in res if r.get("image")][:want]
        except Exception as e:  # noqa: BLE001 — rate limits etc.
            print(f"    search error ({type(e).__name__}); retry", flush=True)
            time.sleep(10 * (attempt + 1))
    return []


def fetch_image(url: str) -> tuple[bytes, str] | None:
    from PIL import Image
    try:
        r = requests.get(url, headers=UA, timeout=15)
        if not r.ok or len(r.content) < 5000:
            return None
        with Image.open(io.BytesIO(r.content)) as im:
            if min(im.size) < MIN_SIDE or im.format not in EXT:
                return None
            return r.content, EXT[im.format]
    except Exception:  # noqa: BLE001 — any network / decode failure = skip
        return None


def crawl(dish: str, row: dict, per_dish: int) -> int:
    out = INCOMING / dish
    out.mkdir(parents=True, exist_ok=True)
    log = out / "_urls.csv"
    seen = {r["url"] for r in read_csv(log)}
    have = sum(1 for _ in iter_images(out)) + sum(1 for _ in iter_images(RAW / "web_images" / dish))
    if have >= per_dish:
        print(f"[skip] {dish}: {have} images already")
        return 0
    terms = crawl_terms(dish, row)
    each = (per_dish - have) // len(terms) + 15          # over-ask: some links are dead
    saved = 0
    with open(log, "a", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        if fh.tell() == 0:
            w.writerow(["filename", "url", "term"])
        for term in terms:
            urls = [u for u in search_urls(term, each) if u not in seen]
            time.sleep(2)
            print(f"  {dish}: '{term}' -> {len(urls)} new urls", flush=True)
            with ThreadPoolExecutor(8) as ex:
                for url, res in zip(urls, ex.map(fetch_image, urls)):
                    seen.add(url)
                    if not res:
                        continue
                    data, ext = res
                    name = hashlib.sha1(url.encode()).hexdigest()[:16] + ext
                    (out / name).write_bytes(data)
                    w.writerow([name, url, term])
                    saved += 1
    n = sum(1 for _ in iter_images(out))
    print(f"[{dish}] saved {saved}, {n} images in incoming", flush=True)
    return saved


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dishes", nargs="*")
    ap.add_argument("--per-dish", type=int, default=150)
    args = ap.parse_args()
    rows = {r["dish"]: r for r in load_dishes()}
    for dish in (args.dishes or dishes_to_crawl()):
        crawl(dish, rows.get(dish, {}), args.per_dish)


if __name__ == "__main__":
    main()
