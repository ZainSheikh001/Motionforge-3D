"""Recipe method for dishes with no analysed value (decision 2026-11-25).

    python scripts/recipe_calc.py        # writes nutrition/recipe_values.csv + reports/evidence/recipe_calc.csv

Inputs:
  nutrition/recipes.csv        published recipes, one row per ingredient: the amount as printed, grams
                               (stated, or converted with a USDA portion weight; the conversion is given),
                               the USDA reference and a role
  nutrition/recipe_params.csv  per dish: the method and its published parameters, with links

Per recipe: nutrients = sum(edible grams x USDA value per g), divided by the cooked weight. The dish
value is the MEDIAN over its recipes (2-3 per dish). Spices, salt, leaveners, colouring and garnish
are left out (each < 1 % of the weight). Every recipe gets an energy sanity check: kcal from the
ingredients' own USDA energy vs Atwater from the computed macros (4 / 4 / 9 / 2 for fibre); > 15 % is
flagged.

Roles: main | water (no solids) | edible:<f> (bone-in meat: f = USDA edible share, from its "yield from
1 lb ready-to-cook" portion) | fried_onion (no USDA fried onion: half raw onion + half oil, assumption) |
dough / syrup (gulab jamun).

Methods (recipe_params.csv, param "method"):
  fried_in_syrup (gulab jamun): dough -> deep-fried (oil uptake u = share of the fried ball's weight)
    -> soaked (syrup uptake s g per g of fried ball, at the recipe's own syrup concentration).
    Frying water loss is not modelled, so values are slightly LOW. Default = median of the published
    u and s; range = every recipe at the least and the most uptake published.
  moisture_balance (curries, daals): cooked weight = recipe dry matter / (1 - moisture of an ANALYSED
    dish of the same type: PK FCT 2001 where one exists, else USDA FNDDS). It needs no water amount from
    the recipe. Capped at the raw weight including added water (cooking can't add water); a capped
    recipe is flagged. A recipe that adds water without giving the amount (role water_unstated) isn't capped.
  assembly (chaat, salad, lassi, tea): cooked weight = sum of the ingredients (no cooking loss; for tea
    the boiling loss is not modelled, so values are slightly LOW).
"""
from __future__ import annotations

import statistics
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_food_items import Sources, nz  # noqa: E402
from common import EVIDENCE, FOOD, NUTRITION, PROCESSED  # noqa: E402

NUT = FOOD / "nutrition"
KEYS = ["kcal", "protein", "fat", "carbs", "fiber"]
WATER_CACHE = PROCESSED / "usda_water.csv"
USDA_DIRS = ["FoodData_Central_sr_legacy_food_csv_2018-04", "FoodData_Central_foundation_food_csv_2026-10-29",
             "FoodData_Central_survey_food_csv_2024-10-31"]
CHUTNEY = [("usda:167763", 150), ("usda:171726", 125), ("usda:168833", 175)]   # lovefood sub-recipe -> 300 g


def usda_water(ids: set[int]) -> dict[int, float]:
    """Water (nutrient 1051 / number 255, g / 100 g) from the bulk USDA files, cached."""
    have = pd.read_csv(WATER_CACHE) if WATER_CACHE.exists() else pd.DataFrame(columns=["fdc_id", "water"])
    need = ids - set(have.fdc_id)
    if need:
        found = []
        for d in USDA_DIRS:
            for ch in pd.read_csv(NUTRITION / "usda_fdc" / d / "food_nutrient.csv", usecols=["fdc_id", "nutrient_id", "amount"], chunksize=1_000_000):
                ch = ch[ch.nutrient_id.isin([1051, 255]) & ch.fdc_id.isin(need)]   # FNDDS files use the nutrient number (255)
                found += [dict(fdc_id=int(r.fdc_id), water=float(r.amount)) for r in ch.itertuples()]
        have = pd.concat([have, pd.DataFrame(found, columns=["fdc_id", "water"])]).drop_duplicates("fdc_id")
        have.to_csv(WATER_CACHE, index=False)
    return dict(zip(have.fdc_id.astype(int), have.water.astype(float)))


