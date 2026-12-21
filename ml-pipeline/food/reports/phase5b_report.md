# Checkpoint 5b: Checkpoint 5 fixes, safety rules, demo account

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-28 · **Before:** [phase5_report.md](phase5_report.md) ·
**Sources:** [targets_sources.md](../nutrition/targets_sources.md) (S1–S14 + design choices) · **Next design (plan
only):** [docs/nutrition_v2_plan.md](../../../docs/nutrition_v2_plan.md)

> **Supabase:**
> - Backed up 2026-11-28 18:31 UTC, **before** migration 019, then told the team and got the go-ahead. See section 7.
> - Migration **019 applied and verified.**
> - Demo account created through the API.

## 1. Summary

| Item | What changed | Source / label |
|---|---|---|
| **A1 Activity** | Everyone defaults to **light (1.53)**; the "5 plan days → active" rule is gone. New **sedentary (1.40)** level. Active / vigorous only when picked | FAO 2004 (S2, S2b) |
| **A2 Protein, BMI ≥ 30** | No published reference-weight rule found outside critical care → protein uses the **weight at BMI 30**, with a note on screen and in the limitations | **Design choice** (S13 for the BMI band) |
| **A2 Protein, 65+** | Never below **1.2 g / kg** (calculated or typed in) | PROT-AGE 2013 (S12) |
| **A3 Coach without meals** | Meals on < 4 days → **"based on workouts only"**: −1 set when struggling; +2 reps only with weight logs and weight not falling > 1 %/week; never +1 set | Rules kept; S5 for 1 %/week |
| **A4 Health check** | 3 yes / no questions (Settings → Nutrition & health, prompted on the Food log). Symptoms or known disease → "Please get clearance from a doctor before moderate or hard exercise" on the Food log and Workout Setup; light sessions and logging still allowed; the Coach adds no volume | ACSM 2015 factors (S14); the wording is ours |
| **A4 Under 18** | Maintain only (no deficit / surplus), with a note; "lose" / "gain" refused by the API (422) | **Design choice** |
| **A4 Age 65+** | Goal defaults to maintain ("lose" only if picked); the Coach gives at most +2 reps, at most once every 2 weeks, never +1 set | **Design choices** |
| **A4 BMI < 18.5** | "Lose" not offered (UI and API) | WHO band (S13) |
| **A4 Pregnant / breastfeeding** | Optional, in Settings: targets off, logging works, the Coach adds no volume | **Design choice** |
| **A4 Hide calories** | Setting: calories disappear from the Food log, meal cards, Log meal, Edit, targets and Journey; protein and meals stay | — |
| **A4 Neutral wording** | Over a target = "N above target" and a grey bar; no red, no scores; warnings use a neutral info style | — |
| **A5 Demo account** | `scripts/seed_nutrition_demo.py`: **demo@motionforge.local** ("Demo user"; password shared privately), 2 weeks of **sample** data; the Coach shows a suggestion | **Demo data**, tagged `demo-seed` |
| **A6 Target history** | A row each time the targets change (`target_history`, from that local day); past days in Journey use the target active then | — |

All of this is behind `FEATURES.journey`. The exercise engine, validators, rep counting, scoring and XP are untouched.

## 2. Safety rules: where each one is enforced

The server (`app/nutrition/targets.py`, `app/coach/rules.py`) decides; the app only shows. Every rule has a test.

