# Checkpoint 6b: weekly levels, weekly review, habit XP (+ demo cleanup)

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-29 · **Plan:** [docs/nutrition_v2_plan.md](../../../docs/nutrition_v2_plan.md)
(MVP, checkpoint 6b) · **Before:** [phase6a_report.md](phase6a_report.md)

## 1. Summary

| Item | Result |
|---|---|
| **Demo cleanup** | The second batch of 21 demo sessions deleted through the app's own delete; demo back to its original 21; the other users' 119 unchanged; demo XP recalculated by the existing ledger rules (section 2) |
| **Who gets levels** | Only nutrition layer ON + Guided. Layer off / "I'll manage my own plan" / existing plans: unchanged (tested) |
| **First level** | From the plan's current days: ≤ 3 → Start, 4 → Build, ≥ 5 → Strong. Read, not written: no reset, no surprise change |
| **Levels** (design choices) | Start 3 sessions a week, 2 sets, a rest day between (Mon / Wed / Fri) · Build 4, 3 sets · Strong 5, 3–4 sets on the plan's body-part split. A level change changes the plan's days, and the workout window then shows only on those days |
| **Weekly review** | pain / injury → reduce · < 60 % sessions → simplify + ask why · weight flat 2–3 weeks (goal lose) → −100 kcal within the limits · progressing 2 weeks, no pain → level up (or +2 reps) · else keep. First "yes" decides; every combination tested; a struggling or skipping user is never offered a level up |
| **One change per week** | At most one plan change per user per week (level OR sets / reps OR calories), enforced in the service, on approve, and by a partial unique index |
| **Safety on top** | Health check advising clearance → no increases; pregnancy → no level up or calorie change; 65+ → no level up, +2 reps at most every 2 weeks; under 18 → no calorie change |
| **Approve / Undo** | Every change needs approval; Undo reverts the level and days / the calorie target, with an audit trail |
| **Habit XP** (design choices) | day logged (2+ meals) +10 once a day · planned session done +15 once per session · protein target met +10 once a day · max 150 a week. Own source ids; existing XP rules and totals unchanged; nothing rewards eating less or weight lost |
| **Tests** | Backend **425 / 425**, frontend **288 / 288**, QA 439 / 443 (the same 4 known D-4 failures), build OK |

## 2. Demo cleanup (done first)

- **Listed before deleting:** the demo's 42 sessions split cleanly by creation time:
  - first run: 2026-11-28 18:37–18:41 UTC, 21 sessions;
  - second run: 20:53–20:57 UTC, 21 sessions.

  All are tagged `demo-seed`. The 21 second-run ids, start dates and `created_at` times are listed in the session log
  (e.g. `597afa66…` squat 2026-11-18 13:05, created 20:56:43 … `7de6bfdc…` squat 2026-11-28 13:15, created 20:53:53).
- **Backup first:** `D:\MotionForge-backups\2026-11-28T220117Z` (22 tables, 2,296 rows), restore-tested (every
  table matched).
- **Deleted through `DELETE /sessions/{id}`,** signed in as the demo account: 21 × 204.

| | Before | After |
|---|---|---|
| All sessions | 161 | **140** |
| Other users' sessions | 119 | **119** (unchanged; 0 XP rows written for them) |
| Demo sessions | 42 | **21** (all from the first run) |
| Demo XP / level / badges | 5,970 / 8 / 6 | **3,360 / 5 / 3** |

**How XP for deleted sessions is handled** (the existing rules, unchanged):
- **Session awards:** each deleted session's award gets a `revoke` row (negative amount), dated like the original
  so weekly / monthly leaderboard totals stay right. Ledger rows are never edited or removed.
- **Badges** no longer qualified are revoked (Form Master and two others: 6 → 3).
- **Challenges** are recomputed.
- **Corrections:** where a remaining session's award changed (e.g. which set counts as Set 1, or the daily cap), the
  old award is revoked and a corrected one added (`#2`).
- **Cache:** the profile cache is the ledger sum. Checked after: ledger sum = cache = 3,360, and every remaining
  completed session has exactly one active award.