class Ingredients:
    def __init__(self, src: Sources, recipes: pd.DataFrame, params: pd.DataFrame) -> None:
        self.src = src
        ids = {int(r.split(":")[1]) for r in recipes.ref if str(r).startswith("usda:")}
        ids |= {int(r.split(":")[1]) for r, _ in CHUTNEY}
        ids |= {int(v.split(":")[1]) for v in params[params.param == "ref_moisture"].arg if str(v).startswith("usda:")}
        self.water = usda_water(ids)
        missing = sorted(i for i in ids if i not in self.water)
        if missing:
            raise SystemExit(f"no USDA water value for {missing}")

    def per_g(self, ref: str) -> dict:
        """Nutrients + water per gram of the ingredient as used."""
        if ref == "water":
            return dict.fromkeys(KEYS, 0.0) | {"water": 1.0}
        if ref == "chutney":
            parts = [(self.per_g(r), g) for r, g in CHUTNEY]
            tot = sum(g for _, g in parts)
            return {k: sum(v[k] * g for v, g in parts) / tot for k in KEYS + ["water"]}
        v, _, _ = self.src.get(ref)
        out = {k: (0.0 if nz(v[k]) is None else float(v[k])) / 100 for k in KEYS}
        out["water"] = self.water[int(ref.split(":")[1])] / 100
        return out


def totals(ing: Ingredients, rows: pd.DataFrame) -> dict:
    """Sums over edible grams; 'raw_g' = weight as it goes into the pot (bones out, water in)."""
    t = dict.fromkeys(KEYS + ["water", "raw_g", "solids"], 0.0)
    for r in rows.itertuples():
        g = float(r.grams)
        role = str(r.role)
        parts = [(r.ref, g)]
        if role.startswith("edible:"):
            parts = [(r.ref, g * float(role.split(":")[1]))]
        elif role == "fried_onion":
            parts = [("usda:170000", g / 2), ("usda:171017", g / 2)]
        for ref, gg in parts:
            v = ing.per_g(ref)
            for k in KEYS + ["water"]:
                t[k] += gg * v[k]
            t["raw_g"] += gg
    t["solids"] = t["raw_g"] - t["water"]
    return t


def atwater_usda(v: dict) -> float:
    # USDA carbohydrate is "by difference" and includes fibre
    return 4 * v["protein"] + 4 * (v["carbs"] - v["fiber"]) + 9 * v["fat"] + 2 * v["fiber"]


def fried_in_syrup(ing: Ingredients, rec: pd.DataFrame, u: float, s: float) -> dict:
    dough = totals(ing, rec[rec.role == "dough"])
    syrup = totals(ing, rec[rec.role == "syrup"])
    conc = syrup["carbs"] / syrup["raw_g"]                    # sugar share of the syrup
    oil_g = dough["raw_g"] * u / (1 - u)                      # frying oil (vegetable oil: 100 % fat, 8.84 kcal / g)
    fried = dough["raw_g"] + oil_g
    syr_g = s * fried
    final = fried + syr_g
    tot = {k: dough[k] for k in KEYS}
    tot["fat"] += oil_g
    tot["kcal"] += oil_g * 8.84
    tot["carbs"] += syr_g * conc
    tot["kcal"] += syr_g * conc * syrup["kcal"] / syrup["carbs"]
    per100 = {k: tot[k] / final * 100 for k in KEYS}
    return dict(per100, cooked_g=final, raw_g=dough["raw_g"], note=f"oil {oil_g:.0f} g, syrup {syr_g:.0f} g at {conc:.3f} sugar")


def moisture_balance(ing: Ingredients, rec: pd.DataFrame, m_ref: float) -> dict:
    t = totals(ing, rec)
    cooked = t["solids"] / (1 - m_ref / 100)
    unstated = (rec.role == "water_unstated").any()          # water added but its amount isn't given: no cap
    capped = cooked > t["raw_g"] and not unstated
    cooked = cooked if unstated else min(cooked, t["raw_g"])
    per100 = {k: t[k] / cooked * 100 for k in KEYS}
    return dict(per100, cooked_g=cooked, raw_g=t["raw_g"],
                note=("CAPPED at the raw weight: the recipe has less water than the reference dish; " if capped else "")
                     + ("water amount not stated; " if unstated else "") + f"dry matter {t['solids']:.0f} g, reference moisture {m_ref:g} %")