| Rule | Server | Test |
|---|---|---|
| Under 18 → maintain | `allowed_goals`, `daily_targets` (a saved lose / gain becomes maintain), `put_profile` 422 | `test_under_18_is_maintain_only`, `test_api_refuses_goals_the_safety_rules_dont_allow` |
| BMI < 18.5 → no "lose" | same | `test_underweight_cannot_lose` |
| 65+ → default maintain, protein ≥ 1.2 g / kg | `suggest_goal`, `daily_targets` (override raised, `protein_raised_65`) | `test_older_adults_default_to_maintain_and_get_at_least_1_2_g_per_kg`, `test_older_floor_beats_the_bmi_cap` |
| 65+ Coach: +2 reps / 2 weeks, no +1 set | `decide` (`older_pace`) + `weeks_since_increase` | `test_older_adults_plus_two_reps_at_most_every_two_weeks_never_a_set` |
| BMI ≥ 30 protein cap | `daily_targets` (`protein_capped_bmi30`) | `test_bmi_30_caps_protein_at_the_bmi_30_weight` |
| Health check → advice, no Coach increases | `health_screenings`; `decide` (`clearance`) | `test_screening_yes_no_only_and_clearance_advice`, `test_clearance_advised_blocks_increases_not_decreases`, `test_api_clearance_blocks_the_increase` |
| Pregnancy → targets off, no increases | `targets_for` (`off: pregnancy`); `decide` (`pregnancy`) | `test_pregnancy_turns_targets_off_but_logging_works`, `test_pregnancy_blocks_increases_and_is_workout_only` |
| Coach without meals | `Nutrition.workout_only`, `decide` | `test_workout_only_*` (4), `test_api_workout_only_suggestion_with_weight_logs` |
| Bounds under every gate | `bounded` | `test_gates_never_let_a_proposal_leave_the_bounds`, `test_every_proposal_stays_inside_the_bounds` |
| Export and deletion | `users/export.py`; `ON DELETE CASCADE` | `test_export_includes_weights_…`, `test_deleting_the_user_removes_screening_and_target_history` |

**Stored for the health check:** only three booleans + the time (`health_screenings`). They are in the data
export and deleted with the account.

## 3. Screenshots

All from a **local** run: a throwaway database with migrations 001–019, Vite, Chrome. They are in
`ml-pipeline/food/data/processed/phase5b/screenshots/` (not committed).

| # | Screen | Shows |
|---|---|---|
| 01 | Food log, no answers yet | "Quick health check before training: 3 yes / no questions. Answer" |
| 02 | Settings → Nutrition & health | The three questions; "yes" to symptoms → "Please get clearance from a doctor before moderate or hard exercise. You can still do light sessions and log your meals." |
| 03 | Workout Setup | The same advice above the exercises; Start still works |
| 04, 05 | Hide calories on | Food log: Protein / Carbs / Fat / Fibre only, meal rows show "34 g protein", the history row shows only "P ≈ 34 g", the targets card has no calorie box. The page text contains no "kcal" (checked) |
| 06 | Over a target | Protein "34 / 25 g", **grey** bar, "9 above target" |
| 07 | Age 16 | Goal choices: Maintain only; note "Under 18: targets are set to maintain your weight …" |
| 08 | BMI 17.6 | Goals Maintain / Gain; note "Your BMI is under 18.5 (WHO: underweight), so a weight-loss target is not offered." |
| 09 | Age 70 | Note "From 65: the goal stays 'maintain' unless you choose another, protein is at least 1.2 g per kg (PROT-AGE 2013), and the Coach adds at most 2 reps every 2 weeks (never a set)." |
| 10 | BMI 41.5 | Note "Protein is calculated on 86.7 kg (the weight at BMI 30 for your height) … not from a published source." |
| 11 | Pregnant / breastfeeding | "Daily targets are off …"; the meal is still listed |
| 12–15 | **Demo account** | AI Coach "1 plan suggestion waiting"; My Plan: "You reached all 3 sets of squats on 2 days at 92 % form; +2 reps (8 → 10)?" with Approve / Not now; Journey; Food log with targets |

## 4. Demo account (DEMO DATA)

- **Login:** `demo@motionforge.local`, display name **"Demo user"**. The password is shared privately (not in the repo); the
  scripts read it from `MF_DEMO_PASSWORD`.
