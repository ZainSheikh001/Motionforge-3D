import { ONBOARDING_STEPS } from './constants'

const ONBOARDING_KEY = 'mf_onboarding_step'

export const getOnboardingStep = () =>
  localStorage.getItem(ONBOARDING_KEY) || ONBOARDING_STEPS.NOT_STARTED

export const setOnboardingStep = (step) =>
  localStorage.setItem(ONBOARDING_KEY, step)

export const clearOnboarding = () =>
  localStorage.removeItem(ONBOARDING_KEY)

export const getRedirectPath = (step) => {
  switch (step) {
    case ONBOARDING_STEPS.NOT_STARTED:      return '/onboarding/profile'
    case ONBOARDING_STEPS.PROFILE_DONE:     return '/onboarding/nutrition'   // step 2: Workout only / Workout + Nutrition
    case ONBOARDING_STEPS.MODE_DONE:        return '/onboarding/preferences'
    case ONBOARDING_STEPS.PREFERENCES_DONE: return '/onboarding/workout-plan'
    case ONBOARDING_STEPS.PLAN_DONE:        return '/dashboard'
    case ONBOARDING_STEPS.COMPLETED:        return '/dashboard'
    default:                                return '/onboarding/profile'
  }
}

/**
 * Where AuthRoute sends a visitor: null = stay on the public page (signed out); signed in →
 * the next onboarding step, or the Dashboard once onboarding is done. Register and Login use
 * the same mapping (getRedirectPath), so the redirect and their own navigate() agree.
 */
export const authRouteTarget = (isAuthenticated, step) => (isAuthenticated ? getRedirectPath(step) : null)
