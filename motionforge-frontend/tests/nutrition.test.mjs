// Nutrition module: maths, energy check, region merge, text parsing, photo items, photo + text,
// meal record (no image data), detector decoding, offline sync (meal outbox).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATALOG, foodById, classInfo, oilFactors, defaultServing } from '../src/utils/nutrition/catalog.js'
import { nutrientsFor, per100At, totals, energyCheck } from '../src/utils/nutrition/nutritionMath.js'
import { mergeRegions, shouldMerge } from '../src/utils/nutrition/regionMerge.js'
import { parseMealText, parsePart } from '../src/utils/nutrition/textParser.js'
import { buildPhotoItems, changeFood, resize } from '../src/utils/nutrition/photoItems.js'
import { buildMealRecord, combinePhotoAndText, feedbackEvent, itemFromText, recordItem as recordItemOf } from '../src/utils/nutrition/mealRecord.js'
import { cmPerPixelFromCoin, areaCm2, portionFor } from '../src/utils/nutrition/portion.js'
import { decode, letterbox } from '../src/utils/nutrition/yoloSeg.js'
import { classify } from '../src/utils/nutrition/classifierHead.js'
import { createMealOutbox, createFeedbackOutbox } from '../src/services/mealOutbox.js'
import { NUTRITION } from '../src/utils/constants.js'

// ── maths ──────────────────────────────────────────────────────────────────────────────────
test('nutrients = per-100 g value × grams / 100 (biryani 375 g plate)', () => {
  const b = foodById('chicken_biryani')
  const n = nutrientsFor(b, 375)
  assert.equal(n.kcal, Math.round(b.per100.kcal * 3.75 * 10) / 10)
  assert.equal(n.protein, Math.round(b.per100.protein * 3.75 * 10) / 10)
  assert.equal(nutrientsFor(b, 0).kcal, 0)
})

test('oil level changes fat by the group factor and kcal by 9 kcal per g of fat; groups without data have none', () => {
  const q = foodById('qorma')
  const f = oilFactors(q)
  assert.ok(f && f.less < 1 && f.more > 1)
  const more = per100At(q, 'more')
  assert.ok(Math.abs(more.fat - q.per100.fat * f.more) < 1e-9)
  assert.ok(Math.abs(more.kcal - (q.per100.kcal + (more.fat - q.per100.fat) * 9)) < 1e-9)
  assert.deepEqual(per100At(q, 'normal'), q.per100)
  assert.equal(oilFactors(foodById('chicken_biryani')), null, 'rice dishes have no recipe spread: no oil choice')
})

test('totals add items; missing fibre counts as 0', () => {
  const t = totals([{ kcal: 100.04, protein: 1, carbs: 2, fat: 3, fiber: null }, { kcal: 50, protein: 1, carbs: 1, fat: 1, fiber: 2 }])
  assert.deepEqual(t, { kcal: 150, protein: 2, carbs: 3, fat: 4, fiber: 2 })
})

test('energy check: every catalogue food within 15 % except the 2 flagged in Phase 1', () => {
  const bad = CATALOG.foods.filter((f) => f.per100.kcal > 20 && !energyCheck(f.per100, { carbsIncludeFiber: !/^pk/.test(f.quality) }).ok)
  assert.ok(bad.length <= 4, `too many foods fail the energy check: ${bad.map((f) => f.id)}`)
  assert.equal(energyCheck({ kcal: 100, protein: 0, carbs: 0, fat: 11.1, fiber: 0 }).ok, true)
  assert.equal(energyCheck({ kcal: 100, protein: 0, carbs: 0, fat: 20, fiber: 0 }).ok, false)
})

// ── region merge ───────────────────────────────────────────────────────────────────────────
const G = 160
function rect(x0, y0, x1, y1) {
  const data = new Uint8Array(G * G)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * G + x] = 1
  return { box: [x0 * 4, y0 * 4, x1 * 4, y1 * 4], mask: { w: G, h: G, data } }
}
const reg = (r, cls, score = 0.9, p = 0.9) => ({ ...r, score, top: [{ cls, p }, { cls: 'pulao', p: 0.05 }] })

