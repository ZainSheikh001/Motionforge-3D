# Phase 5 plan: daily targets, Journey page, Adaptive Coach (for approval, nothing built yet)

**Date:** 2026-11-26 · **Status:** plan at Checkpoint 4b. Nothing is built until you approve it.

**Ground rules (unchanged):**
- The exercise engine, validators, rep counting and scoring are **not touched**. The Coach changes only the
  plan's target numbers (sets / reps), and only after the user approves each change.
- No invented numbers. Every constant below marked **[source]** gets its published reference (title, table,
  link) in `nutrition/targets_sources.md` **before** it is used. Any value I can't source is dropped or shown
  to you first.
- Photos never leave the browser (unchanged). Offline: weight logs and approvals go through the outbox.

## 1. Daily targets

**What the user sees:** a "Today's targets" card on the Food log: kcal, protein, carbs, fat, fibre. It
shows eaten / target with a bar, all editable, plus a short "how we calculated this" sheet.

**Calculation** (`utils/nutrition/targets.js`, pure, unit-tested):

1. **BMR, Mifflin-St Jeor** (1990) **[source]**: `10 × weight kg + 6.25 × height cm − 5 × age + s`, where
   s = +5 (male) or −161 (female).
   - Age, height and weight come from the existing profile.
   - **Sex isn't stored today.** It's asked once in the targets sheet (optional). If skipped, s = −78 (the
     midpoint), and the sheet says so.
2. **TDEE = BMR × activity factor.** The user picks a level; the default is suggested from `days_per_week`:

   | Level | Factor |
   |---|---|
   | sedentary | 1.2 |
   | light (1–3 days) | 1.375 |
   | moderate (3–5) | 1.55 |
   | very active (6–7) | 1.725 |

   These are the standard factors **[source]**.
3. **Goal:**
   - **lose:** TDEE − deficit. The deficit is 20 % of TDEE, **capped at 500 kcal / day**.
   - **maintain:** TDEE.
   - **gain:** TDEE + 10 %, **capped at +300 kcal / day**. **[source for each rule]**
4. **Safety floors (lose):**
   - The target is never below **BMR**, and never below a published minimum intake **[source]**.
   - A safe rate of loss is shown: at most about 0.5–1 % of body weight per week **[source]**.
   - If the user's own override would break a floor, it is saved but shown with a warning. The app never
     goes lower on its own.
5. **Protein:** g per kg of body weight by goal: maintain 1.2, gain 1.6, lose 1.6–2.0 **[source: ISSN
   position stand]**. **Fat:** 25–30 % of kcal; **carbs:** the rest. **Fibre:** 14 g per 1000 kcal **[source]**.
6. **The user can edit every target.** An edited value is kept, marked "set by you", and is not recalculated
   until reset.

**Storage (migration 018, additive):**
- `nutrition_profiles`: user_id PK, sex (nullable), activity_level, goal, the five optional overrides,
  updated_at.
- Row-level security like 016.

**API:**
- `GET / PUT /nutrition/profile`.
- `GET /nutrition/targets?date=`: returns targets + the inputs used. It is calculated, not stored.

## 2. Journey page (`/journey`)

1. **Weight log:**
   - one entry per local day (kg);
   - a quick-add on the page; the last value pre-filled;
   - offline through the outbox.
   - Table `weight_logs`: user_id, local_date, kg, UNIQUE (user_id, local_date); idempotent upsert.
2. **Progress chart:**
   - weight (dots) with a 7-day moving average (line);
   - the goal line, from profile weight and goal;
   - 4 / 12 / all weeks.
   - Recharts with `theme/chartTheme.js`, like Analytics.
3. **Calories eaten vs burned:**
   - **Eaten:** daily meal totals (existing `/meals/days`).
   - **Burned:**
     - resting = BMR;
     - **workouts = MET × weight kg × active hours**, from each completed session's `active_seconds`;
     - MET per exercise type from the **Compendium of Physical Activities (2024)** **[source: activity
       codes per exercise]**.

     The burn is shown as "≈ (estimate)", and the method is one tap away.
   - Daily bars (eaten vs target) and the workout burn as a separate series. No "net calories" claim beyond
     what the data supports.
