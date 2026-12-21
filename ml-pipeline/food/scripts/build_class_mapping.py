"""Map every source's class names to our dish names; write class_mapping.csv + coverage.csv.

    python scripts/build_class_mapping.py      # after verify_data.py

Input : manifest/source_classes.csv (from verify_data.py), team_inputs/dish_list.csv
Output: manifest/class_mapping.csv  source, source_class, images, unique_images, dish, match, note
          (coverage counts unique_images: cross-source duplicates are counted once)
          match = name | alias | manual  -> counted for that dish
                  candidate              -> NOT counted; a human must confirm (note says why)
                  unmapped               -> not on our dish list
        manifest/coverage.csv       dish x source image counts, total, needs_crawl
Only VISUAL sources count for coverage (khana, food101, kaggle_*, web_images); the team's
test photos never count (test only).
"""
from __future__ import annotations

import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MANIFEST, load_dishes, read_csv, write_csv  # noqa: E402
from dish_config import ALWAYS_CRAWL, MIN_IMAGES  # noqa: E402

COUNTED_SOURCES = ["khana", "food101", "kaggle_indian_food", "kaggle_izbaiman", "web_images"]

# Source class (normalised) -> dish. Applies to any source.
MANUAL = {
    "hamburger": "burger", "french fries": "fries", "club sandwich": "sandwich",
    "grilled cheese sandwich": "sandwich", "grilled sandwich": "sandwich",
    "greek salad": "salad", "caesar salad": "salad",
    "chapati": "roti", "chapathi": "roti", "roti": "roti",
    "biryani": "chicken_biryani", "chicken biryani": "chicken_biryani",
    "seekh kebab": "seekh_kabab", "seekh kabab": "seekh_kabab",
    "onion pakoda": "pakora", "pakora": "pakora", "pakoda": "pakora",
    "garlic naan": "naan", "butter naan": "naan", "aloo paratha": "paratha",
    "margherita pizza": "pizza", "pepperoni pizza": "pizza", "chicken pizza": "pizza",
    "paneer pizza": "pizza", "chaas": "lassi", "boiled rice": "plain_rice",
    "steamed rice": "plain_rice", "chicken tikka": "grilled_chicken",
    "tandoori chicken": "grilled_chicken", "tandoori": "grilled_chicken",
    "phirni": "kheer",
    # izbaiman spellings (messy labels; see licences/kaggle_izbaiman.md)
    "white boiled rice": "plain_rice", "beaf burger": "burger", "chicken burger": "burger",
    "chicken tandory": "grilled_chicken", "high protine pizza": "pizza",
    "egg sandwich": "sandwich", "tuna sandwich": "sandwich", "mix salad": "salad",
    "greek salad": "salad", "ceasar salad": "salad",
}
# Not dish classes at all (tool artefacts in the archives).
IGNORE = {".ipynb checkpoints"}
# Plausible but NOT counted until the team agrees (visual look-alike or different dish).
CANDIDATES = {
    "palak paneer": ("saag", "green puree like saag, but with paneer: different nutrients"),
    "sarson ka saag": ("saag", "should be saag; confirm the images"),
    "puri bhaji": ("halwa_puri", "same puri bread, but served with potato bhaji, not halwa"),
    "chole bhature": ("halwa_puri", "fried bread + chickpeas, close to halwa puri's chana"),
    "chana masala": ("chana_chaat", "chickpea curry, not chaat; maybe add a 'chana curry' dish"),
    "papdi chaat": ("chana_chaat", "a chaat, but on crisp papdi, not chickpeas"),
    "dal makhani": ("daal_mash", "urad dal, but with cream/butter (richer than daal mash)"),
    "dal tadka": ("daal_chana", "yellow dal; may be toor/moong, not chana"),
    "chicken curry": ("qorma", "generic chicken curry; could be qorma or karahi"),
    "butter chicken": ("qorma", "orange creamy curry; not a Pakistani qorma"),
    "kadai paneer": ("chicken_karahi", "same cooking style, paneer not chicken"),
    "scrambled egg": ("omelette", "egg dish; not an omelette"),
    "anda curry": ("boiled_egg", "boiled eggs in curry"),
    "deviled eggs": ("boiled_egg", "boiled egg halves with filling"),
    "fried rice": ("pulao", "rice dish, but Chinese-style"),
    "makki di roti sarson da saag": ("saag", "saag served with makki roti in the same photo"),
    "scrambel egg": ("omelette", "scrambled egg; not an omelette"),
    "barbecue chicken": ("grilled_chicken", "Western BBQ glaze, not tandoori/tikka"),
    "chicken kabab": ("seekh_kabab", "kabab type unclear (seekh / boti / shish)"),
    "chicken mandi": ("pulao", "Arab rice + chicken, looks like pulao"),
    "chicken kabsa": ("pulao", "Arab rice + chicken, looks like pulao"),
    "dal khichdi": ("plain_rice", "rice + lentils mix"),
    "rajma chawal": ("plain_rice", "rice with kidney-bean curry"),
}


