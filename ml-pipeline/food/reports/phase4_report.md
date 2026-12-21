# Phase 4 report: app integration

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-26 · **Status:** Checkpoint 4 (daily targets,
Journey page and Adaptive Coach not started)

## 1. Summary

| Item | Result |
|---|---|
| **Region-merge fix** | Desi test food count: exact 85.7 % → **87.8 %**, within ±1 91.8 % → **98.0 %** (CLIP) / 95.9 % (SigLIP); 64 → 59–60 regions for 52 dishes. Validation not worse |
| **Database** | Migration 016 (food_items, meal_logs, meal_items, nutrition_feedback, nutrition_settings + RLS) and 017 (63-food seed) |
| **Backend** | Meals API: save (idempotent on client_meal_id), list, edit, delete, daily totals, per-day history, feedback, settings |
| **Frontend** | Log Meal page (photo / photo + text / text), food log with daily totals and history, portion settings |
| **Models in the browser** | WebGPU → SigLIP 4-bit, otherwise CLIP 4-bit; self-hosted, one-time download with a progress bar, cached by the PWA |
| **Offline** | Meals saved through the existing outbox; synced once on reconnect (tested in Chrome) |
| **Tests** | Frontend 254/254 (23 new), backend 305/305 (10 new); QA suite 439/443 (the 4 failures exist without these changes) |

## 2. Fix: merge regions of one dish

The detector sometimes splits one dish, or detects the same item twice. After naming each region, the app
merges regions **before** the portion step (`src/utils/nutrition/regionMerge.js`):

1. **Duplicate:** a weaker region with ≥ 70 % of its mask inside a stronger one is the same object, and is
   absorbed by that region only (no chaining). This applies to countable foods too: it's one piece seen
   twice, not two pieces.
