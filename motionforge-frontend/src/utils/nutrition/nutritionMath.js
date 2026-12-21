// Nutrition maths: per-100 g values × grams, oil level, size factor, totals, the energy check.
// Pure functions. Values are estimates: the UI always shows them with "≈".
import { NUTRITION } from '../constants.js'
import { oilFactors } from './catalog.js'

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber']
const r1 = (x) => Math.round(x * 10) / 10

/** Per-100 g values of a food at an oil level (fat × factor; kcal ± 9 per g of fat changed). */
export function per100At(food, oilLevel = 'normal') {
  const p = { ...food.per100 }
  const f = oilFactors(food)
  if (!f || !oilLevel || oilLevel === 'normal') return p
  const factor = oilLevel === 'less' ? f.less : oilLevel === 'more' ? f.more : 1
  const fat = (p.fat ?? 0) * factor
  p.kcal = (p.kcal ?? 0) + (fat - (p.fat ?? 0)) * NUTRITION.KCAL_PER_G_FAT
  p.fat = fat
  return p
}

/** Nutrients of `grams` of a food (rounded to 0.1). fiber may be null (no value in the table). */
export function nutrientsFor(food, grams, { oilLevel = 'normal' } = {}) {
  const p = per100At(food, oilLevel)
  const out = {}
  for (const k of NUTRIENTS) out[k] = p[k] == null ? (k === 'fiber' ? null : 0) : r1((p[k] * grams) / 100)
  return out
}

/** Sum of items' nutrients (null fibre counts as 0, like the server's totals). */
export function totals(items) {
  const t = Object.fromEntries(NUTRIENTS.map((k) => [k, 0]))
  for (const it of items) for (const k of NUTRIENTS) t[k] += Number(it[k] ?? 0)
  for (const k of NUTRIENTS) t[k] = r1(t[k])
  return t
}

/**
 * Energy check: kcal vs Atwater from the macros (4 protein, 4 carbs net of fibre, 9 fat, 2 fibre).
 * The food table mixes carbohydrate conventions (USDA includes fibre, PK FCT doesn't), so a gap of a few
 * % is normal; > maxPct is flagged. → { atwater, diffPct, ok }
 */
export function energyCheck(v, { carbsIncludeFiber = true, maxPct = 15 } = {}) {
  const fb = v.fiber ?? 0
  const carbs = carbsIncludeFiber ? v.carbs - fb : v.carbs
  const atwater = 4 * v.protein + 4 * carbs + 9 * v.fat + 2 * fb
  const diffPct = v.kcal ? ((atwater - v.kcal) / v.kcal) * 100 : 0
  return { atwater: r1(atwater), diffPct: r1(diffPct), ok: Math.abs(diffPct) <= maxPct }
}

/** "≈ 420 kcal" style label. */
export const approx = (x, unit = '') => `≈ ${Math.round(x)}${unit ? ` ${unit}` : ''}`
