"""Phase 4: build the app's food catalogue from the nutrition table (one source of truth).

    python scripts/phase4/build_app_catalog.py

Writes motionforge-frontend/src/utils/nutrition/foodCatalog.json (bundled with the app, works offline):
  foods      id, names, aliases, group, category, nutrients per 100 g, servings, flags  (food_items.csv)
  classes    classifier class -> food ids (+ its group / category for the region merge)
  oil        "less / more oil" factors on FAT for oily groups. food_items.csv has no measured home vs
             restaurant oil levels (variants pending), so the factor is the spread of fat between the
             published recipes of that group (reports/evidence/recipe_calc.csv): per dish min/median and
             max/median of the recipes' fat, then the median over the group's dishes. kcal changes by
             9 kcal per g of fat. Groups without recipes (rice dishes) get no oil choice.
  portion    grams per cm2 by type (reports/evidence/portion_calibration.json, Nutrition5k) + coins
             (nutrition/reference_coins.csv) + the default plate.
"""
from __future__ import annotations

import json
import statistics
from pathlib import Path

import pandas as pd

FOOD = Path(__file__).resolve().parents[2]
ROOT = FOOD.parents[1]
OUT = ROOT / "motionforge-frontend" / "src" / "utils" / "nutrition" / "foodCatalog.json"
OILY = ["meat curry", "lentils", "vegetable curry"]


def nz(x):
    return None if pd.isna(x) else (round(float(x), 2) if isinstance(x, float) else x)


def main() -> None:
    fi = pd.read_csv(FOOD / "nutrition" / "food_items.csv")
    foods = []
    for r in fi.itertuples():
        serv = [dict(unit=s["unit"], grams=s["grams"], default=s["default"]) for s in json.loads(r.servings) if s.get("grams")]
        foods.append(dict(
            id=r.id, name=r.name, name_urdu=nz(r.name_urdu),
            aliases=[a.strip() for a in str(r.aliases).split("|") if a.strip() and str(r.aliases) != "nan"],
            group=r.group, category=r.category, model_class=nz(r.model_class),
            per100=dict(kcal=nz(r.kcal_100g), protein=nz(r.protein_100g), carbs=nz(r.carbs_100g), fat=nz(r.fat_100g), fiber=nz(r.fiber_100g)),
            servings=serv, quality=r.quality, is_proxy=bool(r.is_proxy),
            uncertain=[u for u in str(r.uncertain_fields).split("|") if u and u != "nan"]))
    # classifier classes (same order / names as classifier_{clip,siglip}.json)
    cj = json.loads((FOOD / "data" / "processed" / "phase2" / "outputs" / "classifier_clip.json").read_text(encoding="utf-8"))
    classes = {}
    for c in cj["classes"]:
        ids = [f["id"] for f in foods if f["model_class"] == c]
        first = next(f for f in foods if f["id"] == ids[0]) if ids else None
        classes[c] = dict(foods=ids, group=first["group"] if first else None, category=first["category"] if first else None)
    # oil factors from the recipe spread
    rc = pd.read_csv(FOOD / "reports" / "evidence" / "recipe_calc.csv")
    rc = rc[rc.setting == "default"]
    grp = dict(zip(fi.id, fi.group))
    per_dish = {}
    for d, g in rc.groupby("dish"):
        med = g.fat_100g.median()
        if med > 0 and len(g) >= 2:
            per_dish[d] = (g.fat_100g.min() / med, g.fat_100g.max() / med)
    oil = {}
    for G in OILY:
        ds = [v for d, v in per_dish.items() if grp.get(d) == G]
        if ds:
            oil[G] = dict(less=round(statistics.median(x[0] for x in ds), 2), more=round(statistics.median(x[1] for x in ds), 2),
                          dishes=sorted(d for d in per_dish if grp.get(d) == G))
    pc = json.loads((FOOD / "reports" / "evidence" / "portion_calibration.json").read_text())
    g = pc["nutrition5k"]["grams_per_cm2_by_type"]
    coins = pd.read_csv(FOOD / "nutrition" / "reference_coins.csv")
    LABEL = {"pk_re_1": "Re 1", "pk_rs_2": "Rs 2", "pk_rs_5": "Rs 5", "pk_rs_10": "Rs 10"}
    coins = [dict(id=c.coin, label=LABEL.get(c.coin, c.coin), diameter_mm=float(c.diameter_mm), source=c.source, status=c.status)
             for c in coins.itertuples() if str(c.coin).startswith("pk_")]
    cat = dict(
        version="2026-11-26", source="ml-pipeline/food/nutrition/food_items.csv",
        foods=foods, classes=classes,
        oil=dict(factors=oil, note="factor on fat; from the fat spread between published recipes of the group (evidence/recipe_calc.csv); kcal +-9 per g fat"),
        portion=dict(grams_per_cm2={"rice dish": g["rice"], "lentils": g["legume"], "other": pc["nutrition5k"]["grams_per_cm2_all"]},
                     source="Nutrition5k calibration with our detector (reports/evidence/portion_calibration.json)",
                     default_plate_cm=26, size_factors=dict(small=0.7, normal=1.0, large=1.4), coins=coins))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(cat, ensure_ascii=False, indent=1), encoding="utf-8")
    print(OUT, len(foods), "foods,", len(classes), "classes, oil", {k: (v["less"], v["more"]) for k, v in oil.items()}, "coins", len(coins))


if __name__ == "__main__":
    main()
