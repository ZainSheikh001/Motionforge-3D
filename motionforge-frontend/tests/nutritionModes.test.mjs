// Workout only / Workout + Nutrition (docs/nutrition-modes.md): the menu, the Workout Setup rules, the onboarding
// step, and the size ruler shown where photos use it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { visibleNav } from '../src/components/layout/navConfig.js'
import { setupRules, ACTIVITY_CHOICES, FREE_WORKOUT_TEXT } from '../src/utils/nutrition/usageMode.js'
import { getRedirectPath } from '../src/utils/onboardingManager.js'
import { ONBOARDING_STEPS } from '../src/utils/constants.js'

import { readFileSync } from 'node:fs'
const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')

test('menu: Workout only hides Nutrition and Journey; Workout + Nutrition shows them; injury is "Joint Health"', () => {
  const off = visibleNav(false).map((l) => l.label)
  const on = visibleNav(true).map((l) => l.label)
  assert.ok(!off.includes('Nutrition') && !off.includes('Journey'))
  assert.ok(on.includes('Nutrition') && on.includes('Journey'))
  assert.ok(off.includes('Joint Health') && !off.includes('Body check'))
  assert.ok(!on.includes('Today'))                                   // the page keeps its name
})

test('Workout Setup: Workout only is unchanged (no labels, nothing locked)', () => {
  assert.deepEqual(setupRules({ nutritionOn: false, inTodaysPlan: true }), { free: false, planLocked: false })
  assert.deepEqual(setupRules({ nutritionOn: false, inTodaysPlan: false }), { free: false, planLocked: false })
})

test("Workout Setup: Workout + Nutrition → today's plan is the Coach's (locked); custom / 60 s are free workouts", () => {
  assert.deepEqual(setupRules({ nutritionOn: true, inTodaysPlan: true }), { free: true, planLocked: true })
  // an exercise that isn't in today's plan: only a free workout (custom sets & reps, or the 60-s challenge)
  assert.deepEqual(setupRules({ nutritionOn: true, inTodaysPlan: false }), { free: true, planLocked: false })
  assert.match(FREE_WORKOUT_TEXT, /earns XP, but doesn't count toward your plan/)
})

test('activity: three plain choices mapped to the existing FAO factors (no Vigorous in onboarding)', () => {
  assert.deepEqual(ACTIVITY_CHOICES.map(([k]) => k), ['sedentary', 'light', 'active'])
  assert.deepEqual(ACTIVITY_CHOICES.map(([, l]) => l), ['Mostly sitting', 'Lightly active', 'Active'])
})

test('onboarding: the step after Preferences is only marked done by step 4 (a re-login lands back on Preferences)', () => {
  assert.equal(getRedirectPath(ONBOARDING_STEPS.MODE_DONE), '/onboarding/preferences')
  assert.equal(getRedirectPath(ONBOARDING_STEPS.PREFERENCES_DONE), '/onboarding/workout-plan')
})

test('size ruler: in Log meal → photo (where it is used), not a Portions button on the Food log page', () => {
  assert.match(src('pages/nutrition/LogMealPage.jsx'), /<PortionRuler /)
  assert.doesNotMatch(src('pages/nutrition/NutritionPage.jsx'), /showSettings|> Portions</)
  assert.match(src('components/nutrition/PortionRuler.jsx'), /turn the photo into grams/)
})

test('meal plan: a section of the Nutrition page for Workout + Nutrition users; settings hold no nutrition switches', () => {
  assert.match(src('pages/nutrition/NutritionPage.jsx'), /layer\.nutrition_enabled && date === today && <MealPlanSection \/>/)
  assert.doesNotMatch(src('pages/settings/SettingsPage.jsx'), /settings\/nutrition|I'll manage my own plan|Track nutrition/)
  assert.match(src('App.jsx'), /path="\/settings\/nutrition" element=\{<Navigate to="\/settings\/profile#nutrition"/)
})
