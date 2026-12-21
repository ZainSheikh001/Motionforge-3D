"""Per-dish search terms (crawler) and short descriptions (CLIP prompts).

Dishes not listed here fall back to their dish_list.csv name / other names / group.
"""
from __future__ import annotations

# C5: Pakistani-only dishes that are always crawled (the prompt's list), whatever the
# public datasets hold. Any other dish with < MIN_IMAGES after C1–C4 is crawled too.
ALWAYS_CRAWL = ["nihari", "haleem", "chicken_karahi", "chapli_kabab", "halwa_puri",
                "pulao", "sajji", "paya", "peshawari_kahwa"]
MIN_IMAGES = 20

DESCRIPTIONS = {
    "nihari": "nihari, a Pakistani slow-cooked beef stew with oily gravy",
    "haleem": "haleem, a thick Pakistani stew of wheat, lentils and shredded meat",
    "chicken_karahi": "chicken karahi, a Pakistani chicken curry with tomato in a wok",
    "chapli_kabab": "chapli kabab, a flat round fried Peshawari minced meat patty",
    "halwa_puri": "halwa puri, fried puffed puri bread with semolina halwa and chickpeas",
    "pulao": "pulao, Pakistani rice cooked in meat stock with whole spices",
    "sajji": "sajji, a whole roasted chicken or lamb from Balochistan",
    "paya": "paya, a Pakistani curry of trotters in thin gravy",
    "peshawari_kahwa": "Peshawari kahwa, green tea in a small cup",
    "chicken_biryani": "chicken biryani, a spiced layered rice dish with chicken",
    "qorma": "qorma, a Pakistani meat curry in a rich brown gravy",
    "daal_chana": "daal chana, a yellow split chickpea lentil curry",
    "daal_mash": "daal mash, a thick white urad lentil curry",
    "saag": "saag, a dark green mustard leaf curry",
    "chana_chaat": "chana chaat, a chickpea salad with onion, tomato and chutney",
}

CRAWL_TERMS = {
    "nihari": ["nihari", "beef nihari plate", "nihari Pakistani food", "نہاری",
               "nalli nihari", "nihari with naan", "nihari bowl"],
    "haleem": ["haleem", "haleem bowl Pakistani", "daleem dish", "حلیم", "chicken haleem"],
    "chicken_karahi": ["chicken karahi", "chicken karahi Pakistani", "kadai chicken curry", "چکن کڑاہی",
                       "mutton karahi", "karahi gosht"],
    "chapli_kabab": ["chapli kabab", "chapli kebab Peshawar", "chapli kabab plate", "چپلی کباب",
                     "chapli kebab burger patty", "peshawari chapli kabab"],
    "halwa_puri": ["halwa puri", "halwa puri breakfast Pakistan", "halwa poori chana", "حلوہ پوری",
                   "puri with halwa and chanay", "halwa puri nashta"],
    "pulao": ["yakhni pulao", "chicken pulao Pakistani", "beef pulao plate", "پلاؤ",
              "mutton pulao", "kabuli pulao"],
    "sajji": ["sajji", "chicken sajji Balochi", "sajji roast", "سجی", "lamb sajji", "sajji with rice"],
    "paya": ["paya curry", "siri paye Pakistani", "mutton paya", "پائے", "beef paya", "paye bowl"],
    "peshawari_kahwa": ["peshawari kahwa", "kahwa green tea cup", "qehwa Pakistani", "قہوہ",
                        "kahwa with cardamom", "kashmiri kahwa cup"],
}

# Prompts that mean "not a usable dish photo" (CLIP cleaning negatives).
JUNK_PROMPTS = [
    "a recipe card or text", "a logo", "a photo of a person", "raw meat",
    "a restaurant menu", "a collage of many food photos", "a cartoon or drawing of food",
    "a screenshot of a website", "an empty plate", "raw vegetables at a market",
    "a restaurant building", "a cooking video thumbnail with large text",
    # added 2026-11-22 after the calibration review (reports/evidence/clip_threshold_calibration.md)
    "a product package, jar or box", "a document or page of text",
]


def description(dish: str, row: dict | None = None) -> str:
    if dish in DESCRIPTIONS:
        return DESCRIPTIONS[dish]
    name = dish.replace("_", " ")
    group = (row or {}).get("group", "dish")
    return f"{name}, a {group}" if group else name


def crawl_terms(dish: str, row: dict | None = None) -> list[str]:
    if dish in CRAWL_TERMS:
        return CRAWL_TERMS[dish]
    name = dish.replace("_", " ")
    others = [o for o in (row or {}).get("other_names", "").split("|") if o][:2]
    terms = [name, f"{name} Pakistani food", *others]
    if (row or {}).get("urdu_name"):
        terms.append(row["urdu_name"].split("/")[0].strip())
    return terms
