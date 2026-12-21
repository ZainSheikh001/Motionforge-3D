# Checkpoint 5: daily targets, Journey page, Adaptive Coach

**Branch:** `feature/nutrition-module` · **Date:** 2026-11-26 · **Plan:** [phase5_plan.md](phase5_plan.md),
with the answers from the Checkpoint 4b review · **Sources:** [targets_sources.md](../nutrition/targets_sources.md)

> **Migration 018 was applied on Supabase on 2026-11-26** (the team chose to skip the backup: the migration
> only adds tables). Checked after the run:
> - the 3 new tables exist, each with row-level security on and its owner policy;
> - the bounds constraints are on `plan_adjustments`;
> - existing data is unchanged: 32 users, 119 sessions, 32 profiles before and after.

## 1. Summary

| Part | What it does | Result |
|---|---|---|
| **Daily targets** | Food log card: calories, protein, carbs, fat, fibre (eaten / target), an edit sheet and "How we calculate" | Every number from a published source (section 2); never below BMR; deficit 500 kcal max; every value editable; "estimates, not medical advice" note |
| **Journey** (`/journey`) | Weight log (one per day, offline), weight + 7-day average, eaten vs target, workout calories **separately**, week by week | Days without meals show "no data", never 0; workout kcal never added to the budget |
| **Adaptive Coach** | Suggestions in **My Plan**, next to each exercise, Approve / Not now; AI Coach page shows only "N suggestions waiting" | Only plan sets / reps, ±1 set or ±2 reps per exercise per week, nothing without approval, full audit log, one-tap Undo, Reset to plan |
| **Feature flag** | `FEATURES.journey` | Off → no targets card, no Journey, no suggestions, the plan's generated sets × reps only |
| **Tests** | 54 backend (target maths, every Coach rule and bound, the no-data case, approve / reject / undo / reset, concurrency), 10 frontend (overlay, outbox, flag), 1 export | Backend **361 / 361**, frontend **276 / 276**, QA 439 / 443 (the same 4 known D-4 failures), build OK |

## 2. Daily targets: the numbers and their sources

Full quotes and links are in [targets_sources.md](../nutrition/targets_sources.md). Code:
`motionforge-backend/app/nutrition/targets.py` (pure, unit-tested).

