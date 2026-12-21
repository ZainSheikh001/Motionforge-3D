"""Load the USDA FoodData Central bulk CSVs (Foundation, SR Legacy, FNDDS) into one table.

    python scripts/usda_load.py                  # -> data/processed/usda_foods.csv, usda_portions.csv
    python scripts/usda_load.py --search "chapati" "naan"

Offline only: reads the downloaded bulk files in nutrition_sources/usda_fdc/. The app
never calls USDA (no API key is used).

Nutrients per 100 g (IDs confirmed in each nutrient.csv, evidence/usda_nutrient_ids.txt):
  kcal 1008 | protein 1003 | fat 1004 | carbs 1005 (by difference) | fiber 1079
  Foundation: energy = 1008, else 2048 (Atwater specific), else 2047 (Atwater general);
              the one used is recorded in `energy_id`.
  FNDDS:      food_nutrient.nutrient_id holds the LEGACY number: 208 / 203 / 204 / 205 / 291.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import NUTRITION, PROCESSED  # noqa: E402

USDA = NUTRITION / "usda_fdc"
SETS = {
    "Foundation": ("FoodData_Central_foundation_food_csv_2026-10-29", {"foundation_food"}),
    "SR Legacy": ("FoodData_Central_sr_legacy_food_csv_2018-04", {"sr_legacy_food"}),
    "FNDDS": ("FoodData_Central_survey_food_csv_2024-10-31", {"survey_fndds_food"}),
}
IDS = {"kcal": [1008, 2048, 2047], "protein": [1003], "fat": [1004], "carbs": [1005], "fiber": [1079]}
LEGACY = {"kcal": [208], "protein": [203], "fat": [204], "carbs": [205], "fiber": [291]}
OUT_FOODS = PROCESSED / "usda_foods.csv"
OUT_PORTIONS = PROCESSED / "usda_portions.csv"


def load_set(label: str, folder: str, types: set[str]) -> tuple[pd.DataFrame, pd.DataFrame]:
    d = USDA / folder
    food = pd.read_csv(d / "food.csv", usecols=["fdc_id", "data_type", "description"])
    food = food[food.data_type.isin(types)]
    fn = pd.read_csv(d / "food_nutrient.csv", usecols=["fdc_id", "nutrient_id", "amount"])
    fn = fn[fn.fdc_id.isin(food.fdc_id)]
    ids = LEGACY if label == "FNDDS" else IDS
    out = food[["fdc_id", "description"]].copy()
    out.insert(0, "dataset", label)
    piv = fn.pivot_table(index="fdc_id", columns="nutrient_id", values="amount", aggfunc="first")
    for key, cands in ids.items():
        val = pd.Series(float("nan"), index=piv.index)
        used = pd.Series("", index=piv.index, dtype=object)
        for nid in cands:                     # first available ID wins (energy fallback)
            if nid in piv.columns:
                take = val.isna() & piv[nid].notna()
                val[take] = piv.loc[take, nid]
                used[take] = str(nid)
        out[key] = out.fdc_id.map(val)
        if key == "kcal":
            out["energy_id"] = out.fdc_id.map(used).fillna("")
    out["source"] = out.apply(lambda r: f"USDA {label}, fdcId {r.fdc_id}", axis=1)

    portions = pd.DataFrame()
    if (d / "food_portion.csv").exists():
        fp = pd.read_csv(d / "food_portion.csv")
        fp = fp[fp.fdc_id.isin(food.fdc_id)]
        mu = pd.read_csv(d / "measure_unit.csv").rename(columns={"id": "measure_unit_id", "name": "unit"})
        fp = fp.merge(mu, on="measure_unit_id", how="left")
        desc = fp.get("portion_description", pd.Series("", index=fp.index)).fillna("")
        built = (fp["amount"].fillna("").astype(str).str.replace(r"\.0$", "", regex=True) + " "
                 + fp["unit"].fillna("").replace("undetermined", "") + " "
                 + fp.get("modifier", pd.Series("", index=fp.index)).fillna("").astype(str)).str.strip()
        fp["portion"] = desc.where(desc.str.len() > 0, built).str.replace(r"\s+", " ", regex=True)
        portions = fp[["fdc_id", "portion", "gram_weight"]].assign(dataset=label)
    return out, portions


def build() -> tuple[pd.DataFrame, pd.DataFrame]:
    foods, ports = [], []
    for label, (folder, types) in SETS.items():
        f, p = load_set(label, folder, types)
        foods.append(f)
        ports.append(p)
        print(f"{label:10} foods {len(f):5}  with kcal {f.kcal.notna().sum():5}  portions {len(p):6}")
    foods_df = pd.concat(foods, ignore_index=True)
    ports_df = pd.concat(ports, ignore_index=True)
    PROCESSED.mkdir(parents=True, exist_ok=True)
    foods_df.to_csv(OUT_FOODS, index=False)
    ports_df.to_csv(OUT_PORTIONS, index=False)
    return foods_df, ports_df


def search(terms: list[str], foods: pd.DataFrame, limit: int = 12) -> None:
    for t in terms:
        words = t.lower().split()
        m = foods[foods.description.str.lower().apply(lambda d: all(w in d for w in words))]
        print(f"\n== {t}: {len(m)} matches")
        for _, r in m.head(limit).iterrows():
            print(f"  {r.dataset:10} {r.fdc_id:>8}  {r.kcal!s:>6} kcal  P{r.protein!s:>5} F{r.fat!s:>5} "
                  f"C{r.carbs!s:>5} Fb{r.fiber!s:>4}  {r.description[:80]}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--search", nargs="*")
    args = ap.parse_args()
    foods = pd.read_csv(OUT_FOODS) if (args.search and OUT_FOODS.exists()) else build()[0]
    if args.search:
        search(args.search, foods)


if __name__ == "__main__":
    main()
