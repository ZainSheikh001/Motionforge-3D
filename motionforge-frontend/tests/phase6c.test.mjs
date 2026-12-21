// Checkpoint 6c (frontend): a planned meal becomes a normal meal record (same food table, same maths), item text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planItems, itemText, dayNumbers, PLAN_NOTE, SLOT_LABEL, notesFor } from '../src/utils/nutrition/mealPlan.js'
import { buildMealRecord } from '../src/utils/nutrition/mealRecord.js'
import { CUISINES, CUISINE_PACKS } from '../src/utils/nutrition/setup.js'

const entry = { template_id: 'sa_karahi_roti', items: [{ food_id: 'chicken_karahi', grams: 240, pieces: null }, { food_id: 'roti', grams: 136, pieces: 2 }, { food_id: 'salad', grams: 35, pieces: null }] }

test('a planned meal → meal-record items with nutrients from the food table', () => {
  const items = planItems(entry)
  assert.equal(items.length, 3)
  assert.equal(Math.round(items[0].kcal), Math.round(205.5 * 2.4))           // chicken karahi 205.5 kcal / 100 g
  assert.equal(items[1].pieces, 2) && assert.equal(items[1].name_source, 'user') && assert.equal(items[1].portion_source, 'user')
  const rec = buildMealRecord({ items, mode: 'text', mealType: 'lunch', note: `${PLAN_NOTE}${entry.template_id}` })
  assert.equal(rec.meal_type, 'lunch') && assert.equal(rec.note, 'plan:sa_karahi_roti') && assert.equal(rec.items.length, 3)
})

test('item text: whole pieces, grams, drinks by the cup', () => {
  assert.match(itemText({ food_id: 'roti', grams: 136, pieces: 2 }), /× 2$/)
  assert.match(itemText({ food_id: 'chicken_karahi', grams: 240, pieces: null }), / 240 g$/)
  assert.match(itemText({ food_id: 'tea', grams: 240, pieces: null }), /1 cup$/)
})

test('day numbers: logged vs planned', () => {
  const n = dayNumbers({ slots: [{ status: 'eaten', nutrients: { kcal: 500, protein: 20 } }, { status: 'planned', nutrients: { kcal: 700, protein: 35 } }, { status: 'chosen', nutrients: { kcal: 300, protein: 10 } }] })
  assert.deepEqual(n, { eatenKcal: 500, eatenProtein: 20, plannedKcal: 1000, plannedProtein: 45 })
  assert.deepEqual(Object.keys(SLOT_LABEL), ['breakfast', 'lunch', 'snack', 'dinner'])
})

test('cuisines: packs today are South Asian and Global basics; others can be chosen', () => {
  assert.deepEqual(CUISINE_PACKS, ['south_asian', 'global_basics'])
  assert.ok(CUISINES.length > 2 && CUISINES.every(([k]) => typeof k === 'string'))
})

test('chai and pakora carry a label (values unchanged)', () => {
  assert.equal(notesFor({ items: [{ food_id: 'roti' }, { food_id: 'tea' }, { food_id: 'tea' }] }).length, 1)
  assert.match(notesFor({ items: [{ food_id: 'tea' }] })[0], /all-milk doodh patti/)
  assert.match(notesFor({ items: [{ food_id: 'pakora' }] })[0], /USDA/)
  assert.deepEqual(notesFor({ items: [{ food_id: 'roti' }] }), [])
})