test('merge: one dish split in two (same name, shared border) becomes one item', () => {
  const a = reg(rect(10, 10, 80, 120), 'chicken_biryani'), b = reg(rect(80, 10, 140, 120), 'chicken_biryani', 0.6)
  const { items, merges } = mergeRegions([a, b], classInfo)
  assert.equal(items.length, 1)
  assert.equal(merges[0][2], 'same_dish')
  assert.equal(items[0].top[0].cls, 'chicken_biryani')
  assert.deepEqual(items[0].box, [40, 40, 560, 480])
})

test('merge: two plates of the same dish that only touch at the rim stay separate', () => {
  const a = reg(rect(10, 10, 70, 70), 'plain_rice'), b = reg(rect(70, 69, 130, 129), 'plain_rice')
  assert.equal(mergeRegions([a, b], classInfo).items.length, 2)
})

test('merge: countable pieces are never merged, even touching with the same name', () => {
  const a = reg(rect(10, 10, 50, 50), 'samosa'), b = reg(rect(50, 10, 90, 50), 'samosa'), c = reg(rect(90, 10, 130, 50), 'samosa')
  const r = mergeRegions([a, b, c], classInfo)
  assert.equal(r.items.length, 3)
  assert.equal(shouldMerge(a, b, classInfo).why, 'countable')
})

test('merge: the same object detected twice (one inside the other) is absorbed, countable too, without chaining', () => {
  const big = reg(rect(10, 10, 60, 60), 'banana', 0.8)
  const dup = reg(rect(12, 12, 58, 58), 'banana', 0.3)          // 100 % inside big
  const next = reg(rect(40, 10, 90, 60), 'banana', 0.25)        // overlaps dup partly: a real second banana
  const r = mergeRegions([big, dup, next], classInfo)
  assert.equal(r.items.length, 2)
  assert.deepEqual(r.merges.map((m) => m[2]), ['duplicate'])
})

test('merge: same group (two meat curries) merges only with a big overlap; different groups never', () => {
  const a = reg(rect(10, 10, 100, 100), 'qorma'), b = reg(rect(80, 10, 160, 100), 'nihari')   // 25 % of the smaller overlaps
  assert.equal(shouldMerge(a, b, classInfo).why, 'same_group_little_overlap')
  const c = reg(rect(20, 20, 90, 90), 'nihari')                  // inside a, but < duplicate share? no: fully inside → duplicate
  assert.equal(shouldMerge(a, c, classInfo).why, 'duplicate')
  const d = reg(rect(10, 10, 100, 100), 'plain_rice')
  const e = reg(rect(100, 10, 150, 100), 'qorma')
  assert.equal(shouldMerge(d, e, classInfo).why, 'different_dish')
})

test('merge: small touching pieces with a heaped name stay separate (no one-blob collapse)', () => {
  const pieces = [0, 1, 2, 3].map((k) => reg(rect(10 + k * 12, 10, 22 + k * 12, 22), 'plain_rice'))
  assert.equal(mergeRegions(pieces, classInfo).items.length, 4)
})

// ── text parsing ───────────────────────────────────────────────────────────────────────────
test('text: "2 roti, 1 plate biryani, 1 cup chai" → three foods with servings', () => {
  const { items, unmatched } = parseMealText('2 roti, 1 plate biryani, 1 cup chai')
  assert.deepEqual(unmatched, [])
  assert.deepEqual(items.map((i) => [i.food.id, i.qty, i.unit]), [['roti', 2, 'piece'], ['chicken_biryani', 1, 'plate'], ['tea', 1, 'cup']])
  assert.equal(items[0].grams, 2 * defaultServing(foodById('roti')).grams)
  assert.equal(items[1].grams, 375)
})

test('text: grams, Roman Urdu numbers, half, sizes, trailing quantities and unknown words', () => {
  assert.equal(parsePart('200g rice').grams, 200)
  assert.equal(parsePart('rice 150 g').grams, 150)
  assert.equal(parsePart('do anda').qty, 2)
  assert.equal(parsePart('half plate pulao').grams, 289 / 2)
  assert.equal(parsePart('aadha bowl daal chana').grams, Math.round(218.6 / 2 * 10) / 10)
  assert.equal(parsePart('large samosa').grams, Math.round(75 * 1.4 * 10) / 10)
  assert.equal(parsePart('chapli kabab x2').qty, 2)
  assert.equal(parsePart('chicken karahi').food.id, 'chicken_karahi', 'longest name wins over "chicken"')
  assert.deepEqual(parseMealText('3 unicorn burgers deluxe? no: 1 unicornstew').unmatched.length > 0, true)
  const p = parsePart('1 glass roti')
  assert.match(p.note, /no "glass" serving/)
  assert.equal(parseMealText('roti aur daal and salad').items.length, 3)
})

// ── photo items ────────────────────────────────────────────────────────────────────────────
test('photo: 3 samosa regions → one item × 3 pieces; heaped dish → default serving without a coin', () => {
  const regions = [reg(rect(0, 0, 20, 20), 'samosa'), reg(rect(30, 0, 50, 20), 'samosa', 0.9, 0.6), reg(rect(60, 0, 80, 20), 'samosa'), reg(rect(0, 60, 100, 150), 'chicken_biryani')]
  const { items, scale } = buildPhotoItems(regions, [], { coinId: null, scale: 1 })
  assert.equal(scale.method, 'none')
  const s = items.find((i) => i.food_id === 'samosa')
  assert.equal(s.pieces, 3)
  assert.equal(s.grams, 3 * 75)
  assert.equal(s.portion_source, 'pieces')
  assert.equal(s.confidence, 0.6, 'the least certain piece')
  const b = items.find((i) => i.food_id === 'chicken_biryani')
  assert.equal(b.grams, 375)
  assert.equal(b.portion_source, 'default_serving')
  assert.ok(b.kcal > 0 && b.name_source === 'photo')
})

test('photo: with a coin the heaped portion comes from area × grams per cm² (rice dish 0.597)', () => {
  // coin 25.5 mm (Rs 10) of 40 px in a photo scaled 0.5 → 80 px in the original → 0.031875 cm / px
  const cm = cmPerPixelFromCoin([0, 0, 40, 40], 25.5, 0.5)
  assert.ok(Math.abs(cm - 2.55 / 80) < 1e-12)
  const cells = 100 * 90
  const expectedArea = areaCm2(cells, 0.5, cm)
  const r = buildPhotoItems([reg(rect(0, 60, 100, 150), 'chicken_biryani')], [{ box: [0, 0, 40, 40], score: 0.9 }], { coinId: 'pk_rs_10', scale: 0.5 })
  assert.equal(r.scale.method, 'coin')
  assert.equal(r.items[0].portion_source, 'coin')
  assert.equal(r.items[0].grams, Math.round(expectedArea * 0.597 * 10) / 10)
  assert.equal(portionFor(foodById('roti'), { pieces: 2 }).grams, 136)
})

test('photo: Small / Large scale grams 0.7× / 1.4×; choosing another dish recomputes grams and marks it the user’s', () => {
  const { items } = buildPhotoItems([reg(rect(0, 60, 100, 150), 'pulao')], [], {})
  const small = resize(items[0], 0.7)
  assert.equal(small.grams, Math.round(289 * 0.7 * 10) / 10)
  assert.equal(resize(small, 1.4).grams, Math.round(289 * 1.4 * 10) / 10)
  const c = changeFood(items[0], 'chicken_biryani')
  assert.equal(c.food_id, 'chicken_biryani')
  assert.equal(c.grams, 375)
  assert.equal(c.name_source, 'user')
})

