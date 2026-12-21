"""Phase 1: build the nutrition table food_items from the chosen sources.

    python scripts/build_food_items.py

Inputs (committed, hand-decided):
  nutrition/food_specs.csv   one row per food: primary source + cross-check sources
  nutrition/servings.csv     household units -> grams (USDA portions or PENDING team B2)
  nutrition/variants.csv     cooking-method variants (sourced rows)
Sources (local):
  pk:<sr>     Pakistan FCT 2001 raw-food table (OCR + 20-row spot-check + corrections)
  pkt:<n>     Pakistan FCT 2001 analysed traditional dish n (hand-transcribed)
  usda:<id>   USDA FDC bulk CSV (Foundation / SR Legacy / FNDDS), via usda_load.py
  ifct:<code> IFCT 2017: CROSS-CHECK ONLY. Its values never reach any output file; only
              the difference % is reported (licences/ifct_2017.md).
Outputs:
  nutrition/food_items.csv                 the table (committed)
  reports/evidence/phase1_crosscheck.csv   primary vs each cross-check source (% only)
  reports/evidence/phase1_energy_check.csv energy sanity check for every food
PK FCT policy (methods section, PDF p.9-10):
  * Energy there is GROSS energy from an adiabatic bomb calorimeter. The app reports
    metabolisable energy (as food labels / USDA do), so for pk / pkt foods
    kcal = 4P + 4C + 9F + 2Fb from the book's own measured macros; the printed (bomb)
    value is kept in phase1_energy_check.csv.
  * Fibre there is CRUDE fibre (Tecator Fibertec), and carbohydrate is by difference
    after crude fibre. Where the food has a matched USDA cross-check, fiber_100g is USDA
    total dietary fibre (fiber_method says which) for raw / simple foods (pk rows only);
    analysed cooked dishes (pkt) keep their measured crude fibre, marked as such.
Checks:
  energy: Atwater estimate vs stated kcal, flagged if the difference is > 15 %.
    PK FCT carbohydrate excludes fibre (moisture + protein + fat + carbs + fibre + ash
    ≈ 100), so est = 4P + 4C + 9F + 2Fb. USDA carbohydrate is "by difference" and
    includes fibre, so est = 4P + 4(C - Fb) + 9F + 2Fb.
  cross-check: flagged when |diff| > 15 % AND the absolute difference is meaningful
    (> 10 kcal, or > 1.0 g for a macronutrient), so 0.2 vs 0.3 g fat is not a flag.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import EVIDENCE, FOOD, NUTRITION, PROCESSED  # noqa: E402

NUT = FOOD / "nutrition"
KEYS = ["kcal", "protein", "fat", "carbs", "fiber"]
FLOOR = {"kcal": 10.0, "protein": 1.0, "fat": 1.0, "carbs": 1.0, "fiber": 1.0}
OILY_GROUPS = {"rice dish", "meat curry", "lentils", "vegetable curry"}
OIL_LEVELS = ["low", "normal", "high", "very_high"]


class Sources:
    def __init__(self) -> None:
        self.pk = pd.read_csv(NUTRITION / "pakistan_fct_2001" / "extracted_pakistan_fct.csv").set_index("sr")
        self.pkt = pd.read_csv(NUT / "pkfct_traditional_dishes.csv").set_index("dish_no")
        self.usda = pd.read_csv(PROCESSED / "usda_foods.csv").set_index("fdc_id")
        rv = NUT / "recipe_values.csv"        # scripts/recipe_calc.py (published recipes, 2026-11-25)
        self.recipe = pd.read_csv(rv).set_index("dish") if rv.exists() else pd.DataFrame()
        ifct = NUTRITION / "ifct_2017" / "ifct_crosscheck_local.csv"
        self.ifct = pd.read_csv(ifct).set_index("code") if ifct.exists() else pd.DataFrame()

    def get(self, ref: str) -> tuple[dict, str, str]:
        """(values per 100 g, source text, carb convention)."""
        kind, key = ref.split(":", 1)
        if kind == "pk":
            r = self.pk.loc[int(key)]
            urdu = f" / {r.name_urdu}" if isinstance(r.name_urdu, str) else ""
            return (dict(kcal=r.kcal, protein=r.protein, fat=r.fat, carbs=r.carbs, fiber=r.fibre),
                    f"Pakistan FCT 2001, row {key} ({r.name_en}{urdu}), PDF p.{r.page}", "excl_fibre")
        if kind == "pkt":
            r = self.pkt.loc[int(key)]
            return (dict(kcal=r.kcal, protein=r.protein, fat=r.fat, carbs=r.carbs, fiber=r.fibre),
                    f"Pakistan FCT 2001, analysed traditional dish {key} ({r['name']}), PDF p.{r.pdf_page}",
                    "excl_fibre")
        if kind == "usda":
            r = self.usda.loc[int(key)]
            return (dict(kcal=r.kcal, protein=r.protein, fat=r.fat, carbs=r.carbs, fiber=r.fiber),
                    f"USDA {r.dataset}, fdcId {key} ({r.description})"
                    + (f" [energy ID {int(r.energy_id)}]" if str(r.energy_id) not in ("", "nan", "1008", "208", "1008.0", "208.0") else ""),
                    "incl_fibre")
        if kind == "recipe":
            r = self.recipe.loc[key]
            return (dict(kcal=r.kcal_100g, protein=r.protein_100g, fat=r.fat_100g, carbs=r.carbs_100g, fiber=r.fiber_100g),
                    f"recipe method ({r.method}), median of {r.n_recipes} published recipes (nutrition/recipes.csv: "
                    f"{r.recipes.replace('|', ', ')}); {r.params}; kcal range {r.kcal_range}",
                    "incl_fibre")
        if kind == "ifct":
            r = self.ifct.loc[key]
            return (dict(kcal=r.kcal, protein=r.protein, fat=r.fat, carbs=r.carbs, fiber=r.fibre),
                    f"IFCT 2017 {key}", "excl_fibre")      # IFCT CHOAVLDF = available carbs
        raise KeyError(ref)


def atwater(v: dict, conv: str) -> float:
    fb = 0.0 if v["fiber"] is None or (isinstance(v["fiber"], float) and math.isnan(v["fiber"])) else v["fiber"]
    carbs = v["carbs"] - fb if conv == "incl_fibre" else v["carbs"]
    return 4 * v["protein"] + 4 * carbs + 9 * v["fat"] + 2 * fb


def recipe_fat_balance(src: "Sources", recipe: pd.DataFrame, measured_fat: float) -> dict:
    """Standard recipe method with the cooked weight from a fat balance:
    cooked_weight = sum(ingredient fat) / (measured fat per g). Returns per-100 g fibre plus
    the numbers behind it (for the report)."""
    fat = fib = raw = 0.0
    for r in recipe.itertuples():
        raw += float(r.grams)
        if r.ref == "water":
            continue
        v, _, _ = src.get(r.ref)
        fat += float(r.grams) * float(v["fat"]) / 100
        fib += float(r.grams) * (0.0 if nz(v["fiber"]) is None else float(v["fiber"])) / 100
    cooked = fat / (measured_fat / 100)
    return dict(fiber_100g=fib / cooked * 100, recipe_fat_g=fat, recipe_fiber_g=fib,
                cooked_weight_g=cooked, raw_weight_g=raw)


def plausibility(v: dict, group: str, ranges: pd.DataFrame) -> list[str]:
    """Screening ranges per food group (nutrition/plausibility_ranges.csv) + physical limits."""
    out = []
    if group in ranges.index:
        g = ranges.loc[group]
        for k, lo, hi in (("protein", g.protein_min, g.protein_max), ("fat", g.fat_min, g.fat_max),
                          ("carbs", g.carbs_min, g.carbs_max), ("kcal", g.kcal_min, g.kcal_max)):
            x = nz(v[k])
            if x is not None and not (lo <= x <= hi):
                out.append(f"{k} {x} outside {lo}-{hi}")
        fx = nz(v["fiber"])
        if fx is not None and fx > g.fiber_max:
            out.append(f"fiber {fx} > {g.fiber_max}")
    total = sum((nz(v[k]) or 0) for k in ("protein", "fat", "carbs", "fiber"))
    if total > 102:
        out.append(f"protein+fat+carbs+fiber = {total:.1f} g > 100 g")
    return out


def nz(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else round(float(x), 2)


def main() -> None:
    src = Sources()
    specs = pd.read_csv(NUT / "food_specs.csv", dtype=str).fillna("")
    servings = pd.read_csv(NUT / "servings.csv", dtype={"grams": float}).fillna({"source": ""})
    variants = pd.read_csv(NUT / "variants.csv", dtype=str).fillna("")
    overrides = pd.read_csv(NUT / "overrides.csv", dtype=str).fillna("")
    recipes = pd.read_csv(NUT / "source_recipes.csv", dtype=str)
    ranges = pd.read_csv(NUT / "plausibility_ranges.csv").set_index("group")
    items, cross, energy, missing, plaus, recipe_log = [], [], [], [], [], []
    for s in specs.itertuples():
        if s.quality == "missing" or s.primary == "none":
            missing.append(dict(id=s.id, note=s.note))
            continue
        vals, source, conv = src.get(s.primary)
        vals = dict(vals)
        est = atwater(vals, conv)
        diff = (est - vals["kcal"]) / vals["kcal"] * 100 if vals["kcal"] else float("nan")
        is_pk = s.primary.split(":")[0] in ("pk", "pkt")
        energy.append(dict(id=s.id, source_ref=s.primary,
                           stated_kcal=vals["kcal"], stated_kind="gross (bomb calorimeter)" if is_pk else "metabolisable",
                           atwater_est=round(est, 1), diff_pct=round(diff, 1), carb_convention=conv,
                           flag="ENERGY>15%" if abs(diff) > 15 else "",
                           kcal_used=round(est) if is_pk else vals["kcal"]))
        fiber_method = "total dietary fibre" if not is_pk else "crude fibre (PK FCT)"
        if is_pk:
            vals["kcal"] = round(est)                  # metabolisable, from measured macros
            # dietary fibre from USDA only for raw / simple foods (pk rows): a cooked dish's
            # USDA match is a different recipe, so pkt dishes keep their measured crude fibre
            for ref in (filter(None, s.crosscheck.split("|")) if s.primary.startswith("pk:") else []):
                if ref.startswith("usda:"):
                    uv, usrc, _ = src.get(ref)
                    if nz(uv["fiber"]) is not None:
                        vals["fiber"] = uv["fiber"]
                        fiber_method = f"total dietary fibre from {usrc.split(' (')[0]}"
                    break
        uncertain = []
        for o in overrides[overrides.food_id == s.id].itertuples():
            if o.method == "recipe_fat_balance":
                rc = recipe_fat_balance(src, recipes[recipes.recipe_id == o.arg], float(vals["fat"]))
                recipe_log.append(dict(id=s.id, field=o.field, recipe=o.arg, old_value=vals[o.field],
                                       **{k: round(x, 2) for k, x in rc.items()}))
                vals[o.field] = rc["fiber_100g"]
                fiber_method = f"total dietary fibre, recomputed from {o.arg} (recipe method); UNCERTAIN"
                uncertain.append(o.field)
            elif o.method == "mark_uncertain":
                uncertain.append(o.field)
        # every PK FCT source row used (also as a cross-check) is screened as printed
        for ref in [s.primary] + [r for r in s.crosscheck.split("|") if r.split(":")[0] in ("pk", "pkt")]:
            if ref.split(":")[0] in ("pk", "pkt"):
                pv, _, _ = src.get(ref)
                fails = plausibility(dict(pv), s.group, ranges)
                if fails:
                    plaus.append(dict(id=s.id, stage=f"source as printed ({ref})", failures="; ".join(fails)))
        for ref in filter(None, s.crosscheck.split("|")):
            try:
                other, osrc, _ = src.get(ref)
            except KeyError:
                cross.append(dict(id=s.id, primary=s.primary, other=ref, note="reference not found"))
                continue
            row = dict(id=s.id, primary=s.primary, other=ref)
            flags = []
            for k in KEYS:
                a, b = vals[k], other[k]
                if nz(a) is None or nz(b) is None:
                    row[f"{k}_diff_pct"] = ""
                    continue
                pct = (b - a) / a * 100 if a else (0.0 if b == 0 else float("inf"))
                row[f"{k}_diff_pct"] = round(pct, 1) if math.isfinite(pct) else "inf"
                if abs(b - a) > FLOOR[k] and (not math.isfinite(pct) or abs(pct) > 15):
                    flags.append(k)
            row["flag"] = ",".join(flags)
            cross.append(row)                          # % only: IFCT values never written

        sv = servings[servings.food_id == s.id]
        serv = [dict(unit=r.unit, grams=nz(r.grams), default=bool(int(r.default)), source=r.source)
                for r in sv.itertuples()]
        var = {}
        vrows = variants[variants.food_id == s.id]
        if len(vrows):
            var["cooking_method"] = []
            for v in vrows.itertuples():
                vv, vsrc, _ = src.get(v.primary)
                var["cooking_method"].append(dict(variant=v.variant, default=v.default == "1",
                                                  **{f"{k}_100g": nz(vv[k]) for k in KEYS},
                                                  source=vsrc))
        if s.group in OILY_GROUPS or s.id in {"halwa_suji", "halwa_gajar", "paratha"}:
            var["oil_level"] = dict(levels=OIL_LEVELS, default="normal", status="pending_A5",
                                    note="fat / kcal scaling from team home vs restaurant recipes (A5); "
                                         "until then every level uses the base values")
        final_fails = plausibility(vals, s.group, ranges)
        if final_fails:
            plaus.append(dict(id=s.id, stage="food_items (final)", failures="; ".join(final_fails)))
        default_src = next((x["source"] for x in serv if x["default"] and x["grams"]), "")
        items.append(dict(
            id=s.id, name=s.name, name_urdu=s.name_urdu, aliases=s.aliases, group=s.group,
            category=s.category, model_class=s.model_class,
            kcal_100g=nz(vals["kcal"]), protein_100g=nz(vals["protein"]), carbs_100g=nz(vals["carbs"]),
            fiber_100g=nz(vals["fiber"]), fat_100g=nz(vals["fat"]),
            servings=json.dumps(serv, ensure_ascii=False), variants=json.dumps(var, ensure_ascii=False),
            fiber_method=fiber_method,
            source=source + ("; kcal = Atwater from measured macros (book value is gross energy)" if is_pk else ""),
            source_ref=s.primary, quality=s.quality,
            is_proxy=s.quality == "proxy",
            # True = the default serving is a generic measure (USDA) or missing, not our own
            # weighed serving (team B2): the app shows lower confidence for it
            serving_is_default=not default_src.startswith("team B2"),
            uncertain_fields="|".join(uncertain),
            plausibility="pass" if not final_fails else "FAIL: " + "; ".join(final_fails),
            recipe_ref=(f"Pakistan FCT 2001 Appendix-{s.primary.split(':')[1]}" if s.primary.startswith("pkt:")
                        else "nutrition/recipes.csv" if s.primary.startswith("recipe:") else ""),
            note=s.note))

    out = pd.DataFrame(items)
    out.to_csv(NUT / "food_items.csv", index=False, encoding="utf-8")
    pd.DataFrame(cross).to_csv(EVIDENCE / "phase1_crosscheck.csv", index=False)
    pd.DataFrame(energy).to_csv(EVIDENCE / "phase1_energy_check.csv", index=False)
    pd.DataFrame(missing).to_csv(EVIDENCE / "phase1_missing_foods.csv", index=False)
    pd.DataFrame(plaus, columns=["id", "stage", "failures"]).to_csv(EVIDENCE / "phase1_plausibility.csv", index=False)
    pd.DataFrame(recipe_log).to_csv(EVIDENCE / "phase1_recipe_fixes.csv", index=False)

    e = pd.DataFrame(energy)
    c = pd.DataFrame(cross)
    print(f"food_items: {len(out)} foods ({(out.quality == 'measured').sum()} measured, "
          f"{(out.quality == 'proxy').sum()} proxy); missing (no source): {[m['id'] for m in missing]}")
    print(f"energy check: {(e.flag != '').sum()} of {len(e)} flagged (> 15 %)")
    print(f"cross-checks: {len(c)} comparisons, {(c.flag.fillna('') != '').sum()} with a flagged nutrient")
    print(f"sources: " + ", ".join(f"{k} {v}" for k, v in out.source_ref.str.split(':').str[0].value_counts().items()))
    pl = pd.DataFrame(plaus, columns=["id", "stage", "failures"])
    print(f"plausibility: {(out.plausibility != 'pass').sum()} of {len(out)} food_items fail; "
          f"{(pl.stage != 'food_items (final)').sum()} PK FCT source rows fail as printed")
    for r in pl.itertuples():
        print(f"   {r.id:16} {r.stage:34} {r.failures}")
    for r in recipe_log:
        print(f"   recipe fix {r['id']}.{r['field']}: {r['old_value']} -> {r['fiber_100g']} "
              f"(cooked {r['cooked_weight_g']} g from fat balance; raw incl. water {r['raw_weight_g']} g)")
    no_default = [i for i in out.id if not any(sv["default"] and sv["grams"] for sv in json.loads(out.set_index("id").loc[i, "servings"]))]
    print(f"foods without a sourced default serving: {len(no_default)} {no_default}")


if __name__ == "__main__":
    main()
