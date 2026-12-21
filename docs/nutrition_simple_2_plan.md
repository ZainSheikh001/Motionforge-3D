# Nutrition simple 2: plan (no code yet)

Branch `feature/nutrition-simple-2`, from `main` at `c778123`. The engine freeze and the team rules apply. No migrations
and no Supabase writes. No push or merge: you do that.

This plan covers four items. They will be built in the order 2 → 4 → 1 → 3, with a report after each.

> **Two things in the brief don't exist on this PC: `CLAUDE.local.md` and `venv311`.** I'll follow the rules in
> `docs/HANDOVER.md` and `CLAUDE.md`, and run the backend with `motionforge-backend/venv` using
> `--ignore tests/test_analytics.py`. If `venv311` is set up on your partner's PC, he should use it there.

## Item 2: the "Strong → Build?" weekly review for a brand-new account

**Cause.** `coach/weekly_service.gather()` always judges the last 7 days (`today − 6 … today`) without checking whether
the account existed then. A new account has done 0 sessions in that window. Its level comes from `days_per_week`
(5 days a week = Strong), so the rule "under 60 % of planned sessions" fires on day one with "You did 0 of 5 planned
sessions last week. Strong → Build?". `review()` then **stores** that review for the week, so it stays until next
Monday.

**Fix (backend, Coach only, not the engine):**

- **Start date.** It is the earliest of:
  - the account's `users.created_at`;
  - the user's first saved workout.

  Seeded accounts have back-dated workouts, so the demo keeps its history.
- **No review in the first week.** If the start date is later than `today − 6` (no full plan week yet), `review()` returns
  `review: null` and `first_review_on: <date>`. It **writes nothing** and makes no suggestion, so the real review is
  made once the first full week has passed.
- **What the card shows.** `WeeklyReviewCard` shows "Your first weekly review is on <date>. Do your plan workouts until
  then." in place of an outcome.

**Files:**
- `motionforge-backend/app/coach/weekly_service.py`
- `motionforge-frontend/src/components/coach/WeeklyReviewCard.jsx`

**Tests:**
- Backend: a new account gets no weekly suggestion and no stored review. A user created today with back-dated workouts
  (the same as the existing 6b tests and the demo) still gets a review.
- Frontend: the first-week text is shown.

**Demo check.** On a LOCAL database only, I'll restore the demo from the latest backup with `mf_move`. The review must
still be "Level up: Start → Build", with squats held at 2 × 8 while knee risk is Medium.

**Estimate:** about 1 h.

## Item 4: Session config for Workout + Nutrition users

**Workout + Nutrition users see two options:**

| Option | What it does |
|---|---|
| Today's plan | The Coach's sets and reps, fixed. Counts toward the plan. |
| Custom sets & reps | A free workout: earns XP, doesn't count toward the plan. |

- "Max reps in 60 s" is hidden for them (hidden, not deleted).
- For an exercise that isn't in today's plan, they get Custom only.
- Workout-only users keep all three options, unchanged.

**How.** `utils/setTracker.js` (`setupChoices`) is set tracking, which the freeze covers, so I **don't edit it**. A new pure
helper, `utils/nutrition/usageMode.js → sessionOptions({ nutritionOn, choices })`, removes `'challenge'` from what
`setupChoices` returns. `WorkoutSetupPage.jsx` renders from that result. If the remembered choice was `challenge`, the
default is Today's plan when the exercise is in it, otherwise Custom.

**Files:**
- `motionforge-frontend/src/utils/nutrition/usageMode.js`
- `motionforge-frontend/src/pages/workout/WorkoutSetupPage.jsx`
- No change to the live workout page, the engine or `setTracker`.

**Report only: does any gamification rule need a 60-s session? No.**
- No badge, challenge or XP rule uses `source = 'challenge'` (`gamification/catalog.py` and `engine.py`).
- The only special case is that a 60-s session, like any single session, keeps base XP 50 (`engine.base_xp`). Hiding the
  option changes no rule.
- The 60-s personal best (`mf_pb_60s:<user>`) is a frontend Athlete feature, so it simply won't be shown to nutrition
  users.
- Gym mode never offered the 60-s option. With item 3's default (Gym), new nutrition users wouldn't see it anyway.
  Item 4 matters for existing nutrition users who are in Athlete mode.

**Tests:** a nutrition user gets 2 options; a workout-only user gets 3 (Athlete) or 2 (Gym, unchanged); an exercise not in
today's plan gives a nutrition user Custom only.

**Estimate:** about 30 min.

## Item 1: Meal plan = show only (today + week)

### How a day's plan is generated (new, read-only)

New backend function: `meals/service.py → static_day(user, date)`. Its pure core is
`meals/planner.py → plan_static(...)`. It reuses the existing logic: `rules.template_allowed`, `planner.fit` (portion
scaling 0.75–1.5×) and `planner.rank`. The inputs are:

- the user's allowed templates (cuisines + Global basics, diet rules, allergies, and "Don't suggest again" marks
  already saved);
- the day's target (see Limits below), split 25 / 35 / 10 / 30 %.