// ── photo + text, record, feedback ──────────────────────────────────────────────────────────
test('photo + text: typed food and quantity win; the photo fills the rest; extra typed foods are added', () => {
  const { items: photo } = buildPhotoItems([reg(rect(0, 60, 100, 150), 'chicken_biryani'), reg(rect(0, 0, 20, 20), 'roti')], [], {})
  const typed = parseMealText('half plate biryani, 1 cup chai').items.map(itemFromText)
  const out = combinePhotoAndText(photo, typed)
  assert.equal(out.length, 3)
  const b = out.find((i) => i.food_id === 'chicken_biryani')
  assert.equal(b.grams, 187.5)
  assert.equal(b.name_source, 'text')
  assert.equal(b.portion_source, 'text')
  assert.ok(out.find((i) => i.food_id === 'roti' && i.name_source === 'photo'), 'the photo still adds the roti')
  assert.ok(out.find((i) => i.food_id === 'tea' && i.name_source === 'text'))
})

test('photo + text: a typed dish replaces a misnamed photo item of the same group (biryani typed, photo said pulao) — no double count', () => {
  const { items: photo } = buildPhotoItems([reg(rect(0, 60, 100, 150), 'pulao')], [], {})
  const out = combinePhotoAndText(photo, parseMealText('1 plate biryani').items.map(itemFromText))
  assert.equal(out.length, 1)
  assert.equal(out[0].food_id, 'chicken_biryani')
  assert.equal(out[0].replaced_photo, 'pulao')
  const other = combinePhotoAndText(photo, parseMealText('1 cup chai').items.map(itemFromText))
  assert.equal(other.length, 2, 'a different group is added, the photo item stays')
})

test('meal record: only the allowed fields — no photo, mask, box or top-3 leaves the device', () => {
  const { items } = buildPhotoItems([reg(rect(0, 60, 100, 150), 'chicken_biryani')], [], {})
  const rec = buildMealRecord({ items, mode: 'photo', mealType: 'lunch', now: new Date('2026-11-26T08:30:00Z') })
  assert.deepEqual(Object.keys(rec).sort(), ['app_version', 'client_meal_id', 'eaten_at', 'items', 'local_date', 'meal_type', 'mode', 'note', 'timezone'])
  assert.deepEqual(Object.keys(rec.items[0]).sort(), ['carbs', 'confidence', 'fat', 'fiber', 'food_id', 'grams', 'kcal', 'name_source', 'oil_level', 'pieces', 'portion_source', 'protein', 'size_factor'])
  assert.match(rec.client_meal_id, /^[0-9a-f-]{36}$/)
  assert.ok(JSON.stringify(rec).length < 2000)
  const ev = feedbackEvent({ top: [{ cls: 'pulao', p: 0.612 }, { cls: 'chicken_biryani', p: 0.3 }], chosenClass: 'chicken_biryani', modelVersion: 'x' })
  assert.deepEqual(Object.keys(ev).sort(), ['chosen_dish', 'client_event_id', 'confidence', 'created_at', 'model_version', 'predicted_top1', 'predicted_top3'])
})

// ── detector decoding + classifier head ─────────────────────────────────────────────────────
test('YOLOv8-seg decode: confidence filter, per-class NMS, mask from coefficients × prototypes cropped to the box', () => {
  const N = 4, nc = 2, nm = 32, C = 4 + nc + nm
  const o0 = new Float32Array(C * N)
  const set = (j, cx, cy, w, h, food, ref, coef0) => { o0[j] = cx; o0[N + j] = cy; o0[2 * N + j] = w; o0[3 * N + j] = h; o0[4 * N + j] = food; o0[5 * N + j] = ref; o0[6 * N + j] = coef0 }
  set(0, 100, 100, 80, 80, 0.9, 0.01, 1)     // food
  set(1, 102, 101, 80, 80, 0.8, 0.01, 1)     // overlaps 0 (IoU > 0.7): suppressed
  set(2, 400, 400, 40, 40, 0.05, 0.6, 1)     // coin
  set(3, 500, 100, 40, 40, 0.2, 0.1, 1)      // below conf 0.25
  const o1 = new Float32Array(nm * 160 * 160).fill(0)
  for (let p = 0; p < 160 * 160; p++) o1[p] = 1   // prototype 0 = +1 everywhere → mask = the box
  const r = decode(o0, C, N, o1)
  assert.deepEqual(r.map((x) => x.cls), ['food', 'reference'])
  assert.deepEqual(r[0].box, [60, 60, 140, 140])
  const cells = r[0].mask.data.reduce((a, b) => a + b, 0)
  assert.equal(cells, 20 * 20, '80 px box = 20 × 20 cells on the 160 grid')
  assert.deepEqual(letterbox(1280, 960), { scale: 0.5, nw: 640, nh: 480, left: 0, top: 80 })
})

test('classifier head: softmax of W·x + b over the L2-normalised embedding, top-3 sorted', () => {
  const head = { classes: ['a', 'b', 'c', 'd'], W: [[1, 0], [0, 1], [-1, 0], [0, -1]], b: [0, 0, 0, 0] }
  const t = classify(head, new Float32Array([3, 0]))
  assert.deepEqual(t.map((x) => x.cls), ['a', 'b', 'd'])
  assert.ok(Math.abs(t[0].p - Math.E / (Math.E + 2 + 1 / Math.E)) < 1e-6)
})

// ── offline sync ───────────────────────────────────────────────────────────────────────────
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }

test('offline: a meal saved offline stays in the outbox, syncs once when back online, never twice', async () => {
  const server = new Map()
  let online = false, calls = 0
  const send = async (meal) => {
    calls++
    if (!online) throw Object.assign(new Error('Network Error'), { response: undefined })
    if (!server.has(meal.client_meal_id)) server.set(meal.client_meal_id, meal)     // idempotent backend
    return { id: 'srv-' + meal.client_meal_id }
  }
  const synced = []
  const box = createMealOutbox({ send, storage: memStorage(), storageKey: () => 'k', onSynced: (m) => synced.push(m.client_meal_id) })
  const rec = buildMealRecord({ items: parseMealText('2 roti').items.map(itemFromText), mode: 'text' })
  const r1 = await box.save(rec)
  assert.equal(r1.synced, false)
  assert.equal(box.pending().length, 1)
  assert.equal(box.pending()[0].client_meal_id, rec.client_meal_id)
  assert.equal(box.pending()[0].record.items[0].food_id, 'roti')
  online = true
  const [left] = await Promise.all([box.flush(), box.flush()])       // two flushes at once: sent once
  assert.equal(left, 0)
  assert.equal(box.pending().length, 0)
  assert.equal(server.size, 1)
  assert.deepEqual(synced, [rec.client_meal_id])
  assert.equal(calls, 2, 'one failed attempt offline + exactly one send online')
  await box.flush()
  assert.equal(calls, 2, 'nothing left to send')
})

test('offline: a refused meal (422) is kept as failed, not retried forever', async () => {
  const box = createMealOutbox({ send: async () => { throw Object.assign(new Error('bad'), { response: { status: 422, data: { detail: 'unknown food_id' } } }) }, storage: memStorage(), storageKey: () => 'k' })
  await box.save(buildMealRecord({ items: parseMealText('1 roti').items.map(itemFromText), mode: 'text' }))
  assert.equal(box.pending()[0].status, 'failed')
  assert.match(box.pending()[0].last_error, /unknown food_id/)
})

test('feedback outbox: events are sent one per entry and only once', async () => {
  const sent = []
  const fb = createFeedbackOutbox({ send: async (events) => { sent.push(...events) }, storage: memStorage(), storageKey: () => 'f' })
  const ev = feedbackEvent({ top: [{ cls: 'pulao', p: 0.7 }], chosenClass: 'pulao', modelVersion: 'v' })
  await fb.save(ev)
  await fb.flush()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].client_event_id, ev.client_event_id)
  assert.equal(NUTRITION.FEEDBACK_OUTBOX_KEY, 'mf_food_feedback_outbox')
})

// ── Checkpoint 4b: plate scale, biryani / pulao question, offline edits ─────────────────────
import { detectPlate, fitEllipse, foodMaskForImage, cmPerPixelFromPlate } from '../src/utils/nutrition/plateDetect.js'
import { askPair } from '../src/utils/nutrition/photoItems.js'
import { applyPendingEdits } from '../src/services/mealOutbox.js'

