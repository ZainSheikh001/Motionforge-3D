"""Correction 2 (2026-11-24): default servings of plated / bowl dishes from REAL-portion sources.

    python scripts/apply_real_portions.py          # rewrites nutrition/servings.csv, prints old vs new

To re-run after editing the real-portion list, first restore the pre-change file:
    git show e95da3a^:ml-pipeline/food/nutrition/servings.csv > nutrition/servings.csv

- Real portions = weighed amounts actually served / eaten (nutrition/servings_real_portions.csv).
  NOT used: PDGN "1 plate = 100 g" (a guideline unit; kept as the separate unit
  "guideline_serving") and FNDDS "Quantity not specified" (the FNDDS 2021-2023 documentation,
  p.15: "Database users should not assume that QNS values accurately represent the average
  amount of a food or beverage consumed").
- Default = median of the real-portion values that fit the dish. No source -> the current default
  is kept and flagged.
- Writes reports/evidence/servings_real_portions_change.csv (old vs new per dish).
"""
from __future__ import annotations

import statistics
from pathlib import Path

import pandas as pd

FOOD = Path(__file__).resolve().parents[1]
NUT = FOOD / "nutrition"
EVID = FOOD / "reports" / "evidence"

# dish -> (unit, [real-portion keys]); [] = no real-portion source found -> keep + flag
DISHES = {
    "chicken_biryani": ("plate", ["biryani"]),   # Pakistani menu weights (2026-11-25)
    "zarda": ("plate", []),
    "pulao": ("plate", ["pilau_rice"]),
    "plain_rice": ("plate", ["rice"]),
    "daal_chana": ("bowl", ["dal"]), "daal_mash": ("bowl", ["dal"]),
    "daal_masoor": ("bowl", ["dal"]), "kalool": ("bowl", ["dal"]),
    "nihari": ("bowl", ["meat_curry"]), "haleem": ("bowl", ["meat_curry"]),
    "chicken_karahi": ("bowl", ["meat_curry"]), "qorma": ("bowl", ["meat_curry"]),
    "paya": ("bowl", ["meat_curry"]), "alu_gosht": ("bowl", ["meat_curry"]),
    "kofta": ("bowl", ["meat_curry"]),
    "chana_masala": ("bowl", []),
    "aloo_gobi": ("bowl", ["vegetable_curry"]), "saag": ("bowl", ["vegetable_curry"]),
}
# PDGN 2019 p.48: "1 plate pulao or dal or vegetables (100 g cooked food)" -> guideline unit only
GUIDELINE = ["pulao", "daal_chana", "daal_mash", "daal_masoor", "kalool", "aloo_gobi", "saag"]
PDGN = "Pakistan Dietary Guidelines 2019 p.48 guideline unit (not a real portion): \"1 plate pulao or dal or vegetables (100 g cooked food)\""


def main() -> None:
    sv = pd.read_csv(NUT / "servings.csv", dtype={"grams": float, "default": int}).fillna({"source": ""})
    if sv.source.str.startswith("real portion").any():
        raise SystemExit("already applied (servings.csv has real-portion rows); restore it from git to re-run")
    real = pd.read_csv(NUT / "servings_real_portions.csv")
    changes = []
    for dish, (unit, keys) in DISHES.items():
        rows = sv[sv.food_id == dish]
        old = rows[rows["default"] == 1].iloc[0]
        # old plate / bowl medians mixed the PDGN guideline and FNDDS QNS: drop them
        sv = sv[~((sv.food_id == dish) & sv.source.str.contains("servings_published"))]
        if not keys:
            changes.append(dict(food_id=dish, old_default=f"{old.unit} {old.grams:g} g", new_default=f"{old.unit} {old.grams:g} g",
                                change="kept, FLAGGED: no real-portion source found", sources=old.source, status=""))
            continue
        r = real[real.key.isin(keys)]
        g = round(statistics.median(r.grams), 1)
        src = "real portion, median of " + " | ".join(f"{x.grams:g} g {x.source.split(',')[0]} ({x.kind})" for x in r.itertuples())
        sv.loc[sv.food_id == dish, "default"] = 0
        sv = pd.concat([sv, pd.DataFrame([dict(food_id=dish, unit=unit, grams=g, default=1, source=src)])])
        changes.append(dict(food_id=dish, old_default=f"{old.unit} {old.grams:g} g", new_default=f"{unit} {g:g} g",
                            change=f"{(g - old.grams) / old.grams * 100:+.0f} %", sources="; ".join(f"{x.url}" for x in r.drop_duplicates('url').itertuples()),
                            status="; ".join(sorted(set(r.status)))))
    for dish in GUIDELINE:
        sv = pd.concat([sv, pd.DataFrame([dict(food_id=dish, unit="guideline_serving", grams=100.0, default=0, source=PDGN)])])
    order = {f: i for i, f in enumerate(dict.fromkeys(pd.read_csv(NUT / "servings.csv").food_id))}
    sv = sv.sort_values(["food_id"], key=lambda s: s.map(order), kind="stable")
    sv.to_csv(NUT / "servings.csv", index=False)
    ch = pd.DataFrame(changes)
    ch.to_csv(EVID / "servings_real_portions_change.csv", index=False)
    print(ch[["food_id", "old_default", "new_default", "change", "status"]].to_string(index=False))


if __name__ == "__main__":
    main()
