/** Meal plans (Checkpoint 6c). All network calls go through services/api.js; logging a planned meal uses the meal
 *  outbox (offline-safe, idempotent) like any other meal. */
import { getMealPlan, getMealPlanWeek, mealPlanSwap, mealPlanChoose, mealPlanHide, mealPlanNext } from './api'
import { saveMeal } from './mealService'
import { buildMealRecord } from '../utils/nutrition/mealRecord'
import { planItems, PLAN_NOTE } from '../utils/nutrition/mealPlan'

const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } }

export const loadMealPlan = async () => (await getMealPlan(tz())).data
/** This week's show-only plan (Mon–Sun). The Nutrition page section shows today's entry from this same response. */
export const loadMealPlanWeek = async () => (await getMealPlanWeek(tz())).data
export const swapOptions = async (slot) => (await mealPlanSwap(slot, tz())).data
export const chooseMeal = async (slot, templateId) => (await mealPlanChoose(slot, templateId, tz())).data
export const hideMeal = async (templateId) => (await mealPlanHide(templateId, tz())).data
export const whatShouldIEat = async () => (await mealPlanNext(tz())).data

/** "Log this": the planned meal as a meal record for its slot (meal_type), noted as from the plan. */
export async function logPlanned(slot, entry) {
  const record = buildMealRecord({ items: planItems(entry), mode: 'text', mealType: slot, note: `${PLAN_NOTE}${entry.template_id}` })
  return saveMeal(record)
}
