/** Meal plan helpers (Checkpoint 6c) — pure. The plan comes from the backend (app/meals); this turns a planned meal
 *  into a meal record (same food table, same nutrient maths as any logged meal) and formats it. */
import { foodById } from './catalog'
import { withNutrients } from './mealRecord'

export const SLOT_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' }
export const PLAN_NOTE = 'plan:'

/** Items of a planned meal → meal-record items (nutrients from the bundled food table, like every logged meal). */
export function planItems(entry) {
  return (entry?.items ?? []).map((it) => withNutrients({
    food_id: it.food_id, grams: it.grams, pieces: it.pieces ?? null, size_factor: 1, oil_level: null,
    name_source: 'user', portion_source: 'user', confidence: null,
  }))
}

/** "Roti × 2", "Chicken karahi 240 g", "Chai (doodh patti) 1 cup" */
export function itemText(it) {
  const f = foodById(it.food_id)
  const name = f?.name || it.food_id.replace(/_/g, ' ')
  if (it.pieces) return `${name} × ${it.pieces}`
  if (f?.category === 'drink') return `${name} · 1 cup`
  return `${name} ${Math.round(it.grams)} g`
}

/** The day's numbers: logged + planned, against the targets. */
export function dayNumbers(plan) {
  const sum = (pred, k) => plan.slots.filter(pred).reduce((a, s) => a + ((s.nutrients ?? {})[k] ?? 0), 0)
  return {
    eatenKcal: sum((s) => s.status === 'eaten', 'kcal'), eatenProtein: sum((s) => s.status === 'eaten', 'protein'),
    plannedKcal: sum((s) => s.status !== 'eaten', 'kcal'), plannedProtein: sum((s) => s.status !== 'eaten', 'protein'),
  }
}

/** Labels for food-table values that are sourced but may differ from what a user drinks / eats (data check,
 *  2026-11-29). The values themselves are unchanged. */
export const FOOD_NOTES = {
  tea: 'Chai is counted as all-milk doodh patti with sugar (2 published recipes): about 190 kcal a 240 g cup. Chai made with water, or a smaller cup, has less.',
  pakora: 'Pakoras use the USDA value: about 125 kcal per 100 g. Deep-fried street pakoras have more.',
}

/** The notes that apply to a meal (once each). */
export const notesFor = (entry) => [...new Set((entry?.items ?? []).map((it) => FOOD_NOTES[it.food_id]).filter(Boolean))]

/** The show-only week (GET /meal-plan/week): today's entry, which the Nutrition page section shows — the same object
 *  the week view shows for today, so the two can never differ. */
export const dayOf = (week, isoDate) => week?.days?.find((d) => d.date === isoDate) ?? null
export const WEEKDAY = (isoDate) => new Date(`${isoDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })
