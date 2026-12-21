"""Render the Phase 0 report's tables from the manifest / evidence CSVs (no hand-typed numbers).

    python scripts/report_tables.py > reports/evidence/phase0_tables.md
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (DATA, EVIDENCE, FOOD, MANIFEST, NUTRITION, dir_size, free_bytes,  # noqa: E402
                    human, read_csv)


def table(rows: list[dict], cols: list[str], heads: list[str] | None = None) -> str:
    heads = heads or cols
    out = ["| " + " | ".join(heads) + " |", "|" + "---|" * len(cols)]
    for r in rows:
        out.append("| " + " | ".join(str(r.get(c, "")).replace("|", "/") for c in cols) + " |")
    return "\n".join(out)


def main() -> None:
    print("## Sources (manifest/sources.csv)\n")
    print(table(read_csv(MANIFEST / "sources.csv"),
                ["section", "id", "status", "size", "files", "note"]))
    print("\n## Inventory (manifest/inventory.csv)\n")
    print(table(read_csv(MANIFEST / "inventory.csv"),
                ["source", "classes", "images", "corrupt", "dup_within", "dup_cross", "labels", "size"]))
    cov = read_csv(MANIFEST / "coverage.csv")
    if cov:
        print("\n## Coverage (manifest/coverage.csv)\n")
        print(table(cov, ["dish", "group", "khana", "food101", "kaggle_indian_food", "kaggle_izbaiman",
                          "web_images", "total", "candidate_images", "needs_crawl"],
                    ["dish", "group", "khana", "food101", "kaggle IN", "izbaiman", "web", "total",
                     "candidates", "crawl"]))
    web = read_csv(EVIDENCE / "web_clean_summary.csv")
    if web:
        print("\n## Web images (reports/evidence/web_clean_summary.csv)\n")
        print(table(web, ["dish", "crawled", "kept", "rejected", "clip_junk", "clip_other_dish",
                          "clip_low_confidence", "duplicate", "small", "corrupt"]))
    off = EVIDENCE / "open_food_facts_pakistan.json"
    if off.exists():
        print("\n## Open Food Facts\n\n```json\n" + off.read_text() + "\n```")
    print("\n## Disk\n")
    rows = [dict(folder=p.relative_to(FOOD).as_posix(), size=human(dir_size(p)))
            for p in sorted((DATA / "raw").iterdir()) if p.is_dir()]
    rows += [dict(folder="data/crawl_incoming", size=human(dir_size(DATA / "crawl_incoming"))),
             dict(folder="data/processed", size=human(dir_size(DATA / "processed"))),
             dict(folder="nutrition_sources", size=human(dir_size(NUTRITION))),
             dict(folder="TOTAL ml-pipeline/food", size=human(dir_size(FOOD))),
             dict(folder="free on drive", size=human(free_bytes()))]
    print(table(rows, ["folder", "size"]))


if __name__ == "__main__":
    main()