- **Created on Supabase** on 2026-11-28 by `motionforge-backend/scripts/seed_nutrition_demo.py --yes`, through the
  API connected to Supabase.
  - The login itself is made with the existing demo helper (`seed_demo_user._account`), because registration
    rejects reserved domains like `.local` on purpose (auth module unchanged).
  - The script refuses to continue unless the API logs in that exact account (same database).
- **Sample data (all made up):**
  - profile: 28 y, 168 cm, 66 kg, Gym, beginner, strength, 4 days a week; health check all "no";
  - 41 meals over 14 days;
  - 8 weight logs (−0.3 %/week);
  - 21 sessions (7 days × 3 sets), every one tagged `app_version = "demo-seed"`.
- **Checked on Supabase afterwards:**
  - 33 users (32 + demo);
  - the other users' 119 sessions unchanged;
  - meals and weights exist only for the demo account.
- **The live API's Coach for the demo:** squats "+2 reps (8 → 10)?", waiting for approval; I left it unanswered
  for your demo. The others: "keep going" or "Not enough data (0 of 2 sessions)".
- **Re-running is safe:** fixed ids per day, so nothing is saved twice (checked: still 21 sessions).
- **Demo sessions count towards that account's XP**, like every saved session. `@motionforge.local` accounts form
  their own demo leaderboard (existing rule), so real users never see it.

## 5. Target history (A6)

- **When a row is written:** each time the calculated targets differ from the ones in effect, a row is kept from
  that local day (one per day, the last change wins). Triggers: saving the targets profile, logging the newest
  weight, or opening the targets.
- **Journey:** each past day is compared with the target active on that day.
  - Days before the first row use the first row (no earlier record exists).
- **Pregnancy:** a row with empty targets is stored, so those days show no target line.

## 6. Tests (final run, 2026-11-28)

| Suite | Result |
|---|---|
| Backend `pytest` | **383 / 383** (193 + QA 190). Targets 31 (12 new: sedentary, under 18, underweight, 65+, BMI cap, partial update, pregnancy, screening, target history), Coach 44 (10 new: workout-only ×4, clearance, pregnancy, 65+ pace, bounds under every gate, 2 API), export / deletion 5 |
| Frontend `npm test` | **280 / 280** (Phase 5 file 14: + neutral over-target wording, hidden calories, allowed goals, screening) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures as before (QA D-4) |
| Build | OK |
| Manual | [docs/phase5-manual-test-checklist.md](../../../docs/phase5-manual-test-checklist.md), new section G (G1–G16) |

## 7. Supabase backup and migration 019

- **Why not `pg_dump`:** Supabase runs Postgres **17.6**, and the only `pg_dump` here is 16.2, which refuses a
  newer server.
- **The backup instead:** `scripts/backup_db.py` copies every table of the app's schema to CSV in one read-only,
  consistent transaction, with a manifest (row counts, SHA-256).
  - Location: `D:\MotionForge-backups\2026-11-28T183125Z\`, outside the repo.
  - Contents: 19 tables, 1,626 rows.
- **Restore test:** a fresh local database built from migrations 001–018 took every table back with **matching row
  counts**.
  - The test found that Supabase's column order differs from the migrations, so a restore must name the columns
    from the CSV header (documented in the script).
- **Then I asked before running 019.** Approved, then applied and verified:
  - 2 new tables with RLS and owner policies;
  - 2 new boolean columns, default false;
  - the activity check includes `sedentary`;
  - users / sessions / profiles unchanged (32 / 119 / 32).

## 8. Limitations added

- **BMI ≥ 30 protein cap is a design choice** (no published reference-weight rule found for the general
  population).
- **The ACSM clearance wording is ours.** The three factors are quoted from the abstract; the full paper's
  clearance flowchart (activity × symptoms × intensity) is simplified to "symptoms or disease → advice". Light
  sessions are never blocked.
- **The app does not know exercise intensity.** "Light sessions" is advice; the engine still lets the user
  start any workout.
- **The health check is self-reported and not a medical assessment.**
- **Target history starts when a user first opens their targets** after migration 019; earlier days use that
  first row.
