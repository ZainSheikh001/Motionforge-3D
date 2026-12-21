# Nutrition v2 MVP: build plan (PLAN ONLY, nothing built)

**For:** the MotionForge team and supervisor.
**Status:** plan, revised after the Checkpoint 5b review (2026-11-29). Nothing here is built until approved.
**Effort:** my estimates in developer-days for one developer who knows this codebase (design + code + tests +
docs + screenshots). They are estimates, not measurements.

**Ground rules (every item):**
- **ENGINE FREEZE:** the exercise engine, validators, rep counting, scoring and existing XP rules don't change.
- **The onboarding module is not touched:** nutrition setup is a separate flow (§1).
- No photo, video or landmark leaves the browser.
- Every number has a published source (quote + link, in `ml-pipeline/food/nutrition/targets_sources.md`) or is
  labelled a **design choice**.
- Supabase is backed up (`scripts/backup_db.py`, restore-tested) and the team is told **before** each migration.
- Everything sits behind feature flags.
- Unit tests for every rule, integration tests for every endpoint, a manual checklist for every screen.
- Every new suggestion goes through the 5b safety rules (age, BMI, pregnancy, health check).
- **Rehab is a separate project** and nothing below depends on it. Training styles stay Gym / Athlete / Posture.

## MVP at a glance

| Checkpoint | Contents | Migration | Estimate |
|---|---|---|---|
| **6a** | Nutrition layer switch · **Set up nutrition** flow (goal, cuisines + diet rules, routine → workout window) · Guided + "I'll manage my own plan" · fuel check | 020 | **9–10 days** |
| **6b** | Weekly levels Start / Build / Strong · diagnose-then-act weekly review · new XP sources | 021 | **10–11 days** |
| **6c** | Meal template library · daily meal plan · What should I eat? · Swap meal · "I ate something else" re-plan | 022 | **12–13 days** |
| | **Total** | | **≈ 31–34 days** (was 49–50) |

**Deferred (not in the MVP):** Self-directed analytics, "My foods", the cuisine fallback, balance activities,
quests, .ics files, athlete training-day carbs, push notifications. Section 5 records what each one still needs.

## 0. What the MVP reuses

| Existing piece | Reused for |
|---|---|
| `food_items` (63 foods, sourced per-100 g values, servings) | Meal templates are built from it, so their nutrients inherit its sources |
| Meal log + outbox (offline, idempotent `client_meal_id`) | Logging a planned or swapped meal; "I ate something else" |
| `targets.py` + `target_history` + safety rules | Meal-plan targets; the calorie step in the weekly review stays inside the existing limits |
| `health_screenings` (019) | The Set up flow links to it; the weekly review's pain branch shows its advice |
| Coach: `rules.py` (pure), `plan_adjustments` (bounded, approval, audit, undo) | The weekly review keeps the same approval flow, with new fields |
| `workoutPlanGenerator.js` (3 / 4 / 5 day plans), `planOverlay.js`, `setTracker.js` | Levels map onto `days_per_week`; planned-session completion |
| XP ledger (`UNIQUE user, source, source_id`), `sync` with revoke | New XP sources, idempotent and revocable |
| Journey (7-day average weight, weekly trend) | "Weight flat" in the weekly review |

---

## Checkpoint 6a: set-up and style (9–10 days)

### 6a-1. Nutrition layer switch (1 day)

- **Setting:** `user_preferences.nutrition_enabled` (default off for existing users; the Food log stays reachable
  as today while the `nutrition` flag is on).
- **The first time it's switched on**, it opens **Set up nutrition** (§6a-2). It's also reachable from Settings →
  Nutrition & health.
- **Off:** no Food log card on the Dashboard, no nutrition inputs to the Coach (it runs "based on workouts only",
  as built in 5b).
- **Tests:** switch on → setup opens once; off → no nutrition calls; the training app is unchanged.

### 6a-2. Set up nutrition flow (5 days)

A separate route `/nutrition/setup` with 4 short steps. Every step can be skipped and finished later.
`setup_done` is stored.

1. **Goal:** lose / maintain / gain, with the 5b safety rules applied (under 18 maintain only, BMI < 18.5 no
   "lose", 65+ default maintain). Saves to `nutrition_profiles` (exists).
2. **Cuisines + diet rules:**
   - cuisines: South Asian, global basics;
   - rules: halal, vegetarian, no beef, no pork, allergies (a checklist of common allergens plus free text);
   - **never assumed from country or language:** nothing is preselected.
