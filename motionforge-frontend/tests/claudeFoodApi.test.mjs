// Claude Code food API (food-claude-server/) → Log meal items: ANY food, Claude's own nutrients (utils/nutrition/claudePhoto.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { itemsFromClaude, claudeInfoText, editableItem, itemName } from '../src/utils/nutrition/claudePhoto.js'
import { withNutrients, recordItem } from '../src/utils/nutrition/mealRecord.js'
import { changeFood, resize } from '../src/utils/nutrition/photoItems.js'
import { foodById } from '../src/utils/nutrition/catalog.js'
import { FEATURES } from '../src/utils/features.js'

const RESP = { items: [
  { name: 'salmon nigiri', food_id: null, grams: 120, pieces: 4, confidence: 0.7, kcal: 190, protein: 11, carbs: 28, fat: 3.5, fiber: 0.4 },
  { name: 'plain boiled rice', food_id: 'plain_rice', grams: 200, pieces: null, confidence: 0.6, kcal: 260, protein: 5.4, carbs: 56, fat: 0.6, fiber: 0.8 },
  { name: '', grams: 100, kcal: 10 },
], notes: 'One plate.', model_ms: 6800 }

test('any food is kept with Claude\'s own name and nutrients (known foods too)', () => {
  const [sushi, rice, ...rest] = itemsFromClaude(RESP)
  assert.equal(rest.length, 0)                                              // nameless items dropped
  assert.equal(sushi.custom_name, 'salmon nigiri')
  assert.equal(sushi.food_id, null)
  assert.equal(sushi.kcal, 190)
  assert.equal(sushi.portion_source, 'ai')
  assert.equal(rice.food_id, 'plain_rice')
  assert.equal(rice.kcal, 260)                                              // Claude's number, not the food table's
  assert.notEqual(rice.kcal, Math.round(foodById('plain_rice').per100.kcal * 2 * 10) / 10)
})

test('editing grams / size / pieces rescales Claude\'s numbers; choosing a table dish switches to table maths', () => {
  const [sushi, rice] = itemsFromClaude(RESP)
  assert.equal(withNutrients({ ...sushi, grams: 240 }).kcal, 380)           // twice the grams, twice Claude's kcal
  assert.equal(resize(sushi, 0.5).kcal, 95)
  const table = changeFood(rice, 'pulao')
  assert.equal(table.custom_name, null)
  assert.equal(table.ai_per100, undefined)
  assert.equal(table.kcal, Math.round(foodById('pulao').per100.kcal * table.grams / 100 * 10) / 10)
})

test('saved as custom_name + portion_source "ai"; editing a saved item keeps Claude\'s per-gram values', () => {
  const [sushi] = itemsFromClaude(RESP)
  const rec = recordItem(sushi)
  assert.equal(rec.custom_name, 'salmon nigiri')
  assert.equal(rec.food_id, null)
  assert.equal(rec.portion_source, 'ai')
  assert.equal('ai_per100' in rec, false)                                  // UI-only field never sent (the API forbids extras)
  const saved = editableItem({ ...rec })
  assert.equal(withNutrients({ ...saved, grams: 60 }).kcal, 95)
  assert.equal(itemName(rec, foodById), 'salmon nigiri')
  assert.equal(itemName({ food_id: 'roti' }, foodById), foodById('roti').name)
})

test('the info line names Claude, the time and the note', () => {
  assert.equal(claudeInfoText(RESP, 2), 'Found 2 items · Claude, 6.8 s · One plate.')
})

test('the page uses the API while the flag is on; the on-device models are kept', () => {
  assert.equal(FEATURES.claudeFoodApi, true)
  const page = readFileSync(new URL('../src/pages/nutrition/LogMealPage.jsx', import.meta.url), 'utf8')
  assert.match(page, /if \(viaClaude\) \{/)
  assert.match(page, /const r = await analyze\(img\)/)
  assert.match(readFileSync(new URL('../src/services/api.js', import.meta.url), 'utf8'), /Authorization: `Bearer \$\{import\.meta\.env\?\.VITE_FOOD_API_TOKEN/)
})
