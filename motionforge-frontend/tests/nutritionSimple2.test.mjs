// docs/nutrition_simple_2_plan.md — items 2, 4, 1, 3.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { firstReviewText } from '../src/utils/coach/levels.js'

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')

// ── item 2: no weekly suggestion before the first full plan week ─────────────
test('item 2: first week → "Your first weekly review is on …", never a judgement', () => {
  const t = firstReviewText('2026-12-08')
  assert.match(t, /^Your first weekly review is on Tuesday 8 Dec, after your first full week\./)
  assert.doesNotMatch(t, /planned sessions|Build|Strong/)
  assert.match(firstReviewText(null), /comes after your first full week/)
})

// ── item 4: session config for Workout + Nutrition users ─────────────────────
import { setupChoices } from '../src/utils/setTracker.js'
import { sessionOptions } from '../src/utils/nutrition/usageMode.js'

const opts = (nutritionOn, mode, hasPlan, choice = null) =>
  sessionOptions({ nutritionOn, hasPlan, ...setupChoices({ mode, hasPlan, choice }) })

test('item 4: nutrition user → 2 options (Today\'s plan + Custom), never Max reps in 60 s', () => {
  assert.deepEqual(opts(true, 'athlete', true).options, ['plan', 'custom'])
  assert.deepEqual(opts(true, 'gym', true).options, ['plan', 'custom'])
  assert.equal(opts(true, 'athlete', true).active, 'plan')
  // a remembered 60-s choice falls back to the plan (or Custom when the exercise isn't in today's plan)
  assert.equal(opts(true, 'athlete', true, 'challenge').active, 'plan')
  assert.equal(opts(true, 'athlete', false, 'challenge').active, 'custom')
})

test('item 4: nutrition user, exercise not in today\'s plan → Custom only', () => {
  assert.deepEqual(opts(true, 'athlete', false), { options: ['custom'], active: 'custom' })
  assert.deepEqual(opts(true, 'gym', false), { options: ['custom'], active: 'custom' })
})

test('item 4: workout-only users unchanged (Athlete 3 options, Gym 2)', () => {
  assert.deepEqual(opts(false, 'athlete', true).options, ['plan', 'challenge', 'custom'])
  assert.deepEqual(opts(false, 'gym', true).options, ['plan', 'custom'])
  assert.deepEqual(opts(false, 'athlete', false).options, ['challenge', 'custom'])
  assert.equal(opts(false, 'athlete', true, 'challenge').active, 'challenge')
})

