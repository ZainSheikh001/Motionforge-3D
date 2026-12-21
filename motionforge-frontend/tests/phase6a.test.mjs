// Checkpoint 6a (frontend): fuel-check states (never blocking), set-up helpers, the nutrition-layer flag.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fuelState, fuelText, FUEL, ago } from '../src/utils/nutrition/fuelCheck.js'
import { sessionMinutes, addMinutes, toggle, SETUP_STEPS, CUISINES, DIET_RULES, WINDOW_REASON } from '../src/utils/nutrition/setup.js'
import { FEATURES } from '../src/utils/features.js'

const at = (h, m = 0) => new Date(2026, 10, 29, h, m)
const meal = (h, m, kcal) => ({ eaten_at: at(h, m).toISOString(), totals: { kcal } })

test('fuel check: the four states (design-choice thresholds)', () => {
  assert.deepEqual(FUEL, { LONG_GAP_MIN: 240, JUST_ATE_MIN: 60, BIG_MEAL_KCAL: 500 })
  assert.equal(fuelState({ meals: [], now: at(18) }).state, 'no_meal')
  assert.equal(fuelState({ meals: [meal(13, 0, 700)], now: at(18) }).state, 'long_gap')              // 5 h
  assert.equal(fuelState({ meals: [meal(13, 0, 700), meal(17, 30, 650)], now: at(18) }).state, 'just_ate')
  assert.equal(fuelState({ meals: [meal(17, 30, 150)], now: at(18) }).state, 'normal')               // small snack
  assert.equal(fuelState({ meals: [meal(16, 0, 600)], now: at(18) }).state, 'normal')                // 2 h, not 4
  assert.equal(fuelState({ meals: [meal(14, 0, 600)], now: at(18) }).state, 'long_gap')              // exactly 4 h
})

test('fuel check: only today\'s meals count, and nothing in the future', () => {
  const yesterday = { eaten_at: new Date(2026, 10, 28, 21).toISOString(), totals: { kcal: 800 } }
  assert.equal(fuelState({ meals: [yesterday], now: at(8) }).state, 'no_meal')
  assert.equal(fuelState({ meals: [meal(19, 0, 800)], now: at(18) }).state, 'no_meal')
})

test('fuel check words: no calorie numbers, and a sheet only for the three prompts', () => {
  const s = (st) => fuelText(fuelState(st))
  assert.equal(s({ meals: [], now: at(18) }).sheet, true)
  const gap = s({ meals: [meal(13, 0, 700)], now: at(18) })
  assert.match(gap.title, /^Anything since /) && assert.match(gap.text, /5 h ago/)
  assert.equal(s({ meals: [meal(17, 30, 650)], now: at(18) }).title, "You've just eaten")
  const normal = s({ meals: [meal(16, 30, 600)], now: at(18) })
  assert.equal(normal.sheet, false) && assert.equal(normal.text, 'Last meal 1 h 30 min ago.')
  for (const st of [{ meals: [], now: at(18) }, { meals: [meal(13, 0, 700)], now: at(18) }, { meals: [meal(17, 30, 650)], now: at(18) }]) {
    assert.doesNotMatch(JSON.stringify(s(st)), /kcal|calorie|\d+ ?g\b/)
  }
  assert.equal(ago(45), '45 min') && assert.equal(ago(120), '2 h')
})

test('set-up helpers: steps, labels, session minutes, window times', () => {
  assert.deepEqual(SETUP_STEPS.map((s) => s.key), ['goal', 'food', 'routine', 'window'])
  assert.deepEqual(CUISINES.map(([k]) => k).slice(0, 2), ['south_asian', 'global_basics'])   // + cuisines without a pack yet (6c)
  assert.deepEqual(DIET_RULES.map(([k]) => k), ['halal', 'vegetarian', 'no_beef', 'no_pork'])
  assert.deepEqual(Object.keys(WINDOW_REASON).sort(), ['after_work', 'first_free', 'no_free_slot', 'preferred'])
  assert.equal(sessionMinutes('25 min'), 25) && assert.equal(sessionMinutes(undefined), 30) && assert.equal(sessionMinutes('500 min'), 30)
  assert.equal(addMinutes('18:00', 30), '18:30') && assert.equal(addMinutes('23:45', 30), '00:15')
  assert.deepEqual(toggle(['halal'], 'halal'), []) && assert.deepEqual(toggle([], 'halal'), ['halal'])
})

test('the nutrition-layer flag is on (the per-user switch decides; off by default for existing users)', () => {
  assert.equal(FEATURES.nutritionLayer, true)
})
