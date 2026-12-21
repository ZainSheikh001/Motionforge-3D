# Injury module, Checkpoint I-C (alignment R1–R7, robustness A1–D1, finish I5)

**For:** the team reviewing the injury module.
**Branch:** `feature/injury-module`, not merged. Everything is behind the `injury` flag. Engine freeze held; the live
page has the placed banner (I-B) + the one approved text change.

## Answers applied
1. **Live page text:** "High form risk: consider resting or reducing intensity." Text only, no logic change.
2. **Check-in:** about 5 s, skippable, no auto-close (unchanged).

## Alignment rules (each tested)

| | What was built | Tests |
|---|---|---|
| R1 | **Coach:** +2 reps / +1 set for an exercise loading a Medium region → hold "no increase while your knee form risk is Medium". **Weekly:** a level up is still offered; the message names the held exercises ("Squats stay at 2 × 8 while knee form risk is Medium."). The holds are saved with the level-up, returned in the Coach state, and applied by the plan while the region stays Medium / High | `test_r1_*`, frontend `R1` |
| R2 | The "< 60 % of sessions" step leaves paused days out (pro rata, DESIGN CHOICE) | `test_r2_*` |
| R3 | Check-ins never touch the XP ledger. Habit XP only adds (+15 per planned session done: its last set reached), so a paused exercise can't count against it | `test_r3_*` |
| R4 | Setup: "Everything in today's plan is paused. Take a rest day, or try a safer option" + supported alternatives | frontend `R4 / A4` |
| R5 | "I'll manage my own plan": −1 set and holds are insights (no Approve); pauses still apply | `test_r5_*` |
| R6 | Every selectable exercise has regions (DESIGN CHOICE table); parity fails for an unmapped one | `test_r6_*`, frontend `R6` |
| R7 | My Plan chip "Paused (shoulder / elbow) until a pain-free check-in · Check in" (Week and Day views, display only) | screenshot |

## Robustness (each tested)

| | What was built | Tests |
|---|---|---|
| A1 | An injury safety reduction (−1 set) is never blocked by "one change a week". Other changes keep the 6b rule, so flag-off behaviour is identical. No index change was needed | `test_a1_a2_*` |
| A2 | A region turning High mid-week offers −1 set at once, also for weekly-review users | `test_a1_a2_*` |
| A3 | A skipped check-in is unknown: recovery needs a pain-free check-in; "No pain data this week" | `test_a3_*`, recovery test |
| A4 | Paused since / days; a daily "How is it now?" until checked in today; after 7 days "Consider seeing a professional."; safer alternatives always offered | `test_a4_*` |
| A5 | Region "other" asks which exercise hurt and pauses that one (`exercise:<key>`) | `test_a5_*` |
| B3 | A region is checked only from views that see its safety checks (squat knee: front). Otherwise "Knee not checked: front view needed", and that session isn't counted for that region | `test_b3_*`, fixture cases, frontend parity |
| B6 | One session → "Your first session" summary before the 14-day level | `test_b6_*`, fixture case |
| B7 | Behaviour test on simulated sessions (table in `report-summary.md`): Low → Medium on day 7, → High on day 13; rising every day while errors grow, falling every day once clean (Medium day 24, Low day 28) | `test_b7_*` |
| C1 | One gate (`app/injury/coaching.gate`) used by both Coach paths; a test that both give the same rule | `test_c1_*` |
| C3 | Check-ins go through a localStorage outbox (sent on save, on app load and on `online`; a newer one for the same region and day replaces the waiting one). The last body check, with pauses, is cached on the device | frontend `C3` |
| D1 | One-time consent before the first check-in (what is stored, why, export, delete). The API refuses check-ins without it (409). Retention: check-ins older than 12 months are deleted (DESIGN CHOICE); in the export | `test_d1_*`, frontend `D1` |

## Screenshots (`docs/injury-module/screenshots/part-c/`, not in Git)

| File | Shows |
|---|---|
| `01_r1_level_up_medium_message.png` | The demo account: "Level up: Start → Build (4 sessions a week)? Squats stay at 2 × 8 while knee form risk is Medium." |
| `02_r7_paused_chip_my_plan.png` | "Paused (shoulder / elbow) until a pain-free check-in · Check in" on today's exercises + the Coach's pause notes |
| `03_r4_all_paused_rest_day.png` | "Everything in today's plan is paused. Take a rest day, or try a safer option: squat, side bend" |
| `04_a3_no_pain_data.png` | "No pain data this week. A skipped check-in counts as unknown, not as pain-free." |
| `05_a4_seven_day_professional_prompt.png` | "Paused: squat (Knee) for 8 days… Still paused after 8 days: consider seeing a professional. How is it now? Check in" |
| `05b_a4_setup_daily_prompt.png` | The same on Workout Setup, with safer options |
| `06_b3_knee_not_checked_front_view.png` / `06b_b3_body_check_page.png` | "Knee not checked: front view needed"; overall "No repeated form risk in the regions that were checked." |
| `07_b6_first_session_summary.png` | "Your first session: Knee High · Knee caved in on 9 of 12 squat reps · Complete 1 more workout…" |
| `08_d1_consent_screen.png` | The consent screen |
| `09_a5_other_which_exercise.png` | "Which exercise hurt? (it will be paused)" |

