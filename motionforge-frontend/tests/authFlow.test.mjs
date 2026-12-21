// Signed-in visitors on public auth pages go to their onboarding step, not always the Dashboard
// (a new account used to race from Register to /dashboard and skip onboarding).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authRouteTarget, getRedirectPath } from '../src/utils/onboardingManager.js'
import { ONBOARDING_STEPS as S } from '../src/utils/constants.js'

test('signed out: stay on the public page', () => {
  assert.equal(authRouteTarget(false, S.NOT_STARTED), null)
  assert.equal(authRouteTarget(false, S.COMPLETED), null)
})

test('new account (Register sets not_started) → onboarding profile, never the Dashboard', () => {
  assert.equal(authRouteTarget(true, S.NOT_STARTED), '/onboarding/profile')
})

test('mid-onboarding → the next unfinished step; finished → Dashboard', () => {
  assert.equal(authRouteTarget(true, S.PROFILE_DONE), '/onboarding/nutrition')   // the choice comes before Mode (nutrition_simple_2 item 3)
  assert.equal(authRouteTarget(true, S.MODE_DONE), '/onboarding/preferences')
  assert.equal(authRouteTarget(true, S.PREFERENCES_DONE), '/onboarding/workout-plan')
  assert.equal(authRouteTarget(true, S.PLAN_DONE), '/dashboard')
  assert.equal(authRouteTarget(true, S.COMPLETED), '/dashboard')
})

test('AuthRoute and Login / Register use the same mapping', () => {
  for (const step of Object.values(S)) assert.equal(authRouteTarget(true, step), getRedirectPath(step))
})