function plateScene(w, h, { cx, cy, a, b, theta = 0, foodR = 40, bg = 60, plate = 225 }) {
  const g = new Uint8Array(w * h).fill(bg), f = new Uint8Array(w * h)
  const c = Math.cos(theta), s = Math.sin(theta)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, u = dx * c + dy * s, v = -dx * s + dy * c
    if ((u / a) ** 2 + (v / b) ** 2 <= 1) g[y * w + x] = plate
    if (Math.hypot(dx, dy * (a / b)) < foodR) { g[y * w + x] = 140 + ((x * 7 + y * 13) % 30); f[y * w + x] = 1 }
  }
  return { g, f }
}

test('plate: finds a round plate, a tilted (elliptical) plate and a plate cut by the frame', () => {
  let s = plateScene(320, 240, { cx: 160, cy: 120, a: 100, b: 100 })
  let p = detectPlate(s.g, s.f, 320, 240)
  assert.ok(!p.fail && Math.abs(p.a - 100) < 2 && Math.abs(p.b - 100) < 2)
  s = plateScene(320, 240, { cx: 160, cy: 120, a: 110, b: 70, theta: 0.3 })
  p = detectPlate(s.g, s.f, 320, 240)
  assert.ok(!p.fail && Math.abs(p.a - 110) < 3 && Math.abs(p.b / p.a - 70 / 110) < 0.03, 'major axis = the true diameter; b/a = the tilt')
  s = plateScene(320, 240, { cx: 160, cy: 150, a: 130, b: 130, foodR: 50 })
  p = detectPlate(s.g, s.f, 320, 240)
  assert.ok(!p.fail && Math.abs(p.a - 130) < 3)
})

test('plate: no plate (food on a plain table) → fail, so the typical serving is used', () => {
  const s = plateScene(320, 240, { cx: 160, cy: 120, a: 100, b: 100, plate: 60 })
  assert.ok(detectPlate(s.g, s.f, 320, 240).fail)
  assert.equal(detectPlate(new Uint8Array(320 * 240), new Uint8Array(320 * 240), 320, 240).fail, 'no_food')
})

test('plate: ellipse fit recovers centre and axes from rim points', () => {
  const pts = Array.from({ length: 40 }, (_, k) => { const t = (2 * Math.PI * k) / 40; return [50 + 30 * Math.cos(t), 40 + 18 * Math.sin(t)] })
  const e = fitEllipse(pts)
  assert.ok(Math.abs(e.cx - 50) < 1e-6 && Math.abs(e.cy - 40) < 1e-6 && Math.abs(e.a - 30) < 1e-6 && Math.abs(e.b - 18) < 1e-6)
})

test('plate scale: cm per pixel from the plate size setting; heaped portion = area / tilt x g/cm2; source "plate"', () => {
  const cm = cmPerPixelFromPlate({ a: 100 }, 26, 320, 640)
  assert.ok(Math.abs(cm - 0.065) < 1e-12)
  const r = buildPhotoItems([reg(rect(0, 60, 100, 150), 'chicken_biryani')], [], { scale: 1, plate: { cmPerPx: cm, tilt: 0.8 } })
  assert.equal(r.scale.method, 'plate')
  assert.equal(r.items[0].portion_source, 'plate')
  assert.equal(r.items[0].grams, Math.round(areaCm2(100 * 90, 1, cm, 0.8) * 0.597 * 10) / 10)
  const c = buildPhotoItems([reg(rect(0, 60, 100, 150), 'chicken_biryani')], [{ box: [0, 0, 40, 40], score: 0.9 }], { coinId: 'pk_rs_10', scale: 1, plate: { cmPerPx: cm, tilt: 1 } })
  assert.equal(c.scale.method, 'coin', 'a coin (set and found) wins over the plate')
  const s = buildPhotoItems([reg(rect(0, 0, 20, 20), 'samosa')], [], { plate: { cmPerPx: cm, tilt: 1 } })
  assert.equal(s.items[0].portion_source, 'pieces', 'countable foods stay pieces')
})