## 3. Levels and the weekly review (`app/coach/levels.py`, `weekly.py`, `weekly_service.py`)

**Inputs (last 7 days, and the 7 before for "two weeks"):**
- workout days (completed sessions, not the 60-s challenge);
- rep-weighted accuracy;
- pain: injury risk High, ≥ 3 reps rejected for one safety fault, or "pain" as last week's answer;
- weight logs over 21 days;
- the current targets (BMR, TDEE, the target in effect).

**Design choices:**
- the −100 kcal step;
- "flat" = |weekly change| < 0.25 % of body weight (half the lower end of S5's 0.5–1 %) over ≥ 14 days with ≥ 4
  weigh-ins;
- "progressing" = every planned session done, form ≥ 85 % (the Coach's existing "ready" threshold), no pain;
- "+2 reps" at Strong goes to the exercise with the best form.

**The calorie rule never breaks a limit.** The new target is never below BMR and never more than 500 kcal under daily
needs. With the default "lose" target already at daily needs − 500, the review says the limit is reached and changes
nothing. It only proposes −100 when the target is above that, e.g. a user's own higher target (screenshot 08:
2361 → 2261 kcal).

**Where it shows:** for level users, My Plan shows the weekly review card instead of the per-exercise Coach. The
server makes no per-exercise proposals for them.

## 4. Habit XP (`app/habits/service.py`)

- **Reuses the existing ledger** (`gamification.service.Ledger`, imported, not changed):
  - source `habit`, ids `log_day:<date>`, `plan_session:<session id>`, `protein:<date>`;
  - unique per user, so idempotent;
  - revoke rows when the data no longer qualifies (e.g. a meal deleted);
  - the cache stays = SUM(ledger).
- **Weekly cap:** awarded in date order per local week; the one that crosses 150 is trimmed (marked "trimmed by the
  weekly cap").
- **Only for layer-ON users:** everyone else gets no habit XP, so their totals can't change.
- **Existing XP unchanged:** switching the layer on adds only `habit` rows; session / badge / challenge sums are
  identical (tested).
- **"Planned session done on its day"** = a completed `plan` session that reached its target. The app only offers
  "Today's plan" on the day it's planned.
- **Sync:** reconciled by `POST /habits/sync`, which the habit card calls (Gamification page and Food log). It
  appears there and in the ledger. The leaderboard's period XP includes it, as it sums the ledger.

## 5. Supabase

- **Backup before migration 021:** `D:\MotionForge-backups\2026-11-28T221636Z` (22 tables, 2,116 rows),
  restore-tested. Then I asked, and you approved.
- **021 applied and verified.** Checked by row checksums, these are **identical before and after**:
  - the XP ledger (201 events, total 20,310);
  - plan changes (1 row);
  - the XP cache total;
  - users (33) and sessions (140).

  New:
  - `xp_events` source check includes `habit`;
  - `plan_adjustments.field` widened to 8 characters;
  - the one-weekly-change index;
  - the `weekly_reviews` table (row-level security + owner policy);
  - `user_preferences.level`.

## 6. Screenshots

All from a **local** throwaway database (migrations 001–021). They are in
`ml-pipeline/food/data/processed/phase6b/screenshots/` (not committed).

| # | Screen |
|---|---|
| 01 | My Plan with **"Level: Start · 3 sessions a week · 2 sets · from your plan days"** |
| 02 | Weekly review **Progress**: "Two weeks in a row … Level up: Start → Build (4 sessions a week)?" Approve / Not now |
| 03 | Approved: "Level: Build · 4 sessions a week · 3 sets", Undo (API: level build, days 4) |
| 04 | **Undo**: back to "Level: Start", History "proposed · approved · undone" (API: level start, days 3) |
| 05 | **Reduce**: "Injury risk was high in a session. Ease off: Build → Start?" |
| 06, 07 | **Simplify**: "You did 1 of 4 planned sessions … Build → Start?" + "What got in the way?" chips, then answered |
| 08 | **Calories**: "steady for 2–3 weeks on 2361 kcal. Try 2261 kcal (100 less, still within your limits)?" |
| 09 | **Keep**: "Steady week. Keep the plan as it is." |
| 10 | **One change per week**: a +2 reps change approved earlier this week → "(Not offered: you already have a plan change this week. One change per week.)" |
| 11, 12 | **Habit XP**: Gamification page card "75 / 150", entries "Habit: day logged (2+ meals) +10 XP", "Habit: protein target met +10 XP", "Habit: planned session done +15 XP" |

**Fixed during the run:** after Approve / Undo, the level badge kept the old level until a reload. The card now
re-reads the level after a level change.

## 7. Engine freeze and changed files

**Untouched:** the engine, validators, rep counting, scoring, XP rules (gamification catalog / engine / service /
router), sessions, the live workout page and the onboarding steps (checked against the diff).

**New files:**
- backend: `migrations/021_levels_weekly_habits.sql`, `app/coach/{levels,weekly,weekly_models,weekly_service}.py`,
  `app/habits/{__init__,service,router}.py`, `tests/test_phase6b.py`;
- frontend: `components/coach/WeeklyReviewCard.jsx`, `components/nutrition/HabitXpCard.jsx`, `utils/coach/levels.js`,
  `tests/phase6b.test.mjs`.

**Changed files:**

| File | Change |
|---|---|
| `app/main.py` | mounts habits |
| `app/coach/models.py` | `field` length 8 |
| `app/coach/router.py` | weekly-review endpoints |
| `app/coach/service.py` | sets / reps-only overlay; no per-exercise proposals for level users; approve / undo / reset apply level and calorie changes; one change per week on approve |
| `app/preferences/{models,service}.py` | level, `levels_active`; PUT returns the full view |
| `app/users/export.py` | weekly reviews in the export |
| `src/services/api.js`, `src/services/journeyService.js` | 3 calls |
| `src/utils/coach/planOverlay.js` | `readLevel` |
| `src/utils/workoutPlanGenerator.js` | `exerciseVolume` applies the level's sets |
| `src/pages/onboarding/WorkoutPlanPage.jsx` | My Plan: the weekly-review card for level users. This page also serves as the last onboarding screen; only the card swap changed, as in Phase 5. The onboarding steps (profile / mode / preferences) are untouched |
| `src/components/nutrition/FuelCheck.jsx` | the window note only on workout days |
| `src/pages/gamification/GamificationDashboardPage.jsx`, `src/pages/nutrition/NutritionPage.jsx` | the habit XP card |
| `docs/phase5-manual-test-checklist.md` | section I |

**Regression:** the QA suite has the same 4 known D-4 failures as before; every other test passes unchanged
(section 8).

## 8. Tests (final run, 2026-11-29)

| Suite | Result |
|---|---|
| Backend `pytest` | **425 / 425** (235 + QA 190). New `test_phase6b.py` 22: levels (first level from days, sets); the weekly review (each outcome, the calorie limits, safety on top, **every combination** of level × pain × sessions done × flat weight × progress × clearance × pregnancy × age × goal, so a struggling / skipping user is never offered a level up and a change is always ONE field); who gets levels (layer off / self → none, plan unchanged); first level read without writing; approve / undo of a level (days follow) and of calories; one change per week; no per-exercise proposals for level users; habit XP (amounts, once a day / session, idempotent, cache = ledger sum, weekly cap 150, revoke on delete, layer off = nothing and existing XP identical, nothing for eating less or weight lost) |
| Frontend `npm test` | **288 / 288** (new `phase6b.test.mjs` 3: level definitions, sets-only changes, level read only when active) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures as before (QA D-4); engine regression unchanged |
| Build | OK |
| Manual | [docs/phase5-manual-test-checklist.md](../../../docs/phase5-manual-test-checklist.md), section I (I1–I18) |

## 9. Limitations

- **Habit XP appears after the card syncs it** (Gamification page / Food log), not inside the session-save
  response, because the session save path isn't changed.
- **"Workout days" counts completed sessions per local day.** Custom sets count as training; the 60-s challenge
  doesn't.
- **The calorie step only acts above the 500 kcal limit;** at the default "lose" target it explains instead.
- **Levels change the plan's sets and days only.** Reps keep following the 4-week plan.