| Step | Rule | Source |
|---|---|---|
| Resting needs (BMR) | 10 × kg + 6.25 × cm − 5 × age **+ 5** (male) / **− 161** (female) | Mifflin et al. 1990, [doi:10.1093/ajcn/51.2.241](https://doi.org/10.1093/ajcn/51.2.241) |
| Sex not given | **− 78**, the average of the two equations; the screen says so | derived from the same paper |
| Daily needs (TDEE) | BMR × **1.53** light · **1.76** active · **2.25** vigorous | FAO/WHO/UNU 2004, [Tables 5.1 / 5.3](https://www.fao.org/4/y5686e/y5686e07.htm) |
| Lose | TDEE − **500**, never below BMR | NHLBI 1998 (500–1,000 kcal / day), [AFP summary](https://www.aafp.org/afp/2000/0615/p3615.html) |
| Safe rate shown | **0.5–1 %** of body weight a week (lose), 0.25–0.5 % (gain) | Helms et al. 2014, [doi:10.1186/1550-2783-11-20](https://doi.org/10.1186/1550-2783-11-20); Iraki et al. 2019 |
| Gain | TDEE **+ 10 %** | Iraki et al. 2019, [doi:10.3390/sports7070154](https://doi.org/10.3390/sports7070154) |
| Protein | **1.4** g / kg (maintain), **2.0** g / kg (lose, gain) | ISSN position stand 2017, [doi:10.1186/s12970-017-0177-8](https://doi.org/10.1186/s12970-017-0177-8) |
| Fat / carbs | fat **25 %** of kcal (AMDR 20–35 %), carbs the rest | IOM DRI, [Dietary Guidelines App. 7](https://webharvest.gov/congress115th/20190108210326/https://health.gov/dietaryguidelines/2015/guidelines/appendix-7) |
| Fibre | **14 g per 1000 kcal** | IOM DRI (same appendix) |
| Workout kcal | MET × kg × active hours; squat / push-up **3.0** (02056), curl / row / side bend **3.5** (02054) | [2024 Adult Compendium](https://pacompendium.com/conditioning-exercise/) |

**Changed from the plan, because a number had no source I could find:**
- the 1.2 / 1.375 / 1.55 / 1.725 activity factors (common in calculators, no primary paper) were replaced by FAO's;
- "20 % of TDEE" for the deficit and the "+300 kcal" gain cap were dropped.

**What the user sees:**
- "Sex" is optional, with "Prefer not to say".
- Suggested activity (3–4 plan days → light, 5 → active) and goal (from the workout goal) are only defaults.
- Any target can be typed in ("set by you"). A calorie value below BMR is saved with a red warning; the app never
  goes that low on its own.
- Onboarding and the users module are unchanged, as you asked.

Worked example (from the app, screenshot 3): 72.3 kg, 175 cm, 25 y, female, light →
BMR 1531 kcal, × 1.53 = **2342 kcal**, protein 101 g, fat 65 g, carbs 338 g, fibre 33 g.

## 3. Journey

- **Weight:** one value per local day (`PUT /weights/{date}`, an idempotent upsert).
  - Offline, it waits in an outbox: several saves of one day collapse into the latest, and it is sent once.
  - Dots = logs, line = 7-day average on a real time axis.
  - The trend is a least-squares line over 14 days, shown once two logs are ≥ 5 days apart.
- **Calories eaten vs target:** daily bars + the target line. Days without meals have no bar ("no data, not 0").
  The target is today's (targets aren't stored per day; see limitations).
- **Workout calories:** a separate chart, "≈ estimate", with a Method sheet. Only completed sessions, using their
  **active** time, so rest between sets doesn't count; posture analysis is not counted. **Never added to the food
  budget**, and no resting calories are added either: the activity level covers them.
- **Week by week:** sentences only from real data, e.g. "−0.2 kg this week, intake 97 % of target (4 days
  logged), protein 104 g a day, 7 workout sessions".

## 4. Adaptive Coach

**What it can change:** only the plan's target **sets / reps per exercise**.
- `plan_adjustments` rows hold the proposal and its audit trail.
- The app adds the **approved** deltas on top of the generated volume (`exerciseVolume` →
  `utils/coach/planOverlay.js`), clamped to sets 2–5 and the level's reps band.
- My Plan and Workout Setup's "Today's plan" read it.
- The exercise engine, validators, rep counting, scoring and XP are untouched; a test fails if the Coach code ever
  imports them.

**When it runs:** when My Plan or AI Coach opens. At most one suggestion per exercise per local week; the same row
is returned for the rest of the week, even after an undo. It reads the last 7 days of the user's own data.

**Rules, first match wins** (`motionforge-backend/app/coach/rules.py`):

| # | Situation | Result |
|---|---|---|
| 0 | No weight / height / age | Nothing ("Add your … in your profile") |
| 1 | < 2 completed sessions of the exercise, or meals logged on < 4 days | Nothing ("Not enough data this week …", naming only what's missing) |
| 2 | Intake < 80 % of target, or > 500 kcal below TDEE, or weight falling > 1 %/week | **No extra volume:** hold, or −1 set if rule 3 also applies |
| 3 | Sets finished < 60 %, or accuracy < 60 %, or injury risk High, or ≥ 3 reps rejected for one safety fault | −1 set (never below 2) |
| 4 | Every planned set reached on ≥ 2 days, accuracy ≥ 85 %, injury risk Low, protein ≥ 80 % of target | +2 reps (+1 set if reps are at the top of the band) |
| 5 | Otherwise | Hold |

**Bounds:**
- ±1 set or ±2 reps exactly.
- Sets 2–5; reps within the level's band.
- Checked in the rules, again on approve (server), by a CHECK constraint in the table, and by the overlay's clamp.
- An exhaustive test over every sets / reps value confirms no proposal leaves the bounds, and that none adds volume
  after a big deficit.

**Decisions:**
- Approve, Not now, Undo (approved → undone; rejected → waiting again, while its week lasts), and Reset to plan.
- Every row keeps old → new, the reason, the numbers behind it (`inputs`) and dated events
  (proposed / approved / rejected / undone / reopened / reset / expired); nothing is deleted.
- Last week's unanswered suggestions expire.

**Where:**
- **My Plan:** each plan exercise with its current target and, beside it, the suggestion with Approve / Not now,
  plus History and Reset to plan.
- **AI Coach page:** only "N plan suggestions waiting" → My Plan.

## 5. Real-app run (screenshots)

Local backend on a throwaway database (migrations 001–018), Vite dev, Chrome. One demo account seeded through the
real API: a profile, 7 days of meals, 14 weight logs over 3 weeks, and squats with every planned set reached on
2 days at 92 % plus one push-up session.

Screenshots: `ml-pipeline/food/data/processed/phase5/screenshots/` (not committed, like earlier checkpoints).

| # | Screen | What it shows |
|---|---|---|
| 1, 4 | Food log + targets card | 1726 / 2342 kcal eaten, bars per nutrient, the estimates note |
| 2 | Targets sheet | Sex (Prefer not to say / Female / Male), activity, goal, your own values |
| 3 | How we calculate | The worked example in section 2 |
| 5 | Journey | Weight dots + average (−0.52 %/week), eaten vs target, workout kcal separately (27 / 9 / 27 kcal), week by week |
| 6 | Workout calories method | MET values, codes, formula |
| 7 | AI Coach | "1 plan suggestion waiting" |
| 8 | My Plan, Coach | Squat: "You reached all 3 sets of squats on 2 days at 92 % form; +2 reps (8 → 10)?" with Approve / Not now; the others "Not enough data …" |
| 9 | Approved | Squat 3 × 10 "Coach +2 reps", Undo; toast "Plan updated: Squat 8 → 10 reps" |
| 9b | Workout Setup | Today's plan "3 × 10", Next: Set 1 of 3 · 10 reps: the approved target reaches the workout |
| 10 | Undone + History | Back to 3 × 8; "Squat: reps 8 → 10 · Undone … suggested · approved · undone" |

The API afterwards: `deltas: {}`, status `undone`, events `proposed → approved → undone`.

**Bugs found by the run, fixed:**
1. The targets sheet opened inside the card: the glass card's `backdrop-filter` traps a fixed-position modal.
   The sheets are now rendered outside the card.
2. Two reviews at the same moment (React dev mode, or AI Coach and My Plan together) hit the
   one-per-exercise-per-week key and returned a 500. The second now returns the first one's row. A test sends 4
   at once.
3. "Not enough data" listed parts that were fine ("meals logged on 7 of 4 days"); it now names only what's
   missing.

## 6. Tests

| Suite | Result |
|---|---|
| Backend `pytest` | **361 / 361** (incl. `test_phase5_targets.py` 19, `test_phase5_coach.py` 35, export +1) |
| Frontend `npm test` | **276 / 276** (incl. `phase5.test.mjs` 10; 2 flag tests updated for the new `journey` flag) |
| QA `npm run test:qa` | 439 / 443: the same 4 `UF-bound-end` failures as before (QA D-4); the flag case updated |
| Build | OK |
| Manual | [docs/phase5-manual-test-checklist.md](../../../docs/phase5-manual-test-checklist.md) (targets, Journey, no-data cases, approve / reject / undo / reset, flag, privacy) |

**What the tests cover:**
- **Target maths:** both Mifflin equations, the −78 average, FAO factors, the 500 kcal deficit over many profiles,
  the BMR floor, +10 %, protein, fat, fibre, overrides, a below-BMR warning, bad inputs.
- **Coach:** every rule including each struggling trigger, never below 2 sets, the top-of-band → +1 set, the
  maximum, each "hold" reason, missing inputs, the no-data variants, and the deficit guard with and without
  struggling.
- **API (integration):** propose once per week, approve, double approve (409), undo with the audit trail, reject →
  undo → waiting again, reset, other users get 404, expiry, validation, and 4 reviews at once.
- **Frontend:** the overlay's clamps, a per-user cache, one exercise changed and the others not, the flag off, and
  the weight outbox (offline, latest value wins, sent once).

**Changed from the plan:** the target maths and the Coach rules run on the **backend**
(`app/nutrition/targets.py`, `app/coach/rules.py`), not in the planned JS modules
(`utils/nutrition/targets.js`, `utils/coach/planAdjust.js`).
- That gives one source of truth next to the data, like gamification.
- The server re-checks the bounds on approve.
- The app only renders. The targets screen is cached for offline viewing.

## 7. Changes to existing code (small, all behind the flag)

- `workoutPlanGenerator.js`: `exerciseVolume` / `planRepsBand`; each exercise in a day's schedule carries its own
  volume (the generated one when nothing is approved or the flag is off).
- `WorkoutSetupPage.jsx`: "Today's plan" uses that exercise's volume (2 lines).
- `WorkoutPlanPage.jsx`: the Coach card, and the Day view shows each exercise's own volume.
- `CoachPage.jsx`: the waiting card.
- `NutritionPage.jsx`: the targets card and a Journey button.
- `App.jsx`, `navConfig.js`, `features.js`: the route, the nav item and the flag.
- `users/export.py`: `weights`, `nutrition_profile`, `plan_adjustments`.

Not touched: the engine (`movementValidator`, `movementSession`, `setTracker`, scoring), gamification, sessions,
onboarding, users / profile.

## 8. Limitations

- **The targets are estimates.** Equations fitted to groups; the app says so on the targets card, the sheet and
  Journey.
- **One target for every day:** the eaten-vs-target chart uses today's target for past days. A change of weight or
  goal redraws the line for the past too.
- **Workout calories are rough:** two MET values for five exercises, from the camera's active time. Effort,
  weights and rest aren't measured.
- **The Coach looks at 7 days only** and needs meal logging. People who don't log food get no suggestions, by
  design.
- **Approvals need a connection** (the server checks the bounds). Weight logs work offline.
- Migration 018 is applied on Supabase (2026-11-26).