def assembly(ing: Ingredients, rec: pd.DataFrame) -> dict:
    t = totals(ing, rec)
    return dict({k: t[k] / t["raw_g"] * 100 for k in KEYS}, cooked_g=t["raw_g"], raw_g=t["raw_g"], note="sum of ingredients")


def main() -> None:
    src = Sources()
    recipes = pd.read_csv(NUT / "recipes.csv")
    params = pd.read_csv(NUT / "recipe_params.csv", dtype={"arg": str})
    ing = Ingredients(src, recipes, params)
    out, log = [], []
    for dish, rs in recipes.groupby("dish", sort=False):
        p = params[params.dish == dish]
        method = p[p.param == "method"].arg.iloc[0]
        settings: dict[str, tuple] = {}
        if method == "fried_in_syrup":
            us = [float(x) / 100 for x in p[p.param == "oil_uptake"].value]
            ss = [float(x) for x in p[p.param == "syrup_uptake"].value]
            settings = {"default": (statistics.median(us), statistics.median(ss)),
                        "least_oil_syrup": (min(us), min(ss)), "most_oil_syrup": (max(us), max(ss))}
            pdesc = (f"oil uptake {settings['default'][0] * 100:.1f} % (published {', '.join(f'{x * 100:g}' for x in us)}); "
                     f"syrup uptake {settings['default'][1]:.3f} g/g (published {', '.join(f'{x:g}' for x in ss)})")
        elif method == "moisture_balance":
            row = p[p.param == "ref_moisture"].iloc[0]
            if row.arg.startswith("usda:"):
                m = ing.water[int(row.arg.split(":")[1])]
            else:
                m = float(src.pkt.loc[int(row.arg.split(":")[1])].moisture)
            settings = {"default": (m,)}
            pdesc = f"cooked weight from dry matter at {m:g} % moisture ({row.source})"
        elif method == "assembly":
            settings = {"default": ()}
            pdesc = "weight = sum of the ingredients"
        else:
            raise SystemExit(f"unknown method {method} for {dish}")
        fn = {"fried_in_syrup": fried_in_syrup, "moisture_balance": moisture_balance, "assembly": assembly}[method]
        per = {name: [] for name in settings}
        for rid, rec in rs.groupby("recipe_id", sort=False):
            for name, args in settings.items():
                v = fn(ing, rec, *args)
                at = atwater_usda(v)
                diff = (at - v["kcal"]) / v["kcal"] * 100
                per[name].append(v)
                log.append(dict(dish=dish, recipe_id=rid, method=method, setting=name, url=rec.url.iloc[0],
                                **{f"{k}_100g": round(v[k], 1) for k in KEYS},
                                atwater_kcal=round(at, 1), energy_diff_pct=round(diff, 1),
                                energy_flag="ENERGY>15%" if abs(diff) > 15 else "",
                                raw_g=round(v["raw_g"], 1), cooked_g=round(v["cooked_g"], 1), note=v["note"]))
        med = {k: round(statistics.median(x[k] for x in per["default"]), 1) for k in KEYS}
        allv = [x for v in per.values() for x in v]
        out.append(dict(dish=dish, method=method, n_recipes=rs.recipe_id.nunique(), recipes="|".join(rs.recipe_id.unique()),
                        **{f"{k}_100g": med[k] for k in KEYS},
                        kcal_range=f"{min(x['kcal'] for x in allv):.0f}-{max(x['kcal'] for x in allv):.0f}",
                        fat_range=f"{min(x['fat'] for x in allv):.1f}-{max(x['fat'] for x in allv):.1f}",
                        capped=sum("CAPPED" in x["note"] for x in per["default"]), params=pdesc))
    pd.DataFrame(out).to_csv(NUT / "recipe_values.csv", index=False)
    lg = pd.DataFrame(log)
    lg.to_csv(EVIDENCE / "recipe_calc.csv", index=False)
    with pd.option_context("display.width", 250, "display.max_colwidth", 70):
        print(lg[lg.setting == "default"].drop(columns=["url", "setting", "method"]).to_string(index=False))
        print(pd.DataFrame(out).drop(columns=["recipes", "params"]).to_string(index=False))


if __name__ == "__main__":
    main()
