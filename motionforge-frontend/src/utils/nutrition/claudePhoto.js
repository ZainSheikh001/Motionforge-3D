/**
 * The Claude Code food API (food-claude-server/server.py) → Log meal items. Pure.
 * Claude identifies ANY food and estimates the portion and its nutrients (its own numbers, even for the app's known
 * foods). An item keeps Claude's per-100 g values (`ai_per100`), so changing grams / size / pieces rescales Claude's
 * numbers; choosing a different dish from the food table switches that item to the table's maths (photoItems.changeFood).
 * Saved as portion_source 'ai' with custom_name = Claude's name (migration 025); food_id only when it is a table food.
 */
const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'fiber']
const r1 = (x) => Math.round(x * 10) / 10

/** Per-100 g values from an item's nutrients and grams (Claude's estimate, or a saved 'ai' item being edited). */
export function aiPer100(it) {
  if (!it?.grams) return null
  return Object.fromEntries(NUTRIENTS.map((k) => [k, it[k] == null ? null : (it[k] * 100) / it.grams]))
}

/** Nutrients of an AI item at its current grams. */
export function aiNutrients(item) {
  const p = item.ai_per100
  return Object.fromEntries(NUTRIENTS.map((k) => [k, p[k] == null ? (k === 'fiber' ? null : 0) : r1((p[k] * item.grams) / 100)]))
}

export function itemsFromClaude(resp) {
  return (resp?.items ?? []).filter((it) => it?.name && it.grams > 0).map((it) => ({
    ai: true, custom_name: String(it.name).slice(0, 80), food_id: it.food_id ?? null,
    grams: it.grams, base_grams: it.grams, pieces: it.pieces ?? null, size_factor: 1, oil_level: null,
    confidence: it.confidence ?? null, name_source: 'photo', portion_source: 'ai', top: [], ask: null,
    ai_per100: aiPer100(it), kcal: it.kcal, protein: it.protein ?? 0, carbs: it.carbs ?? 0, fat: it.fat ?? 0, fiber: it.fiber ?? null,
  }))
}

/** A saved 'ai' item opened for editing gets its per-100 g values back from what was saved. */
export const editableItem = (it) => (it.portion_source === 'ai' && it.grams > 0 && !it.ai_per100 ? { ...it, ai: true, ai_per100: aiPer100(it) } : it)

/** The line under the photo: "Found 2 items · Claude, 6.8 s · <notes>" */
export function claudeInfoText(resp, found) {
  const parts = [`Found ${found} ${found === 1 ? 'item' : 'items'}`, `Claude, ${((resp?.model_ms ?? 0) / 1000).toFixed(1)} s`]
  if (resp?.notes) parts.push(resp.notes)
  return parts.join(' · ')
}

/** A saved / logged item's display name: Claude's name, else the food table's. */
export const itemName = (it, foodById) => it.custom_name || foodById(it.food_id)?.name || it.food_id || 'Food'
