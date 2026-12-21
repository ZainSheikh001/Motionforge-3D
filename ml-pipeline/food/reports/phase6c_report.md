# Checkpoint 6c: meal plans (+ two 6b fixes)

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-29 · **Plan:** [docs/nutrition_v2_plan.md](../../../docs/nutrition_v2_plan.md)
(MVP, checkpoint 6c) · **Before:** [phase6b_report.md](phase6b_report.md)

## 1. Summary

| Item | Result |
|---|---|
| **Fix 1: plateau at the limit** | When weight is flat but the target is already at the 500 kcal limit (or BMR), the review **keeps the plan** (no calorie change) and offers two checks: "Is your activity level still right? Check your targets" (link) and "Tip: log every meal and snack for a week; small extras add up". Neutral wording, no "limit reached" (tests: pure + API) |
| Related fix | A **pending** per-exercise suggestion from before a user had levels no longer blocks the weekly review. It is replaced: marked expired, with a logged reason. Only an **approved** change counts as "this week's change" (tested) |
| **Fix 2: demo** | Demo is nutrition-ON and **Guided**, shows **"Level: Start"** in My Plan, and has a weekly review suggestion **waiting**: "Level up: Start → Build". Demo data only (section 6) |
| **Template library** | **60 templates** (39 South Asian, 21 Global basics), built only from `food_items` (portions only, nutrition computed); tagged by cuisine, meal type, diet and allergens. **Full list in section 8** |
| **Plans follow the user's choices** | Only the chosen cuisines that have a pack, plus Global basics; diet rules; allergies incl. free text (name, alias, ingredient words; unsure → excluded). Nothing guessed from country or language |
| **Fallback** | Cuisine without a pack → Global basics + "Showing global basics until your cuisine is added." Never an empty plan or another cuisine's dishes |
| **Features** | Daily plan (split 25 / 35 / 10 / 30, changeable) · What should I eat? · Swap (3 options, labels, whole pieces, rebalancing, Don't suggest again) · I ate something else (log → re-plan) · Log this |
| **Safety / settings** | Hide calories (protein and meals only) · pregnancy → meal ideas without targets · no gram advice before workouts · nutrition-ON users only, behind `FEATURES.mealPlans` |
| **Tests** | Backend **447 / 447**, frontend **292 / 292**, QA 439 / 443 (the same 4 known D-4 failures), build OK |

## 2. How a plan is made (`app/meals/rules.py`, `planner.py`, `service.py`)

**Allowed meals:**
- **Cuisine:** the user's chosen cuisines that have a pack, plus Global basics.
- **Diet** (recipe assumptions in `catalog.FOOD_ATTR`, **design choices**):
  - halal = no pork / alcohol in the recipe (the app can't check how meat was slaughtered);
  - vegetarian = no meat, poultry, fish or egg (lacto-vegetarian);
  - no beef = no beef, no unspecified red meat, no unknown meat;
  - no pork.
- **Allergies:**
  - a set-up chip maps to an allergen tag (peanut, tree nut, milk, egg, gluten, soy, fish, shellfish, sesame);
  - free text is matched as whole words, singular / plural, against each food's id, name, aliases and ingredient
    words;
  - when a free-text allergy matches **nothing** in the food table, it can't be checked, so only simple foods
    (fruit, egg, milk, bread, rice, salad, peas) are offered and the user is told.
- **"Don't suggest again"** removes a meal for good.

**Planning** (all **design choices**, unit-tested):
- **Split:** breakfast 25 % · lunch 35 % · snack 10 % · dinner 30 % of the day's targets (changeable:
  `preferences.meal_split`).
- **Portions:** 0.75–1.5 × the template. Countable foods (roti, naan, eggs, kababs, fruit, samosa) come in whole
  pieces; drinks keep their cup.
- **Score:** closeness in kcal and protein (weight 3), carbs and fat (1), relative to the slot's share; +0.6 if eaten
  in the last 2 days; −0.15 per past pick (max 3). No meal twice in a day.
- **Rebalancing:** open slots share what is left of the day (targets − meals logged − meals chosen), in proportion
  to their split, never below 0.
- **Never an empty slot:** if no meal of a slot's type fits the user's rules, their allowed lighter options are
  offered, labelled "a lighter option (nothing else fits your choices)".
- **No targets** (pregnancy, missing profile): meal ideas at the usual portions.
- **Stability:** today's choices are kept (`meal_plans`).

**"I ate something else":** opens Log meal with that meal type preset. After saving, the slot is "Logged" and the
other open meals re-plan around it.

**"Log this":** the planned meal is saved for its slot through the meal outbox (works offline), with nutrition from
the food table like any logged meal.

## 3. Supabase

- **Backup before migration 022:** `D:\MotionForge-backups\2026-11-28T232218Z` (23 tables, 2,116 rows),
  restore-tested (every table matched). Then I asked, and you approved.
- **022 applied and verified:**
  - existing preferences, the XP ledger (201 events, 20,310), users (33), sessions (140) and meals (42) are
    identical before and after (checksums);
  - new: `meal_plans` and `template_feedback` (row-level security + owner policies), `user_preferences.meal_split`,
    and the cuisine choice widened.
- **The templates are code** (`app/meals/catalog.py`), not a table, so the library is reviewed in Git.

## 4. Screenshots

The demo shots (00, 09) are from the **live** app (backend connected to Supabase, demo account). The rest are from a
**local** throwaway database. All are in `ml-pipeline/food/data/processed/phase6c/screenshots/` (not committed).

| # | Screen |
|---|---|
| 00, 00b | **Demo** My Plan: "Level: Start · 3 sessions a week · 2 sets"; weekly review "Level up: Start → Build (4 sessions a week)?" **waiting** (Approve / Not now) |
| 01 | **Two users side by side:** South Asian + halal (cholay with roti · palak paneer with roti · pakoras and chai · rice, omelette and salad) vs Global basics only + vegetarian (milk, banana and toast · rice, peas, yoghurt and salad · dates and milk · toast, yoghurt and a banana) |
| 03 | **Swap** lunch: 3 options (paya with naan "−96 kcal" · cholay with rice "−8 g protein" · aloo gosht with roti "−118 kcal"), each with Choose / Don't suggest again |
| 04 | **What should I eat?** For breakfast, "95 g protein · 2332 kcal left": best fit + 2 options |
| 05, 06, 07 | **I ate something else:** before → Log meal with Lunch preset → after: lunch "Logged" (a 1164 kcal biryani), the snack (→ kheer) and dinner (→ aloo gobi) re-planned smaller |
| 08 | **Fallback:** Middle Eastern only → "Showing global basics until your cuisine is added." with a full Global-basics plan |
| 09 | **Demo's meal plan** today (South Asian + Global basics, halal) |
| 10, 10b | **Hide calories:** plan and Swap show protein and meals only (no "kcal" on the page; checked) |

**Fixed during the run:** the choices line read "South Asian, Global basics (+ Global basics)".

## 5. Engine freeze and changed files

**Untouched:** the engine, validators, rep counting, scoring, XP rules, sessions, the onboarding steps and the food
table (checked against the diff).

**New files:**
- backend: `migrations/022_meal_plans.sql`, `app/meals/{__init__,catalog,rules,planner,models,service,router}.py`,
  `tests/test_phase6c.py`;
- frontend: `pages/nutrition/MealPlanPage.jsx`, `services/mealPlanService.js`, `utils/nutrition/mealPlan.js`,
  `tests/phase6c.test.mjs`.

**Changed files:**

| File | Change |
|---|---|
| `app/coach/weekly.py`, `weekly_service.py` | Fix 1 tips; a pending suggestion doesn't block |
| `app/main.py` | mounts meal-plan |
| `app/preferences/{models,router,service}.py` | `meal_split`; the widened cuisine choice |
| `app/users/export.py` | `meal_plans`, `template_feedback` |
| `tests/test_phase6b.py` | Fix 1 + pending tests |
| `src/App.jsx` | `/nutrition/plan` |
| `src/utils/features.js` | `mealPlans` flag |
| `src/services/api.js` | 5 calls |
| `src/components/coach/WeeklyReviewCard.jsx` | tips |
| `src/pages/nutrition/LogMealPage.jsx` | `?slot=` preset and back to the plan |
| `src/pages/nutrition/NutritionPage.jsx` | Meal plan button |
| `src/pages/nutrition/NutritionSetupPage.jsx`, `src/utils/nutrition/setup.js` | more cuisines, with a note on packs |
| `tests/phase6a.test.mjs`, `tests/retestOct15.test.mjs`, `tests/qa/unit/core_utils.test.mjs` | flags and cuisines |
| `docs/phase5-manual-test-checklist.md` | section J |

## 6. Demo account (DEMO DATA, Supabase)

All through the live API, signed in as the demo; nothing else touched:
- nutrition ON, Guided, South Asian + Global basics, halal;
- plan days 4 → **3**, so the level reads **Start** (from plan days);
- the weekly review ran → "**Level up: Start → Build**", waiting;
- the old pending per-exercise suggestion (squats +2 reps, from Phase 5) was replaced by it (expired, with a logged
  reason);
- **today's meal plan** created.

**Timing:** the level-up rests on the last 2 weeks of sample workouts. If the demo is opened from Tuesday onward
without new workouts, next week's review will see fewer sessions and say so (e.g. "simplify").

## 7. Limitations

- **Diet and allergen tags are recipe assumptions** about how each dish is usually made. Where it varies, the dish is
  tagged "may contain" and excluded. Halal can't verify how meat was slaughtered.
- **The library is small (60).** Long runs of the same diet / allergy mix will repeat; Global basics vegetarian
  mains are few.
- **A free-text allergy the food table doesn't know** limits the plan to simple foods.
- **Portions are estimates** from the food table, like every logged meal.

## 8. Full template list (60)

Nutrition at the template's base portion, computed from `food_items`. "Diet rules it fits" uses the tags above;
"contains / may contain" lists allergens and meat types.

| # | Template | Cuisine | Meal | Foods (portion) | kcal | Protein g | Carbs g | Fat g | Diet rules it fits | Contains / may contain |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Paratha, omelette and chai (`sa_paratha_omelette_chai`) | South Asian | Breakfast | paratha 1 pc, omelette 110 g, tea 240 g | 673 | 26 | 52 | 40 | halal, no_beef, no_pork | egg, gluten, milk |
| 2 | Halwa puri with cholay (`sa_halwa_puri`) | South Asian | Breakfast | puri 2 pc, chana masala 150 g, halwa suji 80 g | 810 | 21 | 112 | 30 | halal, vegetarian, no_beef, no_pork | gluten, milk, tree_nut |
| 3 | Roti, fried egg and chai (`sa_roti_egg_chai`) | South Asian | Breakfast | roti 1 pc, fried egg 1 pc, tea 240 g | 484 | 20 | 61 | 18 | halal, no_beef, no_pork | egg, gluten, milk |
| 4 | Paratha with dahi (`sa_paratha_raita`) | South Asian | Breakfast | paratha 1 pc, yogurt raita 150 g | 342 | 11 | 36 | 17 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 5 | Paratha and lassi (`sa_lassi_paratha`) | South Asian | Breakfast | paratha 1 pc, lassi 237 g | 454 | 12 | 50 | 23 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 6 | Boiled eggs, bread and chai (`sa_anda_bread_chai`) | South Asian | Breakfast | boiled egg 2 pc, white bread 2 pc, tea 240 g | 499 | 25 | 55 | 20 | halal, no_beef, no_pork | egg, gluten, milk, sesame, soy |
| 7 | Cholay with roti (`sa_cholay_roti`) | South Asian | Breakfast | chana masala 185 g, roti 1 pc | 579 | 22 | 84 | 18 | halal, vegetarian, no_beef, no_pork | gluten |
| 8 | Omelette, roti and chai (`sa_omelette_roti_chai`) | South Asian | Breakfast | omelette 110 g, roti 1 pc, tea 240 g | 589 | 26 | 62 | 26 | halal, no_beef, no_pork | egg, gluten, milk |
| 9 | Chicken biryani with raita and salad (`sa_biryani_raita`) | South Asian | Lunch / dinner | chicken biryani 300 g, yogurt raita 100 g, salad 35 g | 635 | 31 | 78 | 21 | halal, no_beef, no_pork | milk, tree_nut, meat: chicken |
| 10 | Pulao with raita and salad (`sa_pulao_raita`) | South Asian | Lunch / dinner | pulao 280 g, yogurt raita 100 g, salad 35 g | 546 | 35 | 60 | 18 | halal, no_pork | milk, meat: unknown |
| 11 | Daal chana with roti and salad (`sa_daal_chana_roti`) | South Asian | Lunch / dinner | daal chana 220 g, roti 2 pc, salad 35 g | 648 | 23 | 108 | 14 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 12 | Daal mash with roti (`sa_daal_mash_roti`) | South Asian | Lunch / dinner | daal mash 220 g, roti 2 pc | 658 | 24 | 102 | 18 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 13 | Daal masoor with rice and salad (`sa_daal_masoor_rice`) | South Asian | Lunch / dinner | daal masoor 220 g, plain rice 200 g, salad 35 g | 480 | 18 | 87 | 6 | halal, vegetarian, no_beef, no_pork | none |
| 14 | Lobia / rajma with rice (`sa_kalool_rice`) | South Asian | Lunch / dinner | kalool 220 g, plain rice 200 g | 618 | 32 | 111 | 4 | halal, vegetarian, no_beef, no_pork | none |
| 15 | Cholay with rice (`sa_cholay_rice`) | South Asian | Lunch / dinner | chana masala 185 g, plain rice 200 g | 652 | 22 | 105 | 17 | halal, vegetarian, no_beef, no_pork | none |
| 16 | Aloo gobi with roti and raita (`sa_aloo_gobi_roti`) | South Asian | Lunch / dinner | aloo gobi 150 g, roti 2 pc, yogurt raita 100 g | 556 | 19 | 93 | 12 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 17 | Saag with roti (`sa_saag_roti`) | South Asian | Lunch / dinner | saag 150 g, roti 2 pc | 484 | 15 | 82 | 11 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 18 | Palak paneer with roti (`sa_palak_paneer_roti`) | South Asian | Lunch / dinner | palak paneer 200 g, roti 2 pc | 580 | 24 | 83 | 17 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 19 | Chicken karahi with naan and salad (`sa_karahi_naan`) | South Asian | Lunch / dinner | chicken karahi 240 g, naan 1 pc, salad 35 g | 1051 | 51 | 97 | 51 | halal, no_beef, no_pork | egg, gluten, milk, sesame, meat: chicken |
| 20 | Chicken karahi with roti and salad (`sa_karahi_roti`) | South Asian | Lunch / dinner | chicken karahi 240 g, roti 2 pc, salad 35 g | 879 | 44 | 83 | 41 | halal, no_beef, no_pork | gluten, meat: chicken |
| 21 | Chicken qorma with naan (`sa_qorma_naan`) | South Asian | Lunch / dinner | qorma 200 g, naan 1 pc | 1051 | 39 | 95 | 58 | halal, no_beef, no_pork | egg, gluten, milk, sesame, tree_nut, meat: chicken |
| 22 | Nihari with naan (`sa_nihari_naan`) | South Asian | Lunch / dinner | nihari 240 g, naan 1 pc | 958 | 44 | 96 | 44 | halal, no_pork | egg, gluten, milk, sesame, meat: beef |
| 23 | Haleem with naan (`sa_haleem_naan`) | South Asian | Lunch / dinner | haleem 240 g, naan 1 pc | 920 | 44 | 145 | 18 | halal, no_pork | egg, gluten, milk, sesame, meat: red |
| 24 | Aloo gosht with roti (`sa_alu_gosht_roti`) | South Asian | Lunch / dinner | alu gosht 240 g, roti 2 pc | 666 | 30 | 106 | 12 | halal, no_pork | gluten, meat: red |
| 25 | Kofta curry with roti (`sa_kofta_roti`) | South Asian | Lunch / dinner | kofta 240 g, roti 2 pc | 733 | 46 | 109 | 12 | halal, no_pork | egg, gluten, meat: red |
| 26 | Paya with naan (`sa_paya_naan`) | South Asian | Lunch / dinner | paya 240 g, naan 1 pc | 822 | 38 | 105 | 29 | halal, no_pork | egg, gluten, milk, sesame, meat: red |
| 27 | Seekh kabab with naan, raita and salad (`sa_seekh_kabab_naan`) | South Asian | Lunch / dinner | seekh kabab 3 pc, naan 1 pc, yogurt raita 100 g, salad 35 g | 876 | 48 | 123 | 22 | halal, no_pork | egg, gluten, milk, sesame, meat: red |
| 28 | Chapli kabab with naan and salad (`sa_chapli_kabab_naan`) | South Asian | Lunch / dinner | chapli kabab 1 pc, naan 1 pc, salad 35 g | 865 | 49 | 91 | 34 | halal, no_pork | egg, gluten, milk, sesame, meat: beef |
| 29 | Shami kabab with roti and raita (`sa_shami_kabab_roti`) | South Asian | Lunch / dinner | shami kabab 2 pc, roti 2 pc, yogurt raita 100 g | 609 | 31 | 102 | 8 | halal, no_pork | egg, gluten, milk, meat: red |
| 30 | Sajji with rice and salad (`sa_sajji_rice`) | South Asian | Lunch / dinner | sajji 1 pc, plain rice 150 g, salad 35 g | 391 | 29 | 47 | 10 | halal, no_beef, no_pork | meat: chicken |
| 31 | Fried fish with roti and salad (`sa_fish_roti`) | South Asian | Lunch / dinner | fried fish 2 pc, roti 1 pc, salad 35 g | 610 | 50 | 42 | 27 | halal, no_beef, no_pork | egg, fish, gluten, meat: fish |
| 32 | Chicken tikka with roti and raita (`sa_tikka_roti_raita`) | South Asian | Lunch / dinner | grilled chicken 1 pc, roti 2 pc, yogurt raita 100 g | 617 | 53 | 80 | 8 | halal, no_beef, no_pork | gluten, milk, meat: chicken |
| 33 | Samosa and chai (`sa_samosa_chai`) | South Asian | Snack | samosa 1 pc, tea 240 g | 421 | 11 | 48 | 20 | halal, no_pork | gluten, milk, meat: unknown |
| 34 | Pakoras and chai (`sa_pakora_chai`) | South Asian | Snack | pakora 100 g, tea 240 g | 314 | 12 | 40 | 12 | halal, vegetarian, no_beef, no_pork | gluten, milk |
| 35 | Chana chaat (`sa_chana_chaat`) | South Asian | Snack | chana chaat 185 g | 174 | 6 | 35 | 2 | halal, vegetarian, no_beef, no_pork | milk |
| 36 | Kahwa with dates (`sa_kahwa_dates`) | South Asian | Snack | peshawari kahwa 240 g, dates 3 pc | 73 | 1 | 16 | 0 | halal, vegetarian, no_beef, no_pork | tree_nut |
| 37 | A glass of lassi (`sa_lassi`) | South Asian | Snack | lassi 237 g | 181 | 6 | 22 | 8 | halal, vegetarian, no_beef, no_pork | milk |
| 38 | A small bowl of kheer (`sa_kheer`) | South Asian | Snack | kheer 125 g | 140 | 4 | 23 | 3 | halal, vegetarian, no_beef, no_pork | milk, tree_nut |
| 39 | Guava and chai (`sa_guava_chai`) | South Asian | Snack | guava 2 pc, tea 240 g | 277 | 8 | 40 | 8 | halal, vegetarian, no_beef, no_pork | milk |
| 40 | Boiled eggs, toast and milk (`gb_eggs_toast_milk`) | Global basics | Breakfast | boiled egg 2 pc, white bread 2 pc, milk 244 g | 474 | 26 | 43 | 22 | halal, no_beef, no_pork | egg, gluten, milk, sesame, soy |
| 41 | Omelette, toast and an orange (`gb_omelette_toast_orange`) | Global basics | Breakfast | omelette 110 g, white bread 2 pc, orange 1 pc | 434 | 19 | 47 | 18 | halal, no_beef, no_pork | egg, gluten, milk, sesame, soy |
| 42 | Milk, banana and toast (`gb_milk_banana_toast`) | Global basics | Breakfast | milk 244 g, banana 1 pc, white bread 1 pc | 370 | 12 | 56 | 10 | halal, vegetarian, no_beef, no_pork | gluten, milk, sesame, soy |
| 43 | Fried eggs, toast and an apple (`gb_egg_toast_apple`) | Global basics | Breakfast | fried egg 2 pc, white bread 2 pc, apple 1 pc | 485 | 18 | 60 | 19 | halal, no_beef, no_pork | egg, gluten, milk, sesame, soy |
| 44 | Yoghurt, banana and toast (`gb_yogurt_banana_toast`) | Global basics | Breakfast | yogurt raita 200 g, banana 1 pc, white bread 1 pc | 298 | 11 | 56 | 3 | halal, vegetarian, no_beef, no_pork | gluten, milk, sesame, soy |
| 45 | Grilled chicken, rice and salad (`gb_chicken_rice_salad`) | Global basics | Lunch / dinner | grilled chicken 1 pc, plain rice 200 g, salad 70 g | 470 | 43 | 61 | 5 | halal, no_beef, no_pork | milk, meat: chicken |
| 46 | Sandwich and an apple (`gb_sandwich_apple`) | Global basics | Lunch / dinner | sandwich 1 pc, apple 1 pc | 413 | 20 | 58 | 10 | none | egg, gluten, milk, meat: unknown |
| 47 | Rice, omelette and salad (`gb_rice_omelette_salad`) | Global basics | Lunch / dinner | plain rice 200 g, omelette 110 g, salad 35 g | 480 | 19 | 60 | 18 | halal, no_beef, no_pork | egg, milk |
| 48 | Burger and salad (`gb_burger_salad`) | Global basics | Lunch / dinner | burger 1 pc, salad 70 g | 432 | 26 | 34 | 21 | halal, no_pork | egg, gluten, milk, sesame, meat: unknown |
| 49 | Two slices of pizza and salad (`gb_pizza_salad`) | Global basics | Lunch / dinner | pizza 2 pc, salad 70 g | 472 | 20 | 61 | 17 | none | gluten, milk, meat: unknown |
| 50 | Fried fish, rice and salad (`gb_fish_rice_salad`) | Global basics | Lunch / dinner | fried fish 2 pc, plain rice 150 g, salad 35 g | 618 | 48 | 48 | 26 | halal, no_beef, no_pork | egg, fish, gluten, meat: fish |
| 51 | Rice, peas, yoghurt and salad (`gb_veg_rice_bowl`) | Global basics | Lunch / dinner | plain rice 200 g, green peas 145 g, yogurt raita 150 g, salad 35 g | 456 | 20 | 88 | 3 | halal, vegetarian, no_beef, no_pork | milk |
| 52 | Toast, yoghurt and a banana (`gb_bread_yogurt_fruit`) | Global basics | Lunch / dinner | white bread 2 pc, yogurt raita 245 g, banana 1 pc | 394 | 15 | 73 | 4 | halal, vegetarian, no_beef, no_pork | gluten, milk, sesame, soy |
| 53 | Grilled chicken, toast and salad (`gb_chicken_bread_salad`) | Global basics | Lunch / dinner | grilled chicken 1 pc, white bread 2 pc, salad 70 g | 358 | 42 | 34 | 5 | halal, no_beef, no_pork | gluten, milk, sesame, soy, meat: chicken |
| 54 | An apple (`gb_apple`) | Global basics | Snack | apple 1 pc | 124 | 1 | 28 | 1 | halal, vegetarian, no_beef, no_pork | none |
| 55 | A banana (`gb_banana`) | Global basics | Snack | banana 1 pc | 131 | 2 | 30 | 0 | halal, vegetarian, no_beef, no_pork | none |
| 56 | An orange (`gb_orange`) | Global basics | Snack | orange 1 pc | 72 | 1 | 15 | 0 | halal, vegetarian, no_beef, no_pork | none |
| 57 | Mango with yoghurt (`gb_mango_yogurt`) | Global basics | Snack | mango 1 pc, yogurt raita 150 g | 214 | 7 | 40 | 2 | halal, vegetarian, no_beef, no_pork | milk |
| 58 | Two boiled eggs (`gb_boiled_eggs`) | Global basics | Snack | boiled egg 2 pc | 160 | 13 | 1 | 12 | halal, no_beef, no_pork | egg |
| 59 | A glass of milk (`gb_milk`) | Global basics | Snack | milk 244 g | 164 | 8 | 11 | 10 | halal, vegetarian, no_beef, no_pork | milk |
| 60 | Dates and milk (`gb_dates_milk`) | Global basics | Snack | dates 3 pc, milk 244 g | 234 | 9 | 28 | 10 | halal, vegetarian, no_beef, no_pork | milk |

## 9. Tests (final run, 2026-11-29)

| Suite | Result |
|---|---|
| Backend `pytest` | **449 / 449** after the data check (447 at 6c + 2 oversize tests). New `test_phase6c.py` 20: library only from food_items, tagged, no nutrition typed in; diet rules (unsure meat excluded); free-text allergy matching (whole words, plurals); **a South Asian + halal user and a Global-only + vegetarian user get different plans with no forbidden foods**; **an unsupported cuisine gets Global basics + the message**; **allergies (chips, free text, "Mango", "almonds") never in the plan, Swap or What should I eat**; an unmatched allergy limits to simple foods; no empty slot (lighter option); **Swap gives 3 options that follow every rule**, whole pieces, scale limits, choose keeps + rebalances; Don't suggest again; **the day near its targets (±15 %) and I ate something else re-plans within the limits**; What should I eat; pregnancy (no targets); hide calories (no kcal labels); layer off; split validation and export. Plus Fix 1: `test_phase6b.py` 24 (plateau checks pure + API; a pending suggestion doesn't block) |
| Frontend `npm test` | **293 / 293** after the data check (292 at 6c + the food-note labels test) (new `phase6c.test.mjs` 4: a planned meal → a normal meal record with table nutrients, item text, day numbers, cuisine packs) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures as before (QA D-4); engine regression unchanged |
| Build | OK |
| Manual | [docs/phase5-manual-test-checklist.md](../../../docs/phase5-manual-test-checklist.md), section J (J1–J15) |