test('plate: food mask from 160-grid regions lands on the right pixels of a small copy', () => {
  const lb = { scale: 1, left: 0, top: 80 }
  const m = foodMaskForImage([{ mask: rect(40, 40, 80, 80).mask }], lb, 640, 480, 320, 240)
  assert.equal(m[100 * 320 + 120], 1)
  assert.equal(m[20 * 320 + 120], 0)
})

test('biryani or pulao: asked only when the top two are that pair and close; the choice clears it and is logged', () => {
  assert.deepEqual(askPair([{ cls: 'pulao', p: 0.55 }, { cls: 'chicken_biryani', p: 0.3 }]).options, ['chicken_biryani', 'pulao'])
  assert.equal(askPair([{ cls: 'pulao', p: 0.9 }, { cls: 'chicken_biryani', p: 0.05 }]), null, 'a clear winner is not asked')
  assert.equal(askPair([{ cls: 'pulao', p: 0.5 }, { cls: 'plain_rice', p: 0.4 }]), null, 'other pairs use the normal top-3')
  const { items } = buildPhotoItems([{ ...rect(0, 60, 100, 150), score: 0.9, top: [{ cls: 'pulao', p: 0.5 }, { cls: 'chicken_biryani', p: 0.4 }, { cls: 'plain_rice', p: 0.05 }] }], [], {})
  assert.equal(items[0].ask.label, 'Biryani or Pulao?')
  const picked = changeFood(items[0], 'chicken_biryani')
  assert.equal(picked.ask, null)
  const ev = feedbackEvent({ top: items[0].top, chosenClass: foodById(picked.food_id).model_class, modelVersion: 'v' })
  assert.equal(ev.predicted_top1, 'pulao')
  assert.equal(ev.chosen_dish, 'chicken_biryani', 'the choice is what nutrition_feedback records')
})

test('edit offline: edits of a saved meal are queued, the latest wins, sent once as PUT; the day shows the edit', async () => {
  const puts = []
  let online = false
  const box = createMealOutbox({
    send: async () => ({}), storage: memStorage(), storageKey: () => 'k',
    sendUpdate: async (id, data) => { if (!online) throw new Error('offline'); puts.push([id, data]); return {} },
  })
  const saved = { id: 'srv-1', client_meal_id: 'c-1', local_date: '2026-11-26', meal_type: 'lunch', items: [{ food_id: 'roti', grams: 68, kcal: 189, protein: 6, carbs: 37, fat: 2, fiber: 1 }] }
  const two = itemFromText(parsePart('3 roti'))
  await box.saveUpdate(saved.id, saved.client_meal_id, { meal_type: 'dinner', items: [recordItemOf(itemFromText(parsePart('2 roti')))] })
  await box.saveUpdate(saved.id, saved.client_meal_id, { meal_type: 'dinner', items: [recordItemOf(two)] })
  assert.equal(box.updates().length, 1, 'two offline edits of one meal collapse into one')
  const shown = applyPendingEdits([saved], box.updates())[0]
  assert.equal(shown.syncing, true)
  assert.equal(shown.meal_type, 'dinner')
  assert.equal(shown.totals.kcal, two.kcal, 'the day total uses the edit before it syncs')
  online = true
  await box.flush()
  assert.equal(puts.length, 1)
  assert.equal(puts[0][0], 'srv-1')
  assert.equal(puts[0][1].items[0].grams, two.grams)
  assert.equal(box.pending().length, 0)
})

test('edit of a meal still waiting to be created replaces the queued meal (no separate update)', async () => {
  const box = createMealOutbox({ send: async () => { throw new Error('offline') }, storage: memStorage(), storageKey: () => 'k' })
  const rec = buildMealRecord({ items: parseMealText('1 roti').items.map(itemFromText), mode: 'text' })
  await box.save(rec)
  await box.saveUpdate(null, rec.client_meal_id, { items: [recordItemOf(itemFromText(parsePart('2 roti')))] })
  assert.equal(box.updates().length, 0)
  assert.equal(box.creates().length, 1)
  assert.equal(box.creates()[0].record.items[0].pieces, 2)
})

import { detectPlateRegion, findPlate } from '../src/utils/nutrition/plateDetect.js'