It **ignores** meals logged, slots chosen, the "picks" history and the "eaten in the last 2 days" penalty. That's why
logging food never changes the plan.

**No meal repeats within 3 days, worked out without stored state (as built; replaces the 3-group idea, whose
fallback let unlabelled repeats through with strict diets):**

1. **One order per meal type.** For each meal type (breakfast, snack, main), the user's allowed meals that fit the slot
   (the 6c oversize rule; mains use the smaller of the lunch and dinner targets) are put in a fixed order:
   `sha1(user_id | template_id)`.
2. **Day n takes the next meals.** Breakfast and snack take index `n`; lunch and dinner take `2n` and `2n + 1`, all
   modulo the list length (`n` = the date's ordinal). Any 3 days in a row therefore use different meals whenever the
   type has at least 3 meals (6 mains).
3. **Too few meals.** A repeat can't be avoided, and the slot is marked `repeat: true`, shown as "repeated: few meals fit
   your food choices". The label compares with the two previous days' **final** picks.
4. **Portions.** The chosen meal is portioned to its slot with the 6c `planner.fit`.
5. **No meal of a type allowed.** The 6c lighter-option fallback is used, labelled.

**Measured over 60 days:**

| Food choices | Meals that fit | Repeats |
|---|---|---|
| South Asian + Global basics | 60 | 0 |
| Halal | 58 | 0 |
| Global basics only | 21 | 0 |
| Vegetarian | 28 | 0 |
| Milk + Eggs allergies | 11 | 116 slots, all labelled |
| Vegetarian + Peanuts + Wheat | 15 | 174 slots, all labelled |

**Deterministic from user + date:** no new tables, no migrations and no writes. The existing `meal_plans` table is
left alone.

**Endpoint.** `GET /meal-plan/week?tz=&start=YYYY-MM-DD` returns the 7 days (Mon–Sun). For each day: the 4 slots
(name, items, protein, kcal) and the day's total. It is read-only, and `start` defaults to this week's Monday.

### How "today" matches the week view

The Nutrition page section and the "This week" view both use **the same call** (`/meal-plan/week`). The section shows
today's entry from that response, so they can't differ. A backend test checks that `static_day(today)` equals the
week's entry for today. A frontend test checks that the section and the week view render the same meals for today.

### Frontend

**`MealPlanSection.jsx` shows only:**
- each slot (Breakfast, Lunch, Snack, Dinner) with its items, protein and kcal;
- the day's total.

When "Hide calories" is on, kcal is hidden.

**Hidden:**
- Log this, Swap, "I ate something else";
- the "Logged so far / Planned for the rest of today" bar;
- re-planning;
- "What should I eat?".

**This week.** A "This week" button opens a week view (`components/nutrition/MealPlanWeek.jsx`, a sheet): Mon–Sun, each
day with its 4 meals and the day's total, and today marked. There is no month view.

**Flag.** New flag `mealPlanActions: false` in `utils/features.js`. Turned back on, it returns the old interactive section:
its code and the old endpoints stay.

**Unchanged:** Log meal, the food log, targets and `/nutrition/log`.

**Files:**
- `motionforge-backend/app/meals/planner.py` and `service.py`: new functions only.
- `motionforge-backend/app/meals/router.py`: a new route.
- `motionforge-frontend/src/services/api.js`, `services/mealPlanService.js`
- `motionforge-frontend/src/components/nutrition/MealPlanSection.jsx`, new `MealPlanWeek.jsx`
- `motionforge-frontend/src/utils/features.js`

**Tests:**
- Backend:
  - the same user and date give the same plan;
  - logging a meal doesn't change it;
  - no template repeats within 3 days, over 60 days × diet / allergy combinations, with a count of the fallback repeats;
  - the plan respects diet and allergies;
  - the week's today equals the day function;
  - the endpoint writes nothing.
- Frontend: the section has no action buttons; This week renders 7 days; today matches.

**Limits (labelled):**
- **Targets (DESIGN CHOICE, approved 2 December 2026).** There is no per-day history, so every day of the week uses **the current** targets. "That day's target"
  is today's target. If the user changes goal or weight, every day of the week changes too.
- **Allergy wording.** Allergy free text that can't be checked keeps today's behaviour: simple foods only, with the
  note.

**Estimate:** about 3–4 h.

## Item 3: nutrition users don't choose Gym / Athlete

### New onboarding order

- **Workout only:** Profile → **choice** → Mode → Preferences → Plan. The Mode and Preferences steps are unchanged.
- **Workout + Nutrition:** Profile → **choice + goal / food / health check** → Preferences → Plan. The Mode step is
  skipped and the mode is set automatically.

### Default mode: **Gym** (approved 2 December 2026)

My recommendation, and why:

1. **It's the only mode that uses all 5 selectable exercises** (squat, curl, row, side bend, push-up). Athlete has no curl.
   It is the most complete general plan we have.
2. **Its two-day rotation suits a general user.** Upper (curl · row · push-up) and Lower & core (squat · side bend), with
   controlled reps and 90–120 s rest. Athlete's conditioning rotation has short rest and more reps.
3. **It fits the nutrition flow.** Gym never offers the 60-s challenge, which matches item 4. The demo nutrition account
   is already Gym.

No engine, spec or exercise file changes. Only `profile.preferred_mode` is set, through the existing
`PATCH /profile/me/mode`.

### Routing

- **`utils/onboardingManager.js`** gets `PROFILE_DONE → /onboarding/nutrition`. The `MODE_DONE` and `PREFERENCES_DONE`
  routes are unchanged.
- **`NutritionChoicePage` (step 2)** reads the current step:
  - **Step `profile_done`:**
    - Workout only → `/onboarding/mode` (existing page).
    - Nutrition → set mode Gym → mark `mode_done` → `/onboarding/preferences`.
  - **Step `mode_done`** (someone who was part-way through the old order): the old path. They finish → `preferences_done`
    → plan.
- **`PreferencesPage`.** It goes straight to the plan once the choice has been made (a preferences row exists). It sends
  people to the choice only if it hasn't been made.
- **`ModeSelectionPage`.** A nutrition user who opens `/onboarding/mode` is sent on to Preferences.
- **Step labels.** Workout only: Profile · Use · Mode · Preferences. Nutrition: Profile · Use · Preferences.

### Hidden for nutrition users

- the mode badge in the header ("ATHLETE MODE");
- Settings → Training Mode row;
- the mode sentence at the top of Workout Setup.

Also: **switching to Workout + Nutrition in Profile doesn't change the mode.** Existing users keep their mode.

**Analytics "Mode" filter (approved 2 December 2026): hidden for nutrition users**, so they see all their workouts.
Workout-only users keep it. File: `src/pages/analytics/PerformanceDashboardPage.jsx`.

### Existing users and the demo

- **Existing users.**
  - Users with `onboarding_step = completed` are never sent back into onboarding (`ProtectedRoute` is unchanged).
  - Their mode stays as it is, even for nutrition users in Athlete. They only lose the badge.
- **The demo.** Its data doesn't change (Gym, nutrition on). It only loses the "GYM MODE" badge in the header.

**Files:**
- `src/utils/onboardingManager.js`
- `src/pages/onboarding/NutritionChoicePage.jsx`, `ModeSelectionPage.jsx`, `PreferencesPage.jsx`, `ProfileSetupPage.jsx`
- `src/components/nutrition/NutritionQuestions.jsx`: nothing asked twice.
- `src/components/layout/AppShell.jsx`
- `src/pages/settings/SettingsPage.jsx`
- `src/pages/workout/WorkoutSetupPage.jsx`: the header line.
- `src/utils/nutrition/usageMode.js`: `DEFAULT_NUTRITION_MODE = 'gym'`, `onboardingNext(...)`, pure.

**Tests:**
- a new nutrition user's path never includes `/onboarding/mode`;
- a new workout-only user's path does;
- `completed` users aren't redirected;
- someone part-way through the old flow (`mode_done`) still finishes;
- the mode badge is hidden for nutrition users.

**Estimate:** about 2–3 h.

## Hidden vs removed

Nothing is deleted.

| Hidden behind a flag or a condition | Kept in the code |
|---|---|
| Log this / Swap / "I ate something else" / the progress bar / "What should I eat?" (`mealPlanActions` flag) | the old interactive section and the old `/meal-plan` routes, swap, choose, hide, next |
| Max reps in 60 s for nutrition users | the option and its personal best for workout-only Athlete users |
| Mode step, badge, Training Mode row for nutrition users | the mode itself (`preferred_mode`), the Mode page |
| Weekly review in the first week | the review logic (it only waits) |

## Risks (onboarding first)

1. **Onboarding order (item 3).** This is the riskiest item. A user half-way through the old order, or a reload on a step,
   could get stuck or skip a step.
   - Mitigation: the routing is one pure function with tests for every starting step.
   - `/onboarding/*` stays exempt in `ProtectedRoute`.
   - I'll click through both paths with a throwaway account on a local backend.
2. **Gym as the default mode.** A nutrition user who wanted bodyweight-only training gets dumbbell exercises. They can
   still switch by turning nutrition off. Gym's rows and side bends need dumbbells, and so do Athlete's.
3. **Meal plan variety.** With strict diet or allergy rules, a group can be small, so meals repeat sooner. The fallback is
   labelled, and the test reports how often it happens.
4. **Static targets in the week view.** Explained in item 1 under Limits.
5. **First-week guard (item 2).** An account that existed before but never trained would be judged from its creation
   date, not its first plan. This is intended: "before the account existed".
6. **Hiding the 60-s option (item 4).** It only affects nutrition users in Athlete mode.

## After each item

I'll report:
- files changed;
- the real frontend test count;
- the engine regression `node scripts/simulate-movements.mjs` (249/249, identical to `main`);
- the build;
- backend tests (venv, `--ignore tests/test_analytics.py`, never 00:00–03:40 Karachi).

`docs/testing/results` is restored after every run.

## Estimate

| Item | Estimate |
|---|---|
| 2 · weekly review bug | about 1 h |
| 4 · session config | about 30 min |
| 1 · meal plan (today + week) | about 3–4 h |
| 3 · onboarding without the mode step | about 2–3 h |
| **Total** | **about 7–8.5 h** |