4. **Weekly trend:** each week's average intake vs target, average protein, workouts done, weight change
   (from the moving average). Plain sentences such as "−0.4 kg this week, intake 92 % of target". Built only
   from real data, never invented (like Analytics).
5. **Empty and partial states:** "Log your weight to see the trend". Days without meals are shown as "no
   data", never as 0 kcal.

## 3. Adaptive Coach: plan target suggestions

**What it changes:** only the **plan's target sets / reps per exercise** (the numbers the Workout Setup reads
for "Today's plan"). It never changes the engine, validators, rep counting, scoring or XP.

**How targets change:**
- A new table `plan_adjustments`:
  - user_id, exercise, field (`sets` | `reps`), delta, from, to;
  - reason (text), inputs (JSONB snapshot);
  - status: `proposed` | `approved` | `rejected` | `expired`;
  - week_start, decided_at.
- `planVolume()` applies the **approved** deltas on top of the generated volume when the plan is shown or a
  set is started.
- "Reset to plan" removes them.

**When it runs:** on demand, when the user opens the Coach or My Plan, at most **one proposal round per
local week**. It reads the **last 7 days**: completed sessions (reps, accuracy, sets reached, rejected-rep
reasons, injury-risk level) + meal totals vs targets + the weight trend.

**Bounds (hard limits in code, unit-tested):**
- At most **±1 set or ±2 reps per exercise per week**, and one change per exercise per week.
- Never outside the plan's own range for the user's level (`GYM_WEEK_VOLUMES` / `ATHLETE_WEEK_VOLUMES`):
  - sets 2–5;
  - reps within the level's band.
- Each change shows its reason and the numbers behind it, e.g. "You reached all 3 sets of squats at 91 %
  form on 3 days; +2 reps (10 → 12)?". **Approve / Not now** on each one. Nothing changes without approval.

**Rules (first match wins, per exercise):**

| # | Situation (last 7 days) | Proposal |
|---|---|---|
| 1 | **Missing data:** < 2 completed sessions of the exercise, or meals logged on < 4 days | **No change**: "Not enough data this week" |
| 2 | **Big deficit:** average intake < 80 % of target, or > 500 kcal below TDEE, or weight falling faster than the safe rate | **No extra volume.** Only "hold" (or −1 set if rule 3 also applies). Shows "Eat closer to your target before adding volume" |
| 3 | **Struggling:** set completion < 60 %, or average accuracy < 60 %, or injury risk High, or ≥ 3 reps rejected for the same safety fault (e.g. knee valgus) | **−1 set** (never below 2) |
| 4 | **Ready:** every planned set reached on ≥ 2 days, average accuracy ≥ 85 %, injury risk Low, protein ≥ 80 % of target | **+2 reps** (or **+1 set** if reps are already at the top of the band) |
| 5 | Anything else | **Hold** (no proposal shown) |

**Safety:**
- Rule 2 overrides rule 4, so a user eating far below target never gets more volume.
- If any input is missing (no profile weight, no targets), the Coach proposes nothing and says what's missing.
- Proposals expire at the end of the week; approved changes stay until reset.

## 4. Order of work and checkpoints

1. **Sources first:** `targets_sources.md` with every **[source]** above. **Checkpoint 5a:** you check the
   numbers.
2. Migration 018 (nutrition_profiles, weight_logs, plan_adjustments) + API + backend tests.
3. Targets: `utils/nutrition/targets.js` + the targets card and sheet + unit tests (Mifflin-St Jeor examples,
   floors, caps, overrides).
4. Journey page: weight log (outbox), chart, eaten vs burned (MET), weekly trend + tests (moving average,
   MET maths, "no data" days).
5. Adaptive Coach:
   - `utils/coach/planAdjust.js` (pure rules, bounds) + approval UI + `planVolume` overlay;
   - tests: every rule, every bound, the deficit guard, missing data, one change per week, and a check that
     the engine files are not imported or changed (the test fails if `movementValidator` / `setTracker`
     counting changes).
6. Real-app run with screenshots, all suites, manual checklist. **Checkpoint 5.**

## 5. Open questions for you

1. **Sex for BMR:** ask it in the targets sheet (optional, midpoint if skipped), or add it to onboarding?
2. **Coach location:** the existing AI Coach page (`/coach`), My Plan, or both?
3. **Calories burned:** show the workout burn only, or also "resting + workouts" as the total daily burn?
