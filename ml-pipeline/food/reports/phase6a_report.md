# Checkpoint 6a: nutrition switch, Set up nutrition, workout window, own plan, fuel check

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-29 · **Plan:** [docs/nutrition_v2_plan.md](../../../docs/nutrition_v2_plan.md)
(MVP, checkpoint 6a) · **Before:** [phase5b_report.md](phase5b_report.md)

## 1. Summary

| Item | Result |
|---|---|
| **Nutrition switch** | Settings → Nutrition & health → "Track nutrition". **Off for existing users** (no `user_preferences` row = off; their Phase 5 food log, targets, Journey and Coach work exactly as before). **On for the demo account.** The first time it's switched on, Set up nutrition opens |
| **Set up nutrition** | A separate flow, `/nutrition/setup` (the onboarding module is untouched): goal → food (cuisines, diet rules, allergies) → routine → workout time. Every step saves on its own and can be skipped |
| **Workout window** | Suggested from the routine with written, tested **design-choice** rules. Editable; shown on the Dashboard and Workout page; in-app only (no push, no .ics) |
| **"I'll manage my own plan"** | A switch: the Coach shows its diagnosis as an **insight** (no Approve / Reject) and stores **no** proposal |
| **Fuel check** | On Workout Setup when the layer is on: no meal / long gap / just ate → a dismissible sheet; normal → a quiet line only. **Never blocks**: every state can start at once, shown at most once per visit, never in Posture mode, never on the live page |
| **Flag** | `FEATURES.nutritionLayer`. Off → none of the above |
| **Tests** | Backend **403 / 403**, frontend **285 / 285**, QA 439 / 443 (the same 4 known D-4 failures), build OK |

## 2. Supabase

- **Backup before migration 020:** `D:\MotionForge-backups\2026-11-28T203119Z` (21 tables, 2,050 rows). **Restore-tested**:
  every table came back with matching row counts. Then I asked, and you approved.
- **Migration 020 applied and verified:**
  - `user_preferences` with RLS and its owner policy, plus CHECKs on cuisines, diet rules, steps, meal-time count
    and allergy count;
  - empty at first; users / sessions / profiles / meals unchanged.
- **Demo account:** the switch is on and set up (South Asian + global basics, halal, wake 07:00, work 9–17, meals
  8 / 13 / 20, preferred 18:00 → window 18:00–18:20). No other user has a row.
- **Demo password rotated** (your OK): set on the demo account only, verified (the new one logs in, the old one is
  refused), and given to you in chat. It's in no file in the repo.