def norm(s: str) -> str:
    s = re.sub(r"[_\-]+", " ", s.strip().lower())
    return re.sub(r"\s+", " ", s)


def main() -> None:
    dishes = load_dishes()
    name_index: dict[str, tuple[str, str]] = {}
    for r in dishes:
        name_index[norm(r["dish"])] = (r["dish"], "name")
        for alias in filter(None, r["other_names"].split("|")):
            name_index.setdefault(norm(alias), (r["dish"], "alias"))

    mapping = []
    for r in read_csv(MANIFEST / "source_classes.csv"):
        if r["source"] not in COUNTED_SOURCES and r["source"] != "web_images_rejected":
            continue
        n = norm(r["source_class"])
        if n in IGNORE:
            continue
        row = dict(source=r["source"], source_class=r["source_class"], images=r["images"],
                   unique_images=r.get("unique_images", r["images"]),
                   dish="", match="unmapped", note="")
        if r["source"] == "web_images_rejected":
            continue
        if n in MANUAL:
            row.update(dish=MANUAL[n], match="manual")
        elif n in name_index:
            row.update(dish=name_index[n][0], match=name_index[n][1])
        elif n in CANDIDATES:
            row.update(dish=CANDIDATES[n][0], match="candidate", note=CANDIDATES[n][1])
        mapping.append(row)
    mapping.sort(key=lambda x: (x["source"], x["dish"] or "~", x["source_class"]))
    write_csv(MANIFEST / "class_mapping.csv", mapping,
              ["source", "source_class", "images", "unique_images", "dish", "match", "note"])

    counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    cand: dict[str, int] = defaultdict(int)
    for m in mapping:
        if m["match"] in ("name", "alias", "manual"):
            counts[m["dish"]][m["source"]] += int(m["unique_images"])
        elif m["match"] == "candidate":
            cand[m["dish"]] += int(m["unique_images"])
    cov = []
    for d in dishes:
        dish = d["dish"]
        row = dict(dish=dish, group=d["group"])
        for s in COUNTED_SOURCES:
            row[s] = counts[dish].get(s, 0)
        row["total"] = sum(counts[dish].values())
        row["public_total"] = row["total"] - row["web_images"]
        row["candidate_images"] = cand.get(dish, 0)
        reasons = []
        if dish in ALWAYS_CRAWL:
            reasons.append("Pakistani-only list")
        if row["public_total"] < MIN_IMAGES:
            reasons.append(f"< {MIN_IMAGES} public images")
        row["needs_crawl"] = "yes" if reasons else "no"
        row["crawl_reason"] = "; ".join(reasons)
        cov.append(row)
    write_csv(MANIFEST / "coverage.csv", cov,
              ["dish", "group", *COUNTED_SOURCES, "public_total", "total", "candidate_images",
               "needs_crawl", "crawl_reason"])
    print(f"{'dish':20} " + " ".join(f"{s[:10]:>10}" for s in COUNTED_SOURCES) + "  total crawl")
    for r in cov:
        print(f"{r['dish']:20} " + " ".join(f"{r[s]:>10}" for s in COUNTED_SOURCES)
              + f"  {r['total']:>5} {r['needs_crawl']}")


if __name__ == "__main__":
    main()
