# Phase 1 report: nutrition table (`food_items`)

**Branch:** `feature/nutrition-module` · **Updated:** 2026-11-22 after Checkpoint 1 review ·
**Status:** approved; waiting on team inputs (section 11)

## Outputs

| File | What |
|---|---|
| [nutrition/food_items.csv](../nutrition/food_items.csv) | **The table: 62 foods.** Columns: id, name, name_urdu, aliases, group, category, model_class, kcal / protein / carbs / fiber / fat per 100 g, servings (JSON), variants (JSON), fiber_method, source, source_ref, quality, **is_proxy**, **serving_is_default**, **uncertain_fields**, **plausibility**, recipe_ref, note |
| [nutrition/seed_food_items.py](../nutrition/seed_food_items.py) → `food_items_seed.sql` | Idempotent upsert (`ON CONFLICT (id) DO UPDATE`). `--apply` refuses until migration 016 creates the table (Phase 4) |
| `nutrition/food_specs.csv`, `servings.csv`, `variants.csv` | Hand-decided source per food, servings, variants |
| `nutrition/overrides.csv`, `source_recipes.csv`, `plausibility_ranges.csv` | Value replacements (with method), the book recipe used, screening ranges |
| `nutrition/pkfct_traditional_dishes.csv`, `pkfct_manual_corrections.csv` | 17 analysed dishes (hand-transcribed), spot-check corrections |

**Evidence** (in `evidence/`):
[phase1_energy_check.csv](evidence/phase1_energy_check.csv),
[phase1_plausibility.csv](evidence/phase1_plausibility.csv),
[phase1_crosscheck.csv](evidence/phase1_crosscheck.csv) (difference % only),
[phase1_recipe_fixes.csv](evidence/phase1_recipe_fixes.csv),
[phase1_rice_yogurt_lassi.md](evidence/phase1_rice_yogurt_lassi.md),
[pkfct_spotcheck.md](evidence/pkfct_spotcheck.md).

Rebuild with:

```
usda_load.py → pkfct_ocr.py ocr|parse → ifct_crosscheck.py → build_food_items.py → nutrition/seed_food_items.py
```

## 1. What is in the table

| | Foods |
|---|---|
| **Total** | **62**: 39 of the 40 recognition dishes (43 foods, since four image classes cover two foods each) plus 19 extra foods for text / search logging |
| Primary source: Pakistan FCT 2001 raw-food table | 21 |
| Primary source: Pakistan FCT 2001 analysed traditional dishes | 20 |
| Primary source: USDA FDC bulk files (FNDDS 20, SR Legacy 1) | 21 |
| `is_proxy = false` (measured) | 48 |
| `is_proxy = true` (closest sourced food; needs a team recipe) | **14** (section 4) |
| Missing (no source anywhere) | 1: **gulab jamun** |

**Sources:**
- **USDA API: not used.** The app never calls USDA.
- **IFCT:** used only for comparison (never stored).

## 2. Energy and fibre policy (approved at Checkpoint 1)

1. **Energy.** The Pakistan FCT gives **gross** energy from a bomb calorimeter (its methods
   section, PDF p.9). For every Pakistan-sourced food,
   **kcal = 4·protein + 4·carbs + 9·fat + 2·fibre** from the book's measured macros.
   - The median change is 2.5% (42 rows).
   - Rice, yogurt and lassi change by 20–47% (side by side with USDA in section 3).
2. **Fibre.** The Pakistan FCT gives **crude fibre** (PDF p.10).
   - **19 raw / simple foods** take USDA total dietary fibre from the matched food.
   - **22 foods keep crude fibre:** the analysed cooked dishes, plus jalebi and orange (no USDA
     match).
   - The **`fiber_method`** column marks every row.

## 3. Plain rice, yogurt, lassi vs USDA

Details: [evidence/phase1_rice_yogurt_lassi.md](evidence/phase1_rice_yogurt_lassi.md).