## Migration 024 (applied 2026-11-29)

`024_injury_consent_exercise.sql`: `pain_checkins.exercise` (A5) + `injury_settings` (consent, D1). Additive.

- **Backup first:** `D:/MotionForge-backups/2026-11-29T124141Z` (26 tables, 2,119 rows), restore-tested into a throwaway
  Postgres with migrations 001–023: every table's row count matched.
- **Applied** to Supabase in one transaction, then verified:
  - `pain_checkins.exercise` is `VARCHAR(40)`, nullable;
  - `injury_settings` has its primary key and `ON DELETE CASCADE` foreign key to `users`;
  - RLS is on, with the policies `injury_settings_owner` and `pain_checkins_owner`;
  - every existing table has the same row count before and after (2,119).
- Approved by the user on 2026-11-29.

## Tests (final run)

| Suite | Result |
|---|---|
| Backend `pytest` | **495 / 495**: 480 at I-B + 15 in `test_injury_partc.py` (existing injury tests updated for consent and A3) |
| Frontend `npm test` | **318 / 318**: 311 + 7 in `injuryPartC.test.mjs` |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures. Engine regression identical |
| Build | OK |

## Engine freeze: files vs `main`

No engine, validator, spec, mismatch, set-tracking, scoring, classifier or form_rules file differs from `main`.

`LiveWorkoutPage.jsx` vs `main`:
- `+ import LiveFlagBanner …`
- `+ <LiveFlagBanner reps={sessionReps} exercise={exerciseType} onEndSet={handleEnd} />`
- the warning text changed.

`constants.js`: additions only.

The full list of changed files since `main` is in section 7 of the I-B report and in `git diff --stat origin/main`.
Part C changed these:

| Type | Files |
|---|---|
| New | `app/injury/coaching.py` (rewritten), `migrations/024_injury_consent_exercise.sql`<br>`scripts/injury_behaviour_sim.py`, `tests/test_injury_partc.py`<br>`src/utils/injuryOutbox.js`, `src/components/injury/PausedChip.jsx`<br>`tests/injuryPartC.test.mjs`<br>`docs/injury-module/{checkpoint-IC,report-summary,manual-checklist,merge-plan,pr-description}.md` |
| Edited, backend | `app/injury/{catalog,models,schemas,service,router,tracker}.py`<br>`app/coach/{rules,service,weekly,weekly_service}.py`<br>`app/users/export.py`<br>`scripts/{seed_nutrition_demo,refresh_demo_dates}.py`<br>`tests/{test_injury,test_injury_coach}.py`, `tests/fixtures/injury_tracker_cases.json` |
| Edited, frontend | `src/App.jsx`, `src/services/{api,injuryService,journeyService}.js`<br>`src/hooks/useInjuryGate.jsx`<br>`src/components/injury/PainCheckinSheet.jsx`, `src/components/coach/PlanCoachPanel.jsx`<br>`src/pages/injury/InjuryAnalysisPage.jsx`, `src/pages/onboarding/WorkoutPlanPage.jsx`<br>`src/pages/workout/{WorkoutSetupPage,LiveWorkoutPage}.jsx` (text only on the live page)<br>`src/utils/{injuryTracker,injuryLibrary,workoutPlanGenerator}.js`, `src/utils/coach/planOverlay.js`<br>`tests/injuryTrackerCases.mjs` |

## Merge plan

`docs/injury-module/merge-plan.md`. `main` still doesn't have the nutrition PR, so "merge `main` again" waits for it.
The refresh covers the injury demo:
- knee Medium (front-view squats);
- check-ins cleared;
- consent given (needs 024);
- the R1 message with the flag on.

## Open points

- **Retention (fixed after I-C):** the 12-month purge runs for everyone once a day per backend process, on startup and
  on the first check-in of the day (`service.purge_daily`, `test_d1_daily_purge_*`). It's in memory, so a restart runs
  it again; that's harmless.
- **One check-in per region per day:** two "other" check-ins naming different exercises on the same day keep only the
  last one.
- **Rejected check-ins in the outbox (fixed after I-C):** a 4xx-rejected entry leaves the outbox with a message
  ("A pain check-in wasn't saved · Knee, 2026-11-29: <reason>. Please check in again."). A 409 (no consent) waits.