test('item 4: setup page renders the Custom card for nutrition Athlete users (not only under the 60-s card)', () => {
  const page = src('pages/workout/WorkoutSetupPage.jsx')
  assert.match(page, /sessionOptions\(\{ nutritionOn/)
  assert.match(page, /\{!choices\.includes\('challenge'\) && \(\s*<CustomCard/)
})

// ── item 1: meal plan = show only (today + This week) ────────────────────────
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { FEATURES } from '../src/utils/features.js'
import { dayOf } from '../src/utils/nutrition/mealPlan.js'
import PlanDay from '../src/components/nutrition/PlanDay.jsx'

const DAY = (date, names) => ({ date, total: { kcal: 1800, protein: 100 }, slots: ['breakfast', 'lunch', 'snack', 'dinner'].map((slot, i) => ({
  slot, template_id: `t${i}`, name: names[i], items: [{ food_id: 'roti', pieces: 2, grams: 80 }], nutrients: { kcal: 450, protein: 25 }, lighter_option: false, repeat: false })) })
const WEEK = { today: '2026-12-02', hide_calories: false, days: [DAY('2026-12-01', ['A', 'B', 'C', 'D']), DAY('2026-12-02', ['Anda paratha', 'Daal chawal', 'Fruit', 'Chicken karahi'])] }

test('item 1: the actions are behind mealPlanActions (off); the section shows only', () => {
  assert.equal(FEATURES.mealPlanActions, false)
  const sec = src('components/nutrition/MealPlanSection.jsx')
  assert.match(sec, /isEnabled\('mealPlanActions'\) \? <InteractiveMealPlan \/> : <MealPlanShow \/>/)
  const show = src('components/nutrition/MealPlanShow.jsx')
  for (const gone of ['Log this', 'Swap', 'I ate something else', 'What should I eat', 'Logged so far', 'Planned for the rest']) {
    assert.ok(!show.includes(gone), gone)
  }
  assert.match(show, /This week/)
})

test('item 1: today in the section is the same object as today in the week view', () => {
  assert.equal(dayOf(WEEK, WEEK.today), WEEK.days[1])
  assert.equal(dayOf(WEEK, '2026-12-09'), null)
  const html = renderToString(createElement(PlanDay, { day: dayOf(WEEK, WEEK.today), hide: false })).replace(/<!-- -->/g, '')
  for (const n of ['Anda paratha', 'Daal chawal', 'Fruit', 'Chicken karahi', 'Day total', '1800 kcal']) assert.ok(html.includes(n), n)
  assert.ok(!html.includes('<button'))                                    // nothing to press
  const hidden = renderToString(createElement(PlanDay, { day: dayOf(WEEK, WEEK.today), hide: true }))
  assert.ok(!hidden.includes('kcal') && hidden.includes('g protein'))      // "Hide calories" respected
})

// ── item 3: Workout + Nutrition users don't choose Gym / Athlete ─────────────
import { afterChoice, afterPreferences, modePageRedirect, newUserPath, onboardingSteps, showModeUi, DEFAULT_NUTRITION_MODE } from '../src/utils/nutrition/onboardingFlow.js'
import { getRedirectPath } from '../src/utils/onboardingManager.js'
import { ONBOARDING_STEPS as S } from '../src/utils/constants.js'

test('item 3: a new nutrition user never sees the Mode step and lands with Gym', () => {
  const path = newUserPath(true)
  assert.deepEqual(path, ['/onboarding/profile', '/onboarding/nutrition', '/onboarding/preferences', '/onboarding/workout-plan'])
  assert.ok(!path.includes('/onboarding/mode'))
  assert.deepEqual(afterChoice({ step: S.PROFILE_DONE, nutritionOn: true }), { path: '/onboarding/preferences', markStep: S.MODE_DONE, setMode: 'gym' })
  assert.equal(DEFAULT_NUTRITION_MODE, 'gym')
  assert.equal(modePageRedirect({ nutritionOn: true }), '/onboarding/preferences')   // landing on /mode anyway → moved on
  assert.deepEqual(onboardingSteps(true), ['Profile', 'Use', 'Preferences'])
})

test('item 3: a new workout-only user still sees the Mode step (choice first)', () => {
  const path = newUserPath(false)
  assert.deepEqual(path, ['/onboarding/profile', '/onboarding/nutrition', '/onboarding/mode', '/onboarding/preferences', '/onboarding/workout-plan'])
  assert.deepEqual(afterChoice({ step: S.PROFILE_DONE, nutritionOn: false }), { path: '/onboarding/mode', markStep: null, setMode: null })
  assert.equal(modePageRedirect({ nutritionOn: false }), null)
  assert.deepEqual(onboardingSteps(false), ['Profile', 'Use', 'Mode', 'Preferences'])
})

test('item 3: existing users skip onboarding; part-way users finish', () => {
  assert.equal(getRedirectPath(S.COMPLETED), '/dashboard')
  assert.equal(getRedirectPath(S.PLAN_DONE), '/dashboard')
  assert.equal(getRedirectPath(S.PROFILE_DONE), '/onboarding/nutrition')          // the choice comes right after Profile
  assert.equal(getRedirectPath(S.MODE_DONE), '/onboarding/preferences')
  // old order: mode chosen, no choice saved yet → Preferences sends them to the choice once, which finishes onboarding
  assert.equal(afterPreferences({ choiceSaved: false }), '/onboarding/nutrition')
  assert.deepEqual(afterChoice({ step: S.MODE_DONE, nutritionOn: true }), { path: '/onboarding/workout-plan', markStep: S.PREFERENCES_DONE, setMode: null })
  assert.equal(afterPreferences({ choiceSaved: true }), '/onboarding/workout-plan')
  // the guard itself is unchanged: only not-started users are pushed into onboarding
  assert.match(src('components/layout/ProtectedRoute.jsx'), /const COMPLETE = new Set\(\[\s*ONBOARDING_STEPS\.NOT_STARTED,\s*ONBOARDING_STEPS\.PLAN_DONE,\s*ONBOARDING_STEPS\.COMPLETED,/)
})

test('item 3: mode badge, Settings Training Mode, Workout Setup mode line and Analytics Mode filter are workout-only', () => {
  assert.equal(showModeUi(true), false)
  assert.equal(showModeUi(false), true)
  assert.match(src('components/layout/AppShell.jsx'), /<ModeBadge mode=\{showModeUi\(nutritionOn\) \? profile\?\.preferred_mode : null\} \/>/)
  assert.equal((src('components/layout/AppShell.jsx').match(/showModeUi\(nutritionOn\)/g) ?? []).length, 3)
  assert.match(src('pages/settings/SettingsPage.jsx'), /\{showModeUi\(nutritionOn\) && <>/)
  assert.match(src('pages/workout/WorkoutSetupPage.jsx'), /\{showModeUi\(nutritionOn\) && \(\s*<p className="text-mf-muted mt-3" data-testid="mode-line">/)
  const an = src('pages/analytics/PerformanceDashboardPage.jsx')
  assert.match(an, /const modeParam = !showModeUi\(nutritionOn\) \|\| modeFilter === 'all' \? undefined : modeFilter/)   // all workouts
  assert.match(an, /\{showModeUi\(nutritionOn\) && \(\s*<div className="flex items-center gap-3 mb-6" data-testid="mode-filter">/)
})