3. **Routine:** wake time, work / study hours, usual meal times, preferred workout time.
4. **Suggested workout window:**
   - the preferred time if it fits the routine;
   - otherwise the first free slot of the session length that doesn't overlap work hours or a meal time.
   - It's a **design choice**, written as a pure function with tests. The user can edit it.
   - In-app reminder banner only: no push, no .ics (deferred).
5. The health check (5b) is linked from the last step if not yet answered.

**Data (migration 020):** `user_preferences (user_id PK, nutrition_enabled, setup_done, cuisines TEXT[],
diet_rules TEXT[], allergies TEXT[], wake_time TIME, work_start TIME, work_end TIME, meal_times JSONB,
workout_time TIME, workout_window JSONB, coaching_style, level, updated_at)`, with owner RLS, export and cascade
deletion like 018 / 019.

**API:** `GET / PUT /preferences` (partial update), `POST /preferences/workout-window` (the calculation, for a
live preview).

**Tests:**
- the window: overlaps, night shifts, no free slot → the preferred time with a note;
- diet rules stored as given, nothing inferred;
- each step saves on its own;
- the export contains the preferences;
- a deleted account removes them.

### 6a-3. Guided + "I'll manage my own plan" (1.5 days)

- **Guided (default):** today's behaviour. The weekly review (6b) proposes, the user approves.
- **"I'll manage my own plan"** (a switch in Settings and the setup flow, for experienced users):
  - the user picks level and days;
  - the Coach and weekly review show **insights only** (the same diagnosis sentence, no Approve button);
  - no `plan_adjustments` rows are created;
  - **no extra analytics** in the MVP (deferred).
- **Tests:** manage-own → no proposal rows ever; switching back resumes proposals next week.

### 6a-4. Fuel check before a workout (2 days, never blocks)

When Start is pressed on Workout Setup:
- **No meal logged in the last few hours:** a dismissible sheet: "Anything since 2 pm? [Add] [Skip]". 2 pm is the
  last logged meal time.
- **Long gap:** suggest a small snack (6c templates tagged snack; before 6c, a plain sentence).
- **Big meal logged within the last hour or so:** "You've just eaten: you could start a bit later."
- **Skip starts the workout at once,** the sheet shows at most once per session, never in Posture mode, never on
  the live page.

