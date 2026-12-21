# Plain rice, yogurt, lassi: printed vs recalculated vs USDA (Checkpoint 1 follow-up)

**Printed** is the Pakistan FCT 2001 bomb-calorimeter (gross) energy. **Recalculated** is
4P + 4C + 9F + 2·fibre from the same row's measured macros. All values are per 100 g. The
rows were read from extracted_pakistan_fct.csv; plain rice was also checked against the page
image (Phase 0 OCR test, page 13).

| Food | PK FCT row (state) | Moisture | Printed kcal | **Recalculated kcal (used)** | P / F / C (g) | USDA | USDA kcal | USDA P / F / C |
|---|---|---|---|---|---|---|---|---|
| plain_rice | 9 "Rice Polished Boiled" / Chaval: **cooked** | 67.6 % | 163 | **131** | 3.2 / 0.3 / 28.8 | FNDDS 2708408 "Rice, white, cooked, no added fat" | 129 | 2.7 / 0.3 / 28.0 |
| yogurt_raita | 139 "Yogurt" | 83.5 % | 71 | **46** | 3.5 / 1.2 / 5.3 | SR 171284 "Yogurt, plain, whole milk" | 61 | 3.5 / 3.3 / 4.7 |
| | | | | | | FNDDS 2705418 "Yogurt, whole milk, plain" | 78 | 3.8 / 4.5 / 5.6 |
| lassi | 129 "Butter Milk" / Lassi | 93.9 % | 31 | **16** | 0.8 / 1.2 / 0.6 | FNDDS 2705393 "Buttermilk" | 43 | 3.5 / 1.1 / 4.8 |
| | | | | | | SR 170874 "Buttermilk, cultured, lowfat" | 40 | 3.3 / 1.1 / 4.8 |

## Rice: confirmed cooked

Row 9 is "Rice Polished **Boiled**". Row 8, "Rice Polished", is the raw grain (360 kcal,
12.1 % moisture). The moisture of row 9 (67.6 %) matches cooked white rice. With the
recalculation it agrees with USDA cooked rice: **131 vs 129 kcal**.

## Raw / cooked audit of every Pakistan-table row used in food_items

All 22 rows are in the state the food is eaten in:
- **Cooked foods use cooked rows:** rice boiled, chickpea cooked, egg boiled, paratha / puri /
  double roti.
- **Raw foods are eaten raw:** fruit, lettuce.
- **The rest have no cooking state:** milk, yogurt, lassi, cola, sugar, ghee, oil, butter,
  jalebi, dried dates.

**No mismatch found.** The only raw/cooked problem in the book's table is row 40 "Pea garden
raw", which prints dry-pea values. Green peas use USDA raw green peas instead.

## For your decision

- **Yogurt:** the Pakistani row's fat (1.2 g) is like low-fat yogurt; USDA whole-milk yogurt
  has 3.3–4.5 g. Kept as measured, since home dahi varies.
- **Lassi:** the Pakistani row has only 0.6 g carbohydrate, but buttermilk has about 4.8 g
  lactose. The row is either heavily diluted chaas or misread in the book. **Recommendation:**
  switch lassi to USDA FNDDS "Buttermilk" (43 kcal) as a marked proxy until the team's sweet /
  salty lassi recipes arrive. Not changed yet: your call.
