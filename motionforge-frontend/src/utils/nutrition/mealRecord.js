// The meal record (the only nutrition payload — never a photo) and the rules that build its items.
//
// Item (UI + record): { food_id, grams, kcal, protein, carbs, fat, fiber, pieces, size_factor,
//   oil_level, name_source: photo|text|user, portion_source: coin|plate|default_serving|pieces|text|user,
//   confidence, top? (photo top-3, UI only) }
import { APP_VERSION } from '../constants.js'
import { localDateStr } from '../workoutPlanGenerator.js'
import { foodById } from './catalog.js'
import { nutrientsFor } from './nutritionMath.js'
import { aiNutrients } from './claudePhoto.js'

export const newClientId = () =>
  (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    }))

export const localTimezone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

/** Recompute an item's nutrients from its food, grams and oil level (after any edit). */
export function withNutrients(item) {
  if (item.ai_per100) return { ...item, ...aiNutrients(item) }   // Claude's own estimate, rescaled to the grams
  const food = foodById(item.food_id)
  if (!food) return item
  return { ...item, ...nutrientsFor(food, item.grams, { oilLevel: item.oil_level || 'normal' }) }
}

/** E2E 2026-12-06: "How much of it did you eat?" — the user's share of a dish (1 = all, 0.5 = half …). Every item's grams
 *  (and pieces) scale, and its nutrients are recomputed the usual way (Claude items from their own per-100 g values). */
export const MEAL_SHARES = [[1, 'All of it'], [0.5, 'Half'], [1 / 3, 'A third'], [0.25, 'A quarter']]
export function shareOf(items, share = 1) {
  if (!(share > 0) || share === 1) return items
  return items.map((it) => withNutrients({
    ...it,
    grams: Math.round(it.grams * share * 10) / 10,
    base_grams: (it.base_grams ?? it.grams) * share,
    pieces: it.pieces ? Math.max(1, Math.round(it.pieces * share)) : it.pieces,
  }))
}
/** The analysis describes a shared / serving dish (Claude's note: "shared serving platter", "family-size", "for 4 people"). */
export const looksShared = (note) => /\bshar(ed|ing)\b|platter|serving (dish|bowl|tray)|family[- ]size|for \d+ (people|persons)|whole (dish|pot|tray)/i.test(String(note ?? ''))

/** Item from a parsed text entry (utils/nutrition/textParser.js). */
export function itemFromText(p) {
  return withNutrients({
    food_id: p.food.id, grams: p.grams, pieces: p.food.category === 'countable' && (p.unit === 'piece' || p.unit === 'egg' || p.unit === 'slice') ? p.qty : null,
    size_factor: 1, oil_level: null, name_source: 'text', portion_source: 'text', confidence: null, text: p.text,
  })
}

/**
 * Photo + text: what the user typed always wins; the photo fills the rest.
 *  - a typed food that the photo also found (same food, or same image class — else the same food group,
 *    since the photo may have misnamed it) replaces that photo item (typed name + typed quantity);
 *  - photo items nobody typed stay;
 *  - typed foods the photo didn't see are added.
 */
export function combinePhotoAndText(photoItems, textItems) {
  const used = new Set()
  const out = photoItems.map((p) => ({ ...p }))
  for (const t of textItems) {
    const tf = foodById(t.food_id)
    const free = (i) => !used.has(i) && out[i].name_source === 'photo'
    // 1. same food or same image class; 2. else a photo item of the same food group (the photo may have
    //    misnamed it, e.g. biryani seen as pulao) — otherwise the same plate would be counted twice
    let k = out.findIndex((p, i) => free(i) && (p.food_id === t.food_id || (tf?.model_class && foodById(p.food_id)?.model_class === tf.model_class)))
    if (k < 0 && tf) k = out.findIndex((p, i) => free(i) && foodById(p.food_id)?.group === tf.group)
    if (k >= 0) {
      used.add(k)
      out[k] = { ...t, name_source: 'text', portion_source: 'text', confidence: out[k].confidence ?? null, top: out[k].top, replaced_photo: out[k].food_id }
    } else out.push(t)
  }
  return out
}

/** The fields of an item that are saved (no top-3, masks or UI state). */
export const recordItem = (it) => ({
  // custom_name only when set (migration 025), so older backends still accept every other meal
  food_id: it.food_id ?? null, ...(it.custom_name ? { custom_name: it.custom_name } : {}), grams: it.grams,
  kcal: it.kcal, protein: it.protein, carbs: it.carbs, fat: it.fat,
  fiber: it.fiber ?? null, pieces: it.pieces ?? null, size_factor: it.size_factor ?? 1, oil_level: it.oil_level ?? null,
  name_source: it.name_source, portion_source: it.portion_source, confidence: it.confidence ?? null,
})

/** The record sent to POST /meals (and kept in the outbox). */
export function buildMealRecord({ items, mode, mealType = 'meal', note = null, now = new Date(), clientMealId = newClientId() }) {
  return {
    client_meal_id: clientMealId,
    eaten_at: now.toISOString(),
    timezone: localTimezone(),
    local_date: localDateStr(now),
    meal_type: mealType,
    mode,
    note: note || null,
    app_version: APP_VERSION,
    items: items.filter((it) => it.grams > 0).map(recordItem),
  }
}

/** Feedback event: the photo's prediction and what the user kept / picked. Never image data. */
export function feedbackEvent({ top, chosenClass, modelVersion, now = new Date() }) {
  return {
    client_event_id: newClientId(),
    predicted_top1: top[0].cls,
    predicted_top3: top.slice(0, 3).map((t) => t.cls),
    chosen_dish: chosenClass,
    confidence: Math.round(top[0].p * 1000) / 1000,
    model_version: modelVersion,
    created_at: now.toISOString(),
  }
}