**Source status:**
- The ISSN nutrient-timing position stand (Kerksick et al. 2017, [PMC5596471](https://doi.org/10.1186/s12970-017-0189-4))
  supports the idea qualitatively: "it is commonly recommended to consume snacks or meals high in carbohydrate
  (1–4 g/kg/day) for several hours before higher-intensity" exercise.
- It gives no gap in hours for ordinary training, so **the gap and "big meal" thresholds are design choices**,
  labelled in code and in the report. The app never tells the user how many grams to eat before training.

**Tests:** each branch; Skip → `/workout/live` with no delay; the engine and live page untouched (a guard test
checks that no engine file is imported).

---

## Checkpoint 6b: weekly levels and review (10–11 days)

### 6b-1. Weekly levels Start / Build / Strong (3 days)

- **Start = 3 sessions a week, Build = 4, Strong = 5.** The session counts are a **design choice**, mapped onto
  the existing 3 / 4 / 5 `days_per_week` plans, so `planDays` / `planVolume` / `setTracker` keep working unchanged.
- **Why 3 or more sessions** (the background, not a claim that the plan meets the guideline):
  - WHO 2020 (Bull et al., Br J Sports Med 2020, PMID 33239350): "All adults should undertake 150-300 min of
    moderate-intensity, or 75-150 min of vigorous-intensity physical activity".
  - The WHO/Europe fact sheet: "Include muscle-strengthening activities at least 2 times per week."
  - The app does not claim WHO compliance, because short sessions may not add up to 150 minutes.
- **Suggested level:** from two training-history questions (the health check's "planned exercise most weeks for 3
  months?", plus "days a week in the last month: 0–1 / 2–3 / 4+") and the first full week's results.
  - Start unless active and the first week reached every set at ≥ 85 % form (today's Coach "ready" threshold).
    Then Build is offered.
  - Strong only through the weekly review.
  - The thresholds are design choices.
  - **No separate baseline test workout** in the MVP (it was cut to save scope).
- **Data:** `user_preferences.level` (020); a level change writes `days_per_week` through the existing profile
  endpoint.
- **Tests:** suggestion per answer combination; never Strong at the start; level ↔ days mapping; the engine is not
  imported.

### 6b-2. Diagnose-then-act weekly review (5 days)

Once a week (the user's local Monday, on Dashboard / My Plan), extending `rules.py`: pure, with the same
approval, audit trail and undo. **First match wins, in this order:**

| # | Diagnosis | Proposed action (the user approves) |
|---|---|---|
| 1 | **Pain or injury:** injury risk High in a session, ≥ 3 reps rejected for one safety fault (today's rule 3), or the user answers "pain" in check-in #2 | **Reduce:** −1 set (as today) or a lower level; show the health-check advice; never an increase that week |
| 2 | **< 60 % of planned sessions done** (the existing 60 % threshold) | **Simplify:** one level down or one fewer day; **ask why** with one tap (time / tired / pain / motivation / other). "Pain" sends the user to row 1 next time |
| 3 | **Sessions done but weight flat for 2–3 weeks** (7-day average change within the safe-rate band, S5 / S6), goal lose or gain | **Small calorie adjustment** within the existing limits (never below BMR, deficit ≤ 500 kcal / day, surplus ≤ 10 % of TDEE). Step size: a design choice. Needs ≥ 2 weight logs a week; otherwise "log your weight" and no change |
| 4 | **Progressing for 2 weeks** ("ready" in both weeks, no row 1 or 2 diagnosis) | **Offer a level up** (Start → Build → Strong), one level per review |
| 5 | Otherwise | Hold |

- **Never level up a user who is failing.** Row 4 can only match when rows 1 and 2 didn't, in that week and the
  previous one. An exhaustive unit test checks every combination.
- **The 5b gates still apply:**
  - the health check advises clearance → no increase or level up;
  - pregnancy → no level up and no calorie change;
  - 65+ → level up at most every 2 weeks.
- **"I'll manage my own plan" users** see the diagnosis as an insight only.

**Data (migration 021):**
- `plan_adjustments.field` gains `level` and `kcal` (bounds in a CHECK, like 018);
- `weekly_reviews (user_id, week_start, diagnosis, answer, created_at)`, unique per user and week.

**API:** `POST /coach/weekly-review` (diagnosis + proposal) and `POST /coach/weekly-review/{week}/answer`. The
existing approve / reject / undo endpoints are reused.

**Tests:** each row and the order; the never-level-up-while-failing guard; the calorie step never crosses the
floors; undo of a level and of a kcal change; one review per week; the 5b gates.

### 6b-3. New XP sources (3 days; existing XP unchanged)

| `source` | `source_id` | Awarded when |
|---|---|---|
| `habit` | `log_day:<local date>` | **2 or more meals** logged that local day |
| `habit` | `plan_session:<group_id>` | the planned session's last set reached (`target_reached`, existing field) |
| `habit` | `protein:<local date>` | the day's protein ≥ the target in effect that day (`target_history`) |

- **Amounts and a small daily cap for `habit` XP are design choices,** fixed with the team before coding. Habit XP
  sits outside the session daily cap, like badges.
- **Never** XP for eating less, for weight lost or for a deficit. **No penalties.**
- **How it fits the ledger:**
  - Migration 021 widens the `xp_events.source` CHECK to allow `habit`.
  - `UNIQUE (user_id, source, source_id)` keeps awards idempotent.
  - One new `sync` step reconciles habit events with the facts. A deleted meal day gets a `revoke` row (the same
    pattern as badges); rows are never edited.
- **Session XP, levels, badges and the leaderboard rules are unchanged.** A backfill comparison test checks that
  existing users' session XP totals are identical.
- **Tests:** idempotency; revoke on delete; a big deficit / weight loss gives no XP; the existing totals are
  unchanged.

---

## Checkpoint 6c: meal plans (12–13 days)

### 6c-1. Meal template library (4 days, half of it data work)

- **40–60 templates:** South Asian (from today's 63 foods) + global basics. Common foods such as eggs, bread,
  oats, rice, fruit, milk, yoghurt and chicken are added to `food_items` from the same sources as the 016 / 017
  seed (USDA FoodData Central / PK food tables), each with its source.
- Each template = foods + grams; nutrients are **computed from `food_items`, never typed in**.
- Tags: cuisine, meal type (breakfast / lunch / dinner / snack), diet (halal, vegetarian, contains beef / pork),
  allergens.
- A teammate who knows each cuisine checks the dishes; the report lists who checked what.
- **Data (migration 022):** `meal_templates (id, name, cuisine, meal_type, tags, items JSONB)` (+ seed),
  `template_feedback (user_id, template_id, likes, dislikes, hidden)`, `meal_plans (user_id, local_date, slots
  JSONB)`.

### 6c-2. Daily plan, What should I eat?, Swap, "I ate something else" (8–9 days)

- **Daily meal plan:** one template per meal slot (from the user's meal times), after the diet-rule filters,
  chosen to land near the day's targets. A greedy search, scaled portions; deterministic per user and day.
- **What should I eat?** The best template for the next slot, given what is already logged today.
- **Swap meal:** 3 alternatives, scored as:
  - closeness in kcal and protein (high weight), carbs and fat (medium);
  - a variety penalty (eaten in the last N days);
  - a preference bonus (likes);
  - "Don't suggest again" hides a template.

  Portions are scaled, and the rest of the day is rebalanced. **All weights are design choices** in one constants
  file, unit-tested.
- **"I ate something else":** log what was eaten (photo / text, existing); the remaining slots are re-planned
  around it.
- **The hide-calories setting (5b) is respected:** cards show protein and the meal, not kcal.
- **Logging a planned meal** uses the existing meal record and outbox (offline, idempotent).
- **API:** `GET /meal-plan?date=`, `POST /meal-plan/swap {slot}`, `GET /meal-plan/next`, `POST /meal-plan/replan`,
  `POST /templates/{id}/feedback`.
- **Tests:**
  - the scoring order;
  - **diet rules never violated** (a property test over every template × rule);
  - portions within the food table's serving limits;
  - a re-plan keeps the day within targets ± a tolerance;
  - "don't suggest again" is respected;
  - pregnancy (targets off) → plans without numbers.

---

## 4. Sources checked for this plan (2026-11-29)

| Source | Status | Used in the MVP? |
|---|---|---|
| **WHO 2020 guidelines, NCBI Bookshelf NBK566048** (older adults: multicomponent balance + strength on 3+ days) | **Not verified:** NCBI returned a CAPTCHA page and the WHO IRIS PDF returned 403 to my tools. The abstract (PMID 33239350) confirms "150-300 min … moderate-intensity" only | Only as background for 6b-1 (150–300 min, verified). The older-adult "3+ days" is **not used**; balance activities are deferred |
| **Thomas, Erdman, Burke 2016, "Nutrition and Athletic Performance"** (ACSM / AND / DC; PMID 26891166, 26920240) | **Partly:** the abstracts confirm "guidelines for the appropriate type, amount, and timing of intake". The g/kg/day carbohydrate ranges by training load are **not verified** (full text behind the publisher) | No: athlete training-day carbs are deferred; today's targets stay |
| **ISSN position stand: nutrient timing (Kerksick et al. 2017, PMC5596471)** | **Partly verified:** "consume snacks or meals high in carbohydrate (1–4 g/kg/day) for several hours before higher-intensity" exercise; protein "0.25–0.40 g/kg body mass/dose … every three to 4 h" | 6a-4 fuel check: qualitative support only; the gap thresholds are **design choices** |
| **Otago Exercise Programme** (Campbell et al. 1997 BMJ, PMID 9366737; Thomas et al. 2010 Age Ageing, PMID 20817938) | **Partly verified:** "a strength and balance retraining programme designed to prevent falls in older people living in the community"; falls "152 … control" vs "88 … exercise" (women 80+); "reduced fall rates (incidence rate ratio = 0.68 …)" (65+). The frequency / duration / walking parts are **not verified** | No: balance activities are deferred |

To finish before the deferred items are built: read the full WHO guideline (NBK566048 or the WHO IRIS PDF) and
the full Thomas 2016 / Otago texts. Whoever can open them (a library login) can paste the exact sentences in;
until then those parts keep today's behaviour.

## 5. Deferred items: what each still needs

| Item | Needs before building |
|---|---|
| Self-directed analytics | A design of which charts; reuse Analytics / Journey |
| "My foods" | Per-user food table + the existing density check; ≈ 3 days |
| Cuisine fallback (nearest pack) | More packs first |
| Balance activities (older adults) | Verified WHO "3+ days" + Otago dose (section 4); timer-based, outside the engine; ≈ 4 days |
| Quests | Reuse the weekly-challenge catalog; ≈ 2 days |
| .ics reminders | Browser-built calendar file; ≈ 1 day |
| Athlete training-day carbs | Verified g/kg ranges (Thomas 2016 full text); ≈ 2 days |
| Push notifications | Out of scope (PWA rule in CLAUDE.md) |

## 6. Risks

- **Template quality** decides whether meal plans feel useful. The cuisine check is on the critical path of 6c.
- **Weekly review data:** "weight flat" needs regular weight logs; without them the row says so and changes
  nothing.
- **A long setup flow loses users:** 4 skippable steps, and setup can be finished later from Settings.
- **New personal data** (diet rules, allergies, routine): owner-only RLS, in the export, deleted with the account
  (as in 018 / 019).
- **XP fairness:** habit XP must never reward restriction. A dedicated test feeds a deficit and checks no XP.
- **Estimates:** ± 20 %. The largest uncertainty is 6c's template data.