## 10. Data check (after the 6c approval, 2026-11-29)

**No `food_items` value was changed**, locally or on Supabase. Two sourced values that can differ from what people
actually eat now carry a label on the meal plan (`FOOD_NOTES` in `src/utils/nutrition/mealPlan.js`).

### Tea (doodh patti), row `tea` (migration 017)
- **Value:** 78.7 kcal, 3.0 g protein, 9.8 g carbs, 3.1 g fat per 100 g; 1 cup = 240 g → **~189 kcal a cup**.
- **Source:** the recipe method, median of 2 published recipes (`nutrition/recipes.csv`):
  - [Masala TV](https://masala.tv/doodh-patti-chai): "Milk 2 cups", "Sugar 2 tbsp";
  - [The Spice Mess](https://thespicemess.com/wprm_print/doodh-patti-chai-karak-chai): "3 cups Milk", "1/2 cup
    water", "2 tablespoon Sugar", "3-4 tablespoon sweetened condensed milk".
- **Why it is above the ~100–150 kcal you'd expect:** both recipes are almost all milk, and the 240 g cup is a US cup.
  A cup made half with water, or a 150 ml cup, is lighter.
- **Decision:** kept (sourced) and labelled: "Chai is counted as all-milk doodh patti with sugar (2 published
  recipes): about 190 kcal a 240 g cup. Chai made with water, or a smaller cup, has less."
- **If wanted later:** replacing it with a sourced lighter recipe is a `food_items` change, so a Supabase backup and
  your approval come first.

### Pakora, row `pakora`
- **Value:** 125 kcal, 4.9 g protein, 16.2 g carbs, 4.8 g fat per 100 g; **12 g a piece** → ~15 kcal a pakora.
- **Source:** USDA FNDDS fdcId 2710066 "Pakora", portion "1 pakora" = 12 g.
- **Assessment:** this is a small, light pakora. Street pakoras are larger and deep-fried.
- **Decision:** kept (USDA) and labelled: "Pakoras use the USDA value (about 15 kcal for a 12 g pakora). Larger,
  deep-fried street pakoras have more."

### Per-piece weights: all sensible

Each weight was checked against a sensible range for that kind of item (a DESIGN CHOICE for this check, e.g. flatbreads
30–200 g, fruit 5–250 g, kababs 40–150 g). Every weight comes from its row's own portion source. The per-100 g values
themselves already passed `nutrition/plausibility_ranges.csv` (the `pass` column of migration 017).

| Item | Weight per piece |
|---|---|
| Roti | 68 g |
| Naan | 177 g (near the top of its range) |
| Paratha | 70 g |
| Puri | 36 g |
| Samosa | 75 g |
| Pakora | 12 g |
| Chapli kabab | 113 g |
| Seekh kabab | 61.4 g |
| Shami kabab | 69.5 g |
| Grilled chicken | 120 g |
| Sajji | 140 g |
| Fried fish | 90 g |
| Eggs | 55 g / 50 g |
| Banana | 126 g |
| Apple | 200 g |
| Mango | 210 g |
| Guava | 55 g |
| Orange | 154 g |
| Dates | 7.1 g |
| Bread | 28 g a slice |
| Gulab jamun | 55 g |
| Jalebi | 42.5 g |
| Burger | 145 g |
| Pizza | 86 g a slice |
| Sandwich | 130 g |

Nothing is outside its range.

### Template kcal outside the design ranges

Ranges used for this check (DESIGN CHOICE, at 1× portions): breakfast 250–700, lunch / dinner 350–900, snack
80–350 kcal.

| # | Template | kcal |
|---|---|---|
| 2 | Halwa puri with cholay | 810 |
| 19 | Chicken karahi with naan and salad | 1051 |
| 21 | Chicken qorma with naan | 1051 |
| 22 | Nihari with naan | 958 |
| 33 | Samosa and chai | 421 |

These are real, common meals, so they were kept. A new rule makes sure they never get pushed into a target that is
too small.

### New rule: big meals are never forced into a smaller target (`planner.py`)
- **`OVERSIZE = 1.15` (DESIGN CHOICE):** a meal is offered for a slot only if its **smallest** portion (0.75×) is at
  most 115 % of that slot's kcal target.
- **Example:** karahi + naan is 926 kcal at 0.75×, so it is never put into a 600 kcal lunch (limit 690). It can be
  offered for a 950 kcal lunch.
- **Applies everywhere a meal is chosen:** the daily plan, the lighter-option fallback, Swap and What should I eat.
- **Tests:**
  - `test_large_meals_are_never_forced_into_a_smaller_target`: lunch targets 450 / 600 / 750; every offered meal's
    smallest portion ≤ 1.15 × target; the big naan meals are absent at ≤ 600 and can appear at 950; without targets,
    nothing is excluded.
  - `test_small_user_api_never_sees_oversize_meals`: a 70-year-old, 150 cm, 45 kg woman losing weight, through the API.

### Template table
Section 8 lists all 60 templates (#53–#60 are the Global-basics snacks: apple, banana, orange, mango + yoghurt,
2 eggs, milk, dates + milk).