2. **Same dish:** same top-1 name **and** a shared border (≥ 20 % of the smaller region's edge) or an
   overlap, with the larger part covering ≥ 5 % of the frame. Two plates that only touch at the rim, and
   small touching pieces, stay separate.
3. **Same group** (e.g. two meat curries) **and** ≥ 50 % mask overlap.

Rules 2 and 3 never merge countable foods (roti, samosa, kabab, egg, fruit). Thresholds were set on the
Roboflow validation split only. The evaluation runs the app's own JavaScript merge code
(`scripts/phase4/merge_eval.mjs`; evidence/phase4_region_merge.json).

| Food count (conf 0.25, browser square 640) | Desi test before | Desi test after (CLIP / SigLIP) | Validation before | Validation after (CLIP / SigLIP) |
|---|---|---|---|---|
| Exact | 85.7 % | **87.8 % / 87.8 %** | 94.4 % | 94.4 % / 94.4 % |
| Within ±1 | 91.8 % | **98.0 % / 95.9 %** | 98.2 % | 97.2 % / 98.2 % |
| Predicted / true items | 64 / 52 | 59 / 60 of 52 | 141 / 137 | 138 / 139 of 137 |

**What's left over-counted on the desi test is mostly real food the test labels skip:** a tea cup, a rice
bowl, a paratha at the edge of the photo. Those are separate foods, so merging them would be wrong. In the
app the user deletes them, and a low-confidence item opens its dish choice.

## 3. Database (Supabase)

- **016_nutrition.sql:**
  - `food_items` holds the nutrition table;
  - `meal_logs` has `client_meal_id` UNIQUE, `local_date` (the user's day, for daily totals) and `mode`;
  - `meal_items` holds food, grams, kcal, protein, carbs, fat, fibre, pieces, size factor, oil level,
    `name_source`, `portion_source` and `confidence`;
  - `nutrition_feedback` holds prediction + top-3 + choice only;
  - `nutrition_settings` holds plate size and coin.
- **Row-level security** on all five tables:
  - user rows are visible to their owner only (`auth.uid()`, on Supabase);
  - `food_items` is read-only for everyone;
  - the FastAPI backend connects directly and scopes every query by the signed-in user.
- **017_food_items_seed.sql:** a copy of the generated seed. A test fails if it drifts from
  `nutrition/food_items_seed.sql`.
- **Applied to Supabase on 2026-11-26** (after the project was restored): 63 foods, RLS on all five
  tables with the owner policies; existing data unchanged (32 users, 119 workout sessions).

## 4. Backend (FastAPI, `app/nutrition/`)

| Endpoint | What |
|---|---|
| `POST /meals` | Save a meal (201); a repeat with the same client_meal_id returns the stored meal (200), never a second one |
| `GET /meals?from&to` | List, newest first |
| `GET /meals/daily?date=` | One local day: meals + totals (kcal, protein, carbs, fat, fibre) |
| `GET /meals/days?from&to` | Per-day totals (history) |
| `GET / PUT / DELETE /meals/{id}` | Read, edit (items replaced), delete. Owner only (404 otherwise) |
| `POST /nutrition/feedback` | Dish confirmed / corrected; idempotent on client_event_id |
| `GET / PUT /nutrition/settings` | Plate size (10–45 cm), coin (Pakistani coins or none) |

- **Every item is checked against food_items.** The server refuses with 422:
  - an unknown food;
  - more than 9.1 kcal per gram;
  - macros heavier than the food;
  - an energy density outside 0.5–1.6× the table value;
  - any unknown field (so no image or mask data can be stored);
  - a body over 32 KB.
- Deleting a user removes their meals (cascade).

## 5. Frontend

**Log Meal page** (`/nutrition/log`, its own lazy chunk):

- **Photo only:**
  1. detect (YOLOv8n-seg);
  2. name each region (top-3);
  3. merge regions of one dish;
  4. portion: countable foods = pieces × piece weight; heaped foods = coin scale if the user set a coin
     and one is found, else the typical serving;
  5. nutrition, shown with **≈**.

  Each item has:
  - the top-3 dish choice (it opens by itself under 50 % confidence), plus a search box;
  - Small / Normal / Large (0.7× / 1× / 1.4×);
  - Less / Normal / More oil for oily groups;
  - editable grams, and pieces for countable foods.
- **Photo + text:**
  - what the user types always wins;
  - a typed food replaces the photo item of the same food, class or **food group** (so a biryani the
    photo called "pulao" isn't counted twice);
  - the photo fills the rest.
- **Text only:**
  - "2 roti, 1 plate biryani, 1 cup chai" is matched against food names, aliases and servings;
  - Roman Urdu numbers work (ek, do, aadha…), as do grams;
  - unknown text is shown as "Not recognised", never guessed.

**Food log** (`/nutrition`):
- the day's totals and meals ("syncing" until the server has them);
- previous / next day;
- the last 14 days;
- delete;
- portion settings (plate size, coin).

**Oil level comes from data, not a guess.** The food table has no measured home vs restaurant values, so
"less / more" scales **fat** by the spread between the published recipes of that food group, and kcal
changes by 9 per gram of fat:

| Group | Less | More |
|---|---|---|
| Meat curry | 0.80 | 1.13 |
| Lentils | 0.88 | 1.12 |
| Vegetable curry | 0.63 | 1.37 |

Rice dishes have no recipe data, so they get no oil choice.

**Models:**
- Self-hosted under `/models`; no CDN.
- `scripts/copy-food-models.mjs` copies them before `npm run dev` / `build` (gitignored, about 175 MB on
  disk). The service worker caches them (CacheFirst, `food-models-v1`).
- **First download:**
  - WebGPU: about 77 MB of models + 22 MB runtime;
  - WASM: about 77 MB + 11 MB.
- The progress bar shows the real total from the start.
- The choice is remembered, so later visits use the cached model.
- The detector's JavaScript decoding matches Ultralytics on 12/12 desi photos: same detections, classes and
  scores, boxes within 0.8 px.

**Feedback:** on save, each photo item sends its prediction (top-1, top-3, confidence, model version) and the
dish the user kept or picked. It goes through its own outbox and **never carries image data**.

## 6. Run in the real app (Chrome, laptop, 2026-11-26)

Vite dev server → FastAPI on a **throwaway local PostgreSQL** with all migrations; never Supabase.
Screenshots: `data/processed/phase4/screenshots/` (not committed: they contain dataset photos).

| Check | Result |
|---|---|
| Model download (fresh browser) | Progress 13 / 77 MB → 66 / 77 → 77 / 77 MB, then analysis |
| Photo: biryani plate (SigLIP, WebGPU) | 1 item, Chicken biryani 95 % sure, 375 g, **≈ 728 kcal**, 533 ms |
| Photo: 3 samosas | 5 regions merged to 4 → **Samosa × 3** (225 g) + a background item ("French fries", 24 % sure, choices opened) |
| Photo + text | Photo said **Pulao**; typing "half plate biryani, 1 cup chai" → Chicken biryani 188 g + Tea 240 g, **≈ 553 kcal** (no double count) |
| Text | "2 roti, 1 bowl daal chana, 1 cup chai, aadha plate pulao, 1 unicorn cake" → 4 foods, **≈ 1082 kcal**, "Not recognised: 1 unicorn cake" |
| Daily summary | App ≈ 2363 kcal, server 2362.5 kcal for the same 3 meals (P 104, C 314, F 76, fibre 14 g) |
| Offline save | Outbox 1 entry, meal marked "syncing", "Saved on this device" |
| Back online | Outbox empty; server meals 3 → **4** (a second "online" event did not duplicate it) |
| WASM path (CLIP, no WebGPU) | Biryani ≈ 1.0–1.1 s, samosa photo (5 regions) 2.9 s; same items, background item named "Pakora" |

## 7. Issues and limits

1. **Plate-size scale is not implemented.** The plate size is saved, but without a coin, heaped foods use the
   typical serving. Portion error on desi meals is still unmeasured (no weighed plates).
2. **The classifier often names biryani "pulao"** on the desi test. The top-3 choice and the photo + text
   group rule handle it; accuracy is unchanged from Checkpoint 3.
3. **Background food is detected as items** (a tea cup, a sauce bowl, a crumb). Low-confidence items open
   their dish choice; the user deletes the rest.
4. **WASM runs single-threaded:** the app is not cross-origin isolated, so the CLIP path is about 1 s per dish
   (the benchmark used multi-threading). WebGPU users get about 0.5 s per one-dish photo.
5. **Editing a saved meal** works in the API, but the app only offers delete for saved meals (items are
   edited before saving).
6. **The model files are not in Git** (about 175 MB). `copy-food-models.mjs` takes them from
   `ml-pipeline/food` outputs. Another machine needs those files or a download step before photo mode works
   (text mode always works).
7. **Migrations 016 + 017 are applied on Supabase** (2026-11-26).
8. **Two existing tests were updated** because they pin the exact feature-flag list:
   `tests/retestOct15.test.mjs` and `tests/qa/unit/core_utils.test.mjs` (+ `nutrition: true`, + the
   Nutrition nav item). No other existing module changed except adding the route, nav item, API calls and
   constants.
9. **Data export** (`GET /users/me/export`) doesn't include meals yet; the users module wasn't touched.
10. **Meal type is guessed from the clock** (before 11:00 breakfast…); the user can change it.

## 8. Tests

- **Frontend unit** (`tests/nutrition.test.mjs`, 23): nutrition maths and oil level, energy check, region
  merge (split dish, rim-touching plates, countable pieces, duplicates without chaining, same group, small
  pieces), text parsing, photo items (pieces, coin scale, size, dish change), photo + text (incl. the
  misnamed-dish case), meal record fields (no image data), detector decoding, classifier head, offline sync
  (saved offline → sent once online, refused record kept as failed, feedback once).
- **Backend** (`tests/test_nutrition.py`, 10): meal → database → daily totals (integration), idempotent
  save, edit / delete, users see only their own meals, validation (unknown food, impossible kcal, image
  fields, size), oil / size within range, feedback, settings, cascade on user delete, seed copy current.
- **Manual checklist for the team:** `docs/nutrition-manual-test-checklist.md`.
