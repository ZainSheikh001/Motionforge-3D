/**
 * "How do you want to use MotionForge?" — Workout only / Workout + Nutrition (onboarding, changeable in Profile).
 * Stored as the existing nutrition-layer switch (preferences.nutrition_enabled); no new field.
 */

/** Activity outside workouts: 3 plain choices → the existing FAO/WHO/UNU factors (sedentary 1.40 / light 1.53 /
 *  active 1.76). "Vigorous" (2.25) is not offered here; it stays in Targets → Edit for the rare user who needs it. */
export const ACTIVITY_CHOICES = [['sedentary', 'Mostly sitting'], ['light', 'Lightly active'], ['active', 'Active']]
export const SEX_CHOICES = [['female', 'Female'], ['male', 'Male']]

/** The label a free workout carries for Workout + Nutrition users (Workout Setup). */
export const FREE_WORKOUT_TEXT = "Free workout: earns XP, but doesn't count toward your plan."

/**
 * Workout Setup rules for one exercise (pure; the page renders them).
 *   Workout + Nutrition: the plan is the Coach's — "Today's plan" is the only way to train toward it, with the
 *   Coach's sets × reps (not editable). Custom sets & reps and Max reps in 60 s stay open as FREE workouts.
 *   An exercise that isn't in today's plan can only be a free workout.
 *   Workout only: unchanged (no labels).
 * → { free: bool (label the custom / 60-s options), planLocked: bool }
 */
export function setupRules({ nutritionOn, inTodaysPlan }) {
  if (!nutritionOn) return { free: false, planLocked: false }
  return { free: true, planLocked: !!inTodaysPlan }
}

/**
 * Session config options (docs/nutrition_simple_2_plan.md, item 4). Takes what utils/setTracker.setupChoices returned
 * (set tracking is frozen, so it is filtered here, never edited):
 *   Workout + Nutrition → "Today's plan" (when the exercise is in it) + "Custom sets & reps" only; "Max reps in 60 s"
 *                         is hidden (kept in the code for workout-only Athlete users). Not in today's plan → Custom only.
 *   Workout only        → unchanged.
 * → { options, active }
 */
export function sessionOptions({ nutritionOn, options, active, hasPlan }) {
  if (!nutritionOn) return { options, active }
  const kept = options.filter((o) => o !== 'challenge')
  return { options: kept, active: kept.includes(active) ? active : hasPlan ? 'plan' : 'custom' }
}
