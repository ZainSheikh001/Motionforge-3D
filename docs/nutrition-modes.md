# Workout only / Workout + Nutrition

Replaces the reverted "Simplify nutrition" checkpoints A + B (bf1b8da, 3cc1183, 58811de; reverted in 7cc33cf).
Decisions by the team on 1 December 2026. The engine is untouched, and no migrations were added.

## The choice

Onboarding has a 4th step: **"How do you want to use MotionForge?"**

- **Workout only.** AI form coaching, the weekly plan, XP and injury prevention. Nutrition and Journey are not in the menu.
- **Workout + Nutrition.** The user then answers:
  1. Goal, activity (Mostly sitting / Lightly active / Active, which use the FAO factors 1.40 / 1.53 / 1.76) and sex (optional).
  2. Food: cuisines, diet rules and allergies.
  3. The 3-question health check (ACSM 2015).

  Nothing about routines or workout times is asked.

The choice is stored in the existing `preferences.nutrition_enabled` switch, so no new field was added. It can be
changed later in **Profile → How you use MotionForge**, and switching off keeps every meal and target. The health
check and the food-log options (hide calories, pregnant / breastfeeding) are in Profile too.

**Settings no longer holds any nutrition switch.** `/settings/nutrition` redirects to Profile.

Code:
- `components/nutrition/NutritionQuestions.jsx` is used both by onboarding (`/onboarding/nutrition`) and by `/nutrition/setup`
  (for switching on later, or changing the answers).
- `NutritionHealthSection.jsx` is the Profile section.
- The onboarding step marks `preferences_done` itself, so a user who leaves part-way comes back to Preferences.

## Coaching

Everyone with nutrition on is Guided: Coach suggestions always need the user's Approve. The backend setting is
`EVERYONE_GUIDED`. A saved "I'll manage my own plan" is kept in the database but read as Guided. Set
`EVERYONE_GUIDED = False` to bring that option back.

## Plan workouts vs free workouts (Workout + Nutrition)

**Today's plan** is the Coach's: its exercises, sets and reps, including the changes the user approved. The sets and reps
can't be edited. Everything else is a **free workout**: Custom sets & reps, Max reps in 60 s, or an exercise that isn't
in today's plan. Workout Setup labels free workouts with "Free workout: earns XP, but doesn't count toward your plan", and
tags each exercise card "In today's plan" or "Free workout only".

| | Plan workout | Free workout |
|---|---|---|
| XP, badges, challenges, streak, analytics | yes | yes |
| Weekly Coach: days done, accuracy, which exercise progresses | yes | no |
| Habit XP "planned session done" | yes | no (it already counted only plan sessions) |
| Weekly Coach safety: High injury level, rejected safety reps | yes | yes |

The backend change is in `coach/weekly_service._week_facts`: `FREE_SOURCES = ("challenge", "custom")`. Sessions
saved before sets existed (`source` is null) count as plan. Before this change the 60-s challenge was excluded from
everything, including safety, and custom sets counted as plan progress.

Workout-only users see no labels and nothing changes for them.

## Nutrition page

- **Today's meal plan** is a section of the Nutrition page for Workout + Nutrition users (today only). It keeps
  "What should I eat?", Log this, Swap and "I ate something else". The old `/nutrition/plan` link redirects there.
- **Portions** (plate size, reference coin) moved from a button on the Nutrition page into **Log meal → Photo**, as a
  "Size ruler" line with Change. Photos use the plate or coin to turn the picture into grams; text logging doesn't
  use them.
- The suggested workout time (workout window) is no longer shown on the Dashboard or Workout Setup, because routines
  aren't asked any more.
- The fuel check no longer opens a sheet before Start. The short note above the Start button stays, and it never
  blocks.

## Names

The menu says **Nutrition** and **Injury Prevention** (previously "Body check"), and the injury pages use the same
heading. The session-summary line "Body check: Knee Medium…" is unchanged.

## Existing users

Users who never switched nutrition on (no preferences row) are **Workout only**: Nutrition and Journey leave their menu.
They can switch on in Profile, and no meals or targets are lost. Users with nutrition on are unchanged. The demo account
has nutrition on, and its sessions are plan sessions, so its weekly review is unchanged.

## Tests

- Frontend: `tests/nutritionModes.test.mjs`.
- Backend: `tests/test_simplify.py`. Free workouts are not plan progress, but they still count for safety; everyone is Guided.