| Food | PK FCT row | Printed (gross) | **Recalculated (used)** | USDA |
|---|---|---|---|---|
| plain_rice | 9 "Rice polished **boiled**", 67.6% moisture: **cooked, confirmed** | 163 | **131** | 129 (FNDDS cooked white rice) |
| yogurt_raita | 139 "Yogurt" | 71 | **46** | 61 / 78 (whole-milk yogurt) |
| lassi | 129 "Butter milk / Lassi" | 31 | 16 (not used) | **43 (FNDDS buttermilk), used as proxy** |

**Raw / cooked audit:** all 22 Pakistan-table rows used are in the state the food is eaten in.
**No mismatch.**

**Decided 2026-11-22:**
- **Lassi:** switched to USDA FNDDS "Buttermilk" (43 kcal), `is_proxy = true`. The Pakistani
  row's 0.6 g carbohydrate isn't plausible for a milk drink; it is documented only. "Sweet
  lassi" will be added as a separate food from a team recipe.
- **Yogurt:** keeps the Pakistani measured value (46 kcal), with `uncertain_fields = kcal`.
  Local dahi may be lower-fat than USDA whole-milk yogurt (fat 1.2 g vs 3.3–4.5 g).

## 4. Proxies (14, `is_proxy = true`): replaced by team recipes when they land

| Food | Proxy used |
|---|---|
| nihari, paya | USDA FNDDS "Beef curry" |
| chicken_karahi, qorma | PK FCT analysed "Chicken curry" |
| daal_chana, daal_mash | PK FCT analysed "Daal masoor curry" |
| seekh_kabab | PK FCT analysed "Kofta" |
| **chapli_kabab** (new) | **USDA FNDDS "Beef, ground, patty"**. The printed PK value is implausible (section 5) |
| aloo_gobi | USDA "Vegetable curry" |
| saag | USDA "Channa saag" |
| chana_chaat | PK FCT "Chickpea cooked" |
| salad | PK FCT "Lettuce (salad)" |
| tea | USDA "Tea, hot, with milk" |
| **lassi** (new) | **USDA FNDDS "Buttermilk"** (section 3) |

**Missing: gulab jamun.** The app shows "pick or type" until the team recipe exists.

## 5. Plausibility check (new) and implausible printed values

**Check:** each food's protein, fat, carbs, fibre and kcal must fall within screening ranges
for its group ([plausibility_ranges.csv](../nutrition/plausibility_ranges.csv); deliberately
wide, to catch errors, not variety). In addition, protein + fat + carbs + fibre must be
≤ 100 g, and the energy check (section 6) must pass.

**Result: all 62 food_items pass.** Every Pakistan-table row used as a source was also screened
as printed. **4 fail, and none is used in the app data:**

| Printed row | Fails | Replaced in food_items by |
|---|---|---|
| Chapal kabab (analysed dish 8): 134 kcal, **protein 5.0 g**, 74% moisture | protein < 10 (kabab) | USDA beef patty, **marked proxy** |
| Suji halwa (analysed dish 14): **crude fibre 12.0 g** | fibre > 5 (sweet) | **0.83 g**, recomputed from the book's own recipe (Appendix-14), **marked uncertain** (`uncertain_fields = fiber`) |
| "Wheat bread / Nan" (row 18): 10.9% moisture, **carbs 75.5 g** | carbs > 65 (bread) | USDA FNDDS naan (as before) |
| "Pea garden raw" (row 40): **336 kcal, protein 23.1 g, carbs 58.2 g** (dry peas) | all (vegetable) | New food **green_peas** = USDA raw green peas (81 kcal) |

**How suji halwa's fibre was recomputed** ([phase1_recipe_fixes.csv](evidence/phase1_recipe_fixes.csv)):
1. Recipe: semolina 150 g, ghee 100 g, sugar 120 g, cardamom 4 g, water 500 ml.
2. Dietary fibre from USDA semolina + cardamom = 6.97 g.
3. Cooked weight from a fat balance: recipe fat ÷ measured fat 12.0 g/100 g = **844 g**,
   which is consistent with 874 g of raw ingredients + water.
