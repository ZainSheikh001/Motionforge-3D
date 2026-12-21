/**
 * Meals: save (outbox first, then POST /meals — idempotent), daily summary, history, edit / delete,
 * food feedback, nutrition settings. All network calls go through services/api.js.
 *
 *   saveMeal(record)       outbox → backend; resolves after one attempt, never loses the meal
 *   loadDay(date)          the server's day + this device's unsynced meals for that date
 *   initMealSync()         flush on app load and on the browser's `online` event
 */
import {
  saveMeal as apiSaveMeal, getMealDay, getMealDays, getMeals, updateMeal as apiUpdateMeal, deleteMeal as apiDeleteMeal,
  sendFoodFeedback, getNutritionSettings, putNutritionSettings,
} from './api'
import { applyPendingEdits, createFeedbackOutbox, createMealOutbox } from './mealOutbox'
import useAuthStore from '../store/authStore'
import { NUTRITION, SYNC } from '../utils/constants'
import { totals } from '../utils/nutrition/nutritionMath'

const uid = () => useAuthStore.getState().user?.id ?? 'anon'
const listeners = new Set()
export const onMealsChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => listeners.forEach((fn) => fn())

export const mealOutbox = createMealOutbox({
  send: async (meal) => (await apiSaveMeal(meal)).data,
  sendUpdate: async (id, data) => (await apiUpdateMeal(id, data)).data,
  storage: window.localStorage,
  storageKey: () => `${NUTRITION.OUTBOX_KEY}:${uid()}`,
  onSynced: changed,
  onChange: changed,
})

const feedbackOutbox = createFeedbackOutbox({
  send: async (events) => (await sendFoodFeedback(events)).data,
  storage: window.localStorage,
  storageKey: () => `${NUTRITION.FEEDBACK_OUTBOX_KEY}:${uid()}`,
})

let retryTimer = null
function scheduleRetry(attempt = 1) {
  window.clearTimeout(retryTimer)
  if (!navigator.onLine || !mealOutbox.pending().some((x) => x.status === 'pending')) return
  const delay = Math.min(5 * 60_000, SYNC.RETRY_BASE_MS * 2 ** Math.min(attempt, 6))
  retryTimer = window.setTimeout(async () => {
    const left = await mealOutbox.flush()
    await feedbackOutbox.flush()
    if (left) scheduleRetry(attempt + 1)
  }, delay)
}

export async function saveMeal(record) {
  const res = await mealOutbox.save(record)
  if (!res.synced) scheduleRetry()
  return res
}

export const logFeedback = (event) => feedbackOutbox.save(event).catch(() => {})

let started = false
export function initMealSync() {
  if (started) return
  started = true
  const flush = async () => { await mealOutbox.flush(); await feedbackOutbox.flush(); scheduleRetry() }
  window.addEventListener('online', flush)
  flush()
}

export const pendingMeals = () => mealOutbox.creates()

/** One local day: server meals (+ this device's unsent edits) + unsynced new meals of that date. */
export async function loadDay(date) {
  const pending = mealOutbox.creates().filter((x) => x.record.local_date === date)
    .map((x) => ({ ...x.record, id: null, syncing: true, status: x.status, totals: totals(x.record.items) }))
  let server = { meals: [], totals: totals([]) }, offline = false
  const key = `mf_meal_day:${uid()}:${date}`
  try {
    server = (await getMealDay(date)).data
    try { window.localStorage.setItem(key, JSON.stringify(server)) } catch { /* storage full: offline view only */ }
  } catch {
    offline = true
    // offline: the last copy of this day from the server, so its meals (and edits to them) still show
    try { server = JSON.parse(window.localStorage.getItem(key)) ?? server } catch { /* none */ }
  }
  const ids = new Set(server.meals.map((m) => m.client_meal_id))
  const meals = [...applyPendingEdits(server.meals, mealOutbox.updates()), ...pending.filter((p) => !ids.has(p.client_meal_id))]
  return { date, meals, totals: totals(meals.flatMap((m) => m.items)), offline }
}

/** Edit a meal (saved or still queued): through the outbox, so it works offline and syncs once. */
export async function editMeal(meal, data) {
  const res = await mealOutbox.saveUpdate(meal.id, meal.client_meal_id, data)
  if (!res.synced) scheduleRetry()
  changed()
  return res
}

export async function loadHistory(from, to) {
  return (await getMealDays(from, to)).data.days
}
export const listMeals = async (params) => (await getMeals(params)).data
export const deleteMeal = async (id) => { await apiDeleteMeal(id); changed() }

const SETTINGS_KEY = 'mf_nutrition_settings'
export async function loadSettings() {
  try {
    const s = (await getNutritionSettings()).data
    window.localStorage.setItem(`${SETTINGS_KEY}:${uid()}`, JSON.stringify(s))
    return s
  } catch {
    try { return JSON.parse(window.localStorage.getItem(`${SETTINGS_KEY}:${uid()}`)) ?? { plate_diameter_cm: 26, coin_id: null } } catch { return { plate_diameter_cm: 26, coin_id: null } }
  }
}
export async function saveSettings(s) {
  const r = (await putNutritionSettings(s)).data
  window.localStorage.setItem(`${SETTINGS_KEY}:${uid()}`, JSON.stringify(r))
  return r
}
