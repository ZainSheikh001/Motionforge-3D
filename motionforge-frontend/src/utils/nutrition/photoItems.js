// Photo regions (after regionMerge) → meal items. Pure, so the photo pipeline's decisions are tested
// without a model:
//   - each region's dish = the classifier's top-1 (top-3 kept for the user's choice);
//   - countable foods: regions of the same food become ONE item with pieces = number of regions
//     (3 samosas → "Samosa × 3"); pieces are never merged into one blob;
//   - heaped foods: one item per region; grams from the coin scale if the user set a coin and one was
//     detected, else the default serving (utils/nutrition/portion.js);
//   - nutrients from the catalogue (utils/nutrition/nutritionMath.js).
import { coinById, foodById, foodForClass } from './catalog.js'
import { maskArea } from './regionMerge.js'
import { cmPerPixelFromCoin, portionFor } from './portion.js'
import { withNutrients } from './mealRecord.js'
import { NUTRITION } from '../constants.js'

/** A look-alike pair to ask about (NUTRITION.ASK_PAIRS), or null: top two are the pair and close. */
export function askPair(top) {
  if (!top || top.length < 2) return null
  for (const a of NUTRITION.ASK_PAIRS) {
    const set = new Set(a.classes)
    if (set.has(top[0].cls) && set.has(top[1].cls) && top[0].cls !== top[1].cls && top[0].p - top[1].p < a.margin) {
      return { label: a.label, options: a.classes }
    }
  }
  return null
}

/**
 * @param regions  merged food regions: { top: [{cls, p}], mask, box, score, merged_from }
 * @param coins    detected reference regions: { box, score }
 * @param ctx      { coinId, scale (letterbox scale) }
 * → { items, scale: { method: 'coin' | 'none', cmPerPx, coin } }
 */
export function buildPhotoItems(regions, coins, { coinId = null, scale = 1, plate = null } = {}) {
  let cmPerPx = null, coin = null, method = 'none', tilt = 1
  if (coinId && coins.length) {
    coin = coinById(coinId)
    const best = [...coins].sort((a, b) => b.score - a.score)[0]
    if (coin) cmPerPx = cmPerPixelFromCoin(best.box, coin.diameter_mm, scale)
    if (cmPerPx) method = 'coin'
  }
  // no coin → the detected plate as the ruler (plate = { cmPerPx, tilt } from plateDetect + the plate size setting)
  if (!cmPerPx && plate?.cmPerPx) { cmPerPx = plate.cmPerPx; tilt = plate.tilt ?? 1; method = 'plate' }
  const items = []
  const countable = new Map()          // food id → item (pieces add up)
  for (const r of regions) {
    const food = foodForClass(r.top?.[0]?.cls)
    if (!food) continue
    const base = { food_id: food.id, top: r.top, confidence: Math.round(r.top[0].p * 1000) / 1000, name_source: 'photo', size_factor: 1, oil_level: null, ask: askPair(r.top) }
    if (food.category === 'countable') {
      const it = countable.get(food.id)
      if (it) { it.pieces += 1; it.confidence = Math.min(it.confidence, base.confidence); continue }
      const c = { ...base, pieces: 1 }
      countable.set(food.id, c)
      items.push(c)
    } else {
      const ctx = { maskCells: r.mask ? maskArea(r.mask) : 0, scale, cmPerPx, scaleSource: method, tilt }
      const p = portionFor(food, ctx)
      items.push({ ...base, pieces: null, grams: p.grams, portion_source: p.source, base_grams: p.base, portion_ctx: ctx })
    }
  }
  for (const it of items) {
    if (it.pieces != null) {
      const p = portionFor(foodForClass(it.top[0].cls), { pieces: it.pieces })
      it.grams = p.grams
      it.base_grams = p.base
      it.portion_source = 'pieces'
    }
  }
  return { items: items.map(withNutrients), scale: { method, cmPerPx, coin } }
}

/**
 * The user picked another dish (top-3 or the full list): grams follow the new food — pieces × its piece
 * weight, or the same photo area × its grams per cm², or its default serving. name_source → 'user'.
 */
export function changeFood(item, foodId) {
  const food = foodById(foodId)
  if (!food) return item
  const ctx = item.portion_ctx || {}
  const pieces = food.category === 'countable' ? (item.pieces ?? 1) : null
  const p = portionFor(food, { ...ctx, pieces: pieces ?? 1 })
  return withNutrients({ ...item, food_id: food.id, pieces, base_grams: p.base, grams: Math.round(p.base * (item.size_factor || 1) * 10) / 10,
    portion_source: item.portion_source === 'user' || item.portion_source === 'text' ? item.portion_source : p.source,
    name_source: item.name_source === 'text' ? 'text' : 'user', oil_level: null, ask: null,
    // a Claude item switched to a table food uses the table's maths from now on
    ai: false, ai_per100: undefined, custom_name: null })
}

/** Apply the Small / Normal / Large factor to an item (from its unscaled grams). */
export function resize(item, factor) {
  const base = item.base_grams ?? item.grams / (item.size_factor || 1)
  return withNutrients({ ...item, size_factor: factor, grams: Math.round(base * factor * 10) / 10 })
}