4. Fibre = 6.97 ÷ 844 × 100 = **0.83 g per 100 g**.

## 6. Energy check (all 62)

**60 pass, 2 flagged** (plain rice, yogurt). The flagged ones are the gross-vs-macro differences in section 3, now
resolved by the energy policy.

**USDA foods:** the estimate uses carbs − fibre, because USDA carbohydrate includes fibre.

## 7. Cross-check against a second source (difference % only)

| Food type | Compared with | n | Median kcal difference |
|---|---|---|---|
| Raw / simple foods | USDA | 18 | **7.2%** |
| Raw / simple foods | IFCT (fruit) | 6 | 13.5% (varieties) |
| Cooked dishes | USDA | 14 | **21.5%** (different recipes) |

Raw foods agree. Cooked Pakistani and US dishes share names, not recipes:

| Dish | Pakistan FCT | USDA |
|---|---|---|
| Biryani | 194 kcal | 104 kcal |
| Chicken curry | 162 | 107 |
| Puri | 294 | 409 |

## 8. Pakistan FCT OCR quality

- **Rows:** 198 of 198 read.
- **20-row manual spot-check:** 138 of 140 values correct. Both errors were in auto-cleaned
  cells, which are now hand-verified.
- **17 analysed dishes:** transcribed by hand from the page images.

Details: [evidence/pkfct_spotcheck.md](evidence/pkfct_spotcheck.md).

## 9. Servings, variants and the new app columns

**Servings:** 78 rows, each with its source (USDA household measures, or PENDING team B2).
- **`serving_is_default = true` for all 62 foods for now:** no default serving comes from our
  own weighed data yet, so the app should show lower confidence for any serving-based
  estimate. It turns false per food when the team's B2 weighed servings land.
- **9 foods have no default serving at all:** suji halwa, chapli / seekh / shami kabab, sajji,
  kheer, jalebi, gajar halwa, orange.

**`is_proxy`:** true for the 14 foods in section 4.

**`uncertain_fields`:** `fiber` for suji halwa, `kcal` for yogurt.

**Variants:**
- **Cooking method** (sourced): grilled / fried chicken, egg fried with oil / without fat.
- **Oil level:** on 21 oily dishes, status `pending_A5` (no factors invented).

## 10. Limitations

- **Crude fibre under-reports fibre** for the 22 foods that keep it: the Pakistani analysed
  dishes (biryani, pulao, haleem, kheer, sajji…), plus jalebi and orange. Crude fibre misses
  most of the soluble and some insoluble fibre, so real dietary fibre is typically higher.
  These rows are marked `fiber_method = crude fibre (PK FCT)`.
- **Yogurt kcal is uncertain:** local dahi may be lower-fat than USDA whole-milk yogurt.
- **Proxies (14) can be far off** for dishes cooked with much more oil (nihari, karahi,
  qorma) until the team recipes replace them.
- **Gross vs metabolisable energy:** the recalculation assumes the book's protein, fat and
  carbohydrate are correct. They passed the 20-row spot-check.
- **One recipe for every household:** home vs restaurant variation is not modelled yet (oil
  levels pending A5).
- **The plausibility ranges are screening bounds** set by us, not reference values. They catch
  gross errors, not small ones.

## 11. Team inputs: arriving this week (Phase 2 does not wait for them)

When files land in `team_inputs/`, I will:
1. re-run `build_food_items.py`;
2. dry-run the seed script (`seed_food_items.py` without `--apply`);
3. update this report.

| Input | Effect |
|---|---|
| Recipes (home + restaurant oil, links) for the 12 recipe proxies, gulab jamun and chapli kabab | Proxies → measured; gulab jamun gets values; oil-level factors |
| Weighed servings: plate / bowl / glass, rice, curry, daal, kabab, kheer + the 9 foods without a default | Defaults → our own data (`serving_is_default` → false) |
