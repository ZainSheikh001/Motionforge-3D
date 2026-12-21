/**
 * Onboarding order (docs/nutrition_simple_2_plan.md, item 3) — pure, one place, unit-tested.
 *
 *   Workout only:        Profile → Use (choice) → Mode → Preferences → Plan
 *   Workout + Nutrition: Profile → Use (choice + goal / food / health check) → Preferences → Plan
 *                        (the Gym / Athlete / Posture step is skipped; the mode is set to DEFAULT_NUTRITION_MODE)
 *
 * Steps (users.onboarding_step, unchanged values): profile_done → the choice; mode_done → Preferences;
 * preferences_done → Plan. Someone part-way through the OLD order (mode chosen before the choice existed) has
 * step mode_done and no saved choice: Preferences sends them to the choice once, which then finishes their onboarding.
 */
import { ONBOARDING_STEPS } from '../constants'

/** Gym: the only mode with all 5 selectable exercises, a general Upper / Lower & core rotation, no 60-s challenge
 *  (approved 2 December 2026). Set through the existing PATCH /profile/me/mode; no engine / spec / exercise change. */
export const DEFAULT_NUTRITION_MODE = 'gym'

/** Where the choice page sends the user. `step` = the onboarding step when they arrived at the choice. */
export function afterChoice({ step, nutritionOn }) {
  if (step === ONBOARDING_STEPS.MODE_DONE) {
    // old order: mode and preferences are done; the choice was the last thing missing
    return { path: '/onboarding/workout-plan', markStep: ONBOARDING_STEPS.PREFERENCES_DONE, setMode: null }
  }
  if (nutritionOn) return { path: '/onboarding/preferences', markStep: ONBOARDING_STEPS.MODE_DONE, setMode: DEFAULT_NUTRITION_MODE }
  return { path: '/onboarding/mode', markStep: null, setMode: null }
}

/** Where Preferences goes next: the plan once the choice is saved; the choice when it never was (old order). */
export const afterPreferences = ({ choiceSaved }) => (choiceSaved ? '/onboarding/workout-plan' : '/onboarding/nutrition')

/** The Mode page is for Workout-only users: a nutrition user who lands there goes on to Preferences. */
export const modePageRedirect = ({ nutritionOn }) => (nutritionOn ? '/onboarding/preferences' : null)

/** The step dots: Workout only shows Mode, Workout + Nutrition doesn't. */
export const onboardingSteps = (nutritionOn) =>
  (nutritionOn ? ['Profile', 'Use', 'Preferences'] : ['Profile', 'Use', 'Mode', 'Preferences'])

/** Every page a brand-new user passes through, from the profile step to the plan (for tests and the docs). */
export function newUserPath(nutritionOn) {
  const path = ['/onboarding/profile', '/onboarding/nutrition']
  const c = afterChoice({ step: ONBOARDING_STEPS.PROFILE_DONE, nutritionOn })
  path.push(c.path)
  if (c.path === '/onboarding/mode') path.push('/onboarding/preferences')
  path.push(afterPreferences({ choiceSaved: true }))
  return path
}

/** Mode badge, Settings Training Mode row, Workout Setup mode line, Analytics Mode filter: Workout-only users only. */
export const showModeUi = (nutritionOn) => !nutritionOn