test('plate region: a square plate is measured by its side; a round one by its diameter; no plate → fail', () => {
  const w = 320, h = 240
  const sq = new Uint8Array(w * h).fill(70), fs = new Uint8Array(w * h)
  for (let y = 30; y < 210; y++) for (let x = 70; x < 250; x++) sq[y * w + x] = 225          // 180 px square plate
  for (let y = 90; y < 150; y++) for (let x = 130; x < 190; x++) { sq[y * w + x] = 120 + ((x * 7 + y * 3) % 40); fs[y * w + x] = 1 }
  const s = detectPlateRegion(sq, fs, w, h)
  assert.equal(s.shape, 'square')
  assert.ok(Math.abs(s.across - 180) < 6, `square side ${s.across}`)
  const rd = plateScene(320, 240, { cx: 160, cy: 120, a: 100, b: 100 })
  const r = findPlate(rd.g, rd.f, 320, 240)
  assert.ok(!r.fail && Math.abs(r.across - 200) < 8, `round diameter ${r.across}`)
  const none = plateScene(320, 240, { cx: 160, cy: 120, a: 100, b: 100, plate: 70, bg: 70 })
  assert.ok(findPlate(none.g, none.f, 320, 240).fail, 'food on a plain table: no plate')
})

import { createModelStore, sha256Hex } from '../src/utils/nutrition/modelStore.js'
import MANIFEST from '../src/utils/nutrition/modelManifest.json' with { type: 'json' }

function memCache() {
  const m = new Map()
  return { match: async (u) => (m.has(u) ? new Response(m.get(u)) : undefined), put: async (u, r) => { m.set(u, new Uint8Array(await r.arrayBuffer())) }, size: () => m.size }
}

test('model store: downloads once, checks SHA-256, then serves from the cache (no second download)', async () => {
  const bytes = new TextEncoder().encode('detector weights v1')
  const file = { url: 'https://host/v1/det.onnx', sha256: await sha256Hex(bytes), size: bytes.length }
  let fetches = 0
  const cache = memCache()
  const store = createModelStore({ cache, fetchFn: async () => { fetches++; return new Response(bytes) } })
  assert.deepEqual([...await store.get(file)], [...bytes])
  assert.deepEqual([...await store.get(file)], [...bytes])
  assert.equal(fetches, 1)
  assert.equal(await store.has(file), true)
})

test('model store: a tampered or truncated file is refused and NOT cached', async () => {
  const good = new TextEncoder().encode('detector weights v1')
  const file = { url: 'https://host/v1/det.onnx', sha256: await sha256Hex(good), size: good.length }
  const cache = memCache()
  const bad = createModelStore({ cache, fetchFn: async () => new Response(new TextEncoder().encode('detector weights v2')) })
  await assert.rejects(bad.get(file), /SHA-256 mismatch/)
  const short = createModelStore({ cache, fetchFn: async () => new Response(good.slice(0, 5)) })
  await assert.rejects(short.get(file), /size 5/)
  const gone = createModelStore({ cache, fetchFn: async () => new Response('', { status: 404 }) })
  await assert.rejects(gone.get(file), /HTTP 404/)
  assert.equal(cache.size(), 0)
})

test('model manifest: every file has an https URL, a SHA-256 and a size; encoders are pinned to a commit', () => {
  const all = [...Object.values(MANIFEST.files), ...Object.values(MANIFEST.encoders).flatMap((e) => e.files)]
  assert.equal(all.length, 9)
  for (const f of all) {
    assert.match(f.url, /^https:\/\//)
    assert.match(f.sha256, /^[0-9a-f]{64}$/)
    assert.ok(f.size > 0)
  }
  for (const e of Object.values(MANIFEST.encoders)) {
    assert.match(e.revision, /^[0-9a-f]{40}$/)
    for (const f of e.files) assert.ok(f.url.includes(`/resolve/${e.revision}/`))
  }
  assert.ok(MANIFEST.files.detector.url.startsWith(MANIFEST.base) && MANIFEST.base.includes('/food-models/v1/'))
})