- **One issue, reported honestly:**
  - **What happened:** re-running the seed script on a new day (to switch the layer on) added a **second batch of
    21 sample sessions**, because the session ids include the date.
  - **Impact:** the demo account now has about 4 weeks of sample workouts instead of 2 (161 sessions in total, of
    which the other users' 119 are unchanged). Meals and weights didn't duplicate (ids per day).
  - **Fix:** the script now adds workouts only when the demo account has none in the last 14 days; a re-run added
    nothing (checked).
  - **Not deleted:** the extra demo sessions are still there. Deleting them would be a delete on Supabase; say if you
    want it.

## 3. The workout window (`app/preferences/window.py`)

All **design choices** (no published source gives a "best time to train"), each one unit-tested:

- **Busy:** before waking · work / study hours (a night shift wraps past midnight) · each meal + 60 min after it
  (the same hour the fuel check calls "just ate") · after 22:30.
- **Window:**
  1. the preferred time, if it fits;
  2. else the first free slot after work;
  3. else the first free slot after waking;
  4. else the preferred time anyway, with "no free slot … you decide".
- **Session length:** the plan's session duration (e.g. 12 / 20 / 25 min), clamped to 10–120.
- **Screenshot 05:** preferred 10:00 during work 9–17, meals 8 / 13 / 17:30 → **17:00–17:12**. This is the first
  free slot after work that ends before the 17:30 meal.

## 4. Fuel check (`utils/nutrition/fuelCheck.js`)

| State | When (design-choice thresholds) | What shows |
|---|---|---|
| no meal | nothing logged today | "Had anything today?" [Add] [Skip and start] |
| long gap | last meal ≥ **4 h** ago | "Anything since 1:00 PM? … A small snack before training can help, e.g. a banana or yoghurt." [Add] [Skip and start] |
| just ate | a meal ≥ **500 kcal** in the last **60 min** | "You've just eaten … you could start a bit later. Or start now, it's up to you." [Start anyway] [OK, later] |
| normal | otherwise | No sheet: "Last meal 1 h 30 min ago." Start goes straight to the workout |

- **Source:** the ISSN nutrient-timing position stand supports the idea qualitatively ("snacks or meals high in
  carbohydrate (1–4 g/kg/day) for several hours before higher-intensity" exercise). The hour thresholds are labelled
  design choices.
- The sheet has no calorie numbers and gives no gram advice.
- It's rendered on the page body, so no page container can trap it.

## 5. Screenshots

All from a **local** throwaway database (migrations 001–020), Vite, Chrome. They are in
`ml-pipeline/food/data/processed/phase6a/screenshots/` (not committed).

| # | Screen |
|---|---|
| 01 | Settings → Nutrition layer: "Track nutrition" **off** (a new / existing user) |
| 02 | Set up nutrition, step 1 Goal (Lose weight picked) |
| 03 | Step 2 Food: South Asian, Halal, No pork, Peanuts, plus "Mango" typed by the user |
| 04 | Step 3 Routine: wake 07:00, work 09:00–17:00, meals 08:00 / 13:00 / 17:30, preferred 10:00 |
| 05 | Step 4: suggested window **17:00–17:12**, "first free slot after work", the rule note, editable start |
| 06 | The switch **on**, "Change your set-up" |
| 07 | Dashboard: "Your workout window today: 17:00–17:12" |
| 08 | "I'll manage my own plan" switch on (demo account) |
| 09 | My Plan: "Insight · you manage your own plan: … +2 reps (8 → 10)?", **no Approve button**, 0 proposals stored (API) |
| 10 | Fuel check: **no meal** |
| 11 | Fuel check: **long gap** (last meal 13:00, now 18:00) |
| 12 | Fuel check: **just ate** (a 728 kcal meal 30 min ago) |
| 13 | Fuel check: **normal**: no sheet, "Last meal 1 h 30 min ago." |

In every sheet state, "Skip and start" / "Start anyway" went straight to `/workout/live` (checked). In the normal
state, Start went there at once with no sheet.

## 6. Engine freeze and changed files

**Untouched:** the engine, validators, rep counting, scoring, XP rules, the live workout page, gamification and
onboarding (checked against the diff: no such file changed).

**New files:**
- backend: `migrations/020_user_preferences.sql`, `app/preferences/{__init__,models,window,service,router}.py`,
  `tests/test_phase6a.py`;
- frontend: `pages/nutrition/NutritionSetupPage.jsx`, `components/nutrition/{NutritionLayerCard,FuelCheck}.jsx`,
  `hooks/useFuelCheck.js`, `services/preferencesService.js`, `utils/nutrition/{fuelCheck,setup}.js`,
  `tests/phase6a.test.mjs`.

**Changed files:**

| File | Change |
|---|---|
| `app/main.py` | mounts the preferences router |
| `app/coach/service.py` | "manage my own plan" → insight, no row |
| `app/users/export.py` | `preferences` in the export |
| `scripts/seed_nutrition_demo.py` | demo layer on; no duplicate workouts on a re-run |
| `src/App.jsx` | `/nutrition/setup` route; preferences loaded at sign-in |
| `src/utils/features.js` | `nutritionLayer` flag |
| `src/services/api.js` | 3 calls |
| `src/pages/settings/NutritionSettingsPage.jsx` | the layer card |
| `src/pages/workout/WorkoutSetupPage.jsx` | window note, fuel note, sheet; Start goes through `gate()` |
| `src/pages/dashboard/DashboardPage.jsx` | the window note |
| `src/components/coach/PlanCoachPanel.jsx` | insight rows |
| `tests/retestOct15.test.mjs`, `tests/qa/unit/core_utils.test.mjs` | the new flag in the flag lists |
| `ml-pipeline/food/nutrition/targets_sources.md` | S15 (WHO older adults, for later) |
| `docs/phase5-manual-test-checklist.md` | section H |

**Regression:** the QA suite has the same 4 known D-4 failures as before; every other engine test passes
unchanged (section 7).

## 7. Tests (final run, 2026-11-29)

| Suite | Result |
|---|---|
| Backend `pytest` | **403 / 403** (213 + QA 190). New: `test_phase6a.py` 19 (the window rules incl. night shift, meals, latest end, no free slot, a property check over 4 routines; preferences: off by default, partial updates, steps, validation, nothing inferred from country / language, privacy, export, deletion; manage-own → insight and no rows, back to guided → proposal) + `test_seed.py` refuses without a password |
| Frontend `npm test` | **285 / 285** (new `phase6a.test.mjs` 5: the four fuel states and thresholds, only today's meals, no calorie numbers in the words, set-up helpers, the flag) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures as before 6a (QA D-4); engine regression unchanged |
| Build | OK |
| Manual | [docs/phase5-manual-test-checklist.md](../../../docs/phase5-manual-test-checklist.md), section H (H1–H18) |

## 8. Sources

**S15 added for later** (balance activities stay deferred): the WHO 2020 recommendation for older adults, checked on
the BIGG-REC page.
- The page's wording is "… to enhance functional capacity **and to** prevent falls."; the quote you sent read "and
  prevent falls". The sources file uses the page's wording.
- It is labelled "Strong" with "Moderate" certainty of evidence.
- It is not used by any code yet.

## 9. Limitations

- **The workout window is a simple rule over one typical day,** with no separate weekday / weekend routine.
- **The fuel check reads only meals logged in the app.** A meal that wasn't logged looks like "no meal", which the
  sheet's wording allows for ("Add one if you ate").
- **The extra demo sessions** (section 2) remain until you decide.
