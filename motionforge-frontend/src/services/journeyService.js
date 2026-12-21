/**
 * Daily targets, weight log, Journey and the Adaptive Coach. All network calls go through services/api.js.
 *
 *   loadTargets()            GET /nutrition/targets (cached per user for offline)
 *   saveTargetsProfile(p)    PUT /nutrition/profile → the new targets
 *   logWeight(date, kg)      outbox → PUT /weights/{date} (idempotent; works offline)
 *   loadJourney(weeks)       GET /nutrition/journey + unsynced weights
 *   reviewPlan(plan)         POST /coach/review (this week's suggestions) → caches approved changes
 *   decide(id, action)       approve | reject | undo  → caches approved changes
 */
import {
  getNutritionTargets, putNutritionProfile, getHealthScreening, putHealthScreening, putWeight, getWeights, coachWeeklyReview, coachWeeklyAnswer, coachWeeklyReport, coachWeeklyReportDecide, coachWeeklyReports, coachWeeklyReportWeek, coachMonthlyReport, habitsSync, getJourney, coachReview, getCoachAdjustments, coachDecide, coachReset,
} from './api'
import { createWeightOutbox, mergeWeights } from './weightOutbox'
import useAuthStore from '../store/authStore'
import { writePlanDeltas } from '../utils/coach/planOverlay'
import { planDays, planVolume, planRepsBand, getPlanWeek } from '../utils/workoutPlanGenerator'

const uid = () => useAuthStore.getState().user?.id ?? 'anon'
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'UTC' } }
const listeners = new Set()
export const onJourneyChanged = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => listeners.forEach((fn) => fn())

const cacheGet = (k) => { try { return JSON.parse(window.localStorage.getItem(`${k}:${uid()}`) || 'null') } catch { return null } }
const cacheSet = (k, v) => { try { window.localStorage.setItem(`${k}:${uid()}`, JSON.stringify(v)) } catch { /* full */ } }

export const weightOutbox = createWeightOutbox({
  send: async (date, kg) => (await putWeight(date, kg)).data,
  storage: window.localStorage,
  storageKey: () => `mf_weight_outbox:${uid()}`,
  onChange: changed,
})

let started = false
export function initJourneySync() {
  if (started) return
  started = true
  window.addEventListener('online', () => { weightOutbox.flush() })
  weightOutbox.flush()
}

export async function loadTargets() {
  try {
    const t = (await getNutritionTargets(tz())).data
    cacheSet('mf_targets', t)
    changed()
    return { ...t, offline: false }
  } catch (e) {
    const t = cacheGet('mf_targets')
    if (t) return { ...t, offline: true }
    throw e
  }
}

/** Partial: only the fields sent change (targets sheet, or the Settings toggles). */
export async function saveTargetsProfile(profile) {
  const t = (await putNutritionProfile(profile, tz())).data
  cacheSet('mf_targets', t)
  changed()
  return t
}

/** The last targets response on this device: hide_calories, clearance_advised, … (null = never loaded). */
export const cachedTargets = () => cacheGet('mf_targets')

export async function loadScreening() {
  return (await getHealthScreening()).data.screening
}
export async function saveScreening(answers) {
  const s = (await putHealthScreening(answers)).data.screening
  await loadTargets().catch(() => {})            // refresh the cached clearance flag
  return s
}

export async function logWeight(date, kg) {
  const r = await weightOutbox.save(date, kg)
  changed()
  return r
}

/** Weigh-ins since `from` ("YYYY-MM-DD"), with this device's unsynced ones (everyone: Workout only too). */
export async function loadWeights(from) {
  let items, offline = false
  try {
    items = (await getWeights({ from })).data.items
    cacheSet('mf_weights', items)
  } catch (e) {
    items = cacheGet('mf_weights')
    offline = true
    if (!items) throw e
  }
  return { items: mergeWeights(items, weightOutbox.pending()), offline }
}

export async function loadJourney(weeks = 4) {
  let data, offline = false
  try {
    data = (await getJourney({ weeks, tz: tz() })).data
    cacheSet(`mf_journey_${weeks}`, data)
  } catch (e) {
    data = cacheGet(`mf_journey_${weeks}`)
    offline = true
    if (!data) throw e
  }
  return { ...data, weights: mergeWeights(data.weights, weightOutbox.pending()), offline }
}

// ── Adaptive Coach ─────────────────────────────────────────────────────────────
/** What the Coach reviews: each exercise of the user's plan with its GENERATED volume and the level's
 *  reps band (the server adds the approved changes and enforces the bounds). */
export function coachPlan(mode, prefs, week = getPlanWeek()) {
  const level = prefs?.fitness_level || 'intermediate'
  const base = planVolume(mode, level, week)
  const band = planRepsBand(mode, level)
  return [...new Set(planDays(mode, prefs?.workout_goal || 'strength').flatMap((d) => d.exercises))]
    .map((exercise) => ({ exercise, sets: base.sets, reps: base.reps, reps_band: band }))
}

const keep = (state) => { if (state?.deltas) writePlanDeltas(state.deltas, undefined, state.holds); changed(); return state }

export async function loadCoachState() {
  return keep((await getCoachAdjustments()).data)
}
export async function reviewPlan(plan) {
  return keep((await coachReview(plan, tz())).data)
}
export async function decide(id, action) {
  return keep((await coachDecide(id, action, tz())).data)
}
/** Checkpoint 6b: the weekly review (layer ON + Guided) — one diagnosis and at most one change a week. */
export async function weeklyReview(plan) {
  return keep((await coachWeeklyReview(plan, tz())).data)
}
/** The deep weekly report (everyone): created on the first call of the week, then the saved one. One request at a
 *  time (the Dashboard and My Plan can ask together). */
let reportInFlight = null
export function weeklyReport() {
  reportInFlight ??= coachWeeklyReport(tz()).then((r) => { cacheSet('mf_weekly_report', r.data); return r.data })
    .finally(() => { reportInFlight = null })
  return reportInFlight
}
export const cachedWeeklyReport = () => cacheGet('mf_weekly_report')
/** accept (the change applies now) | keep (declined) | got_it (a tip). A calorie change refreshes the targets. */
export async function decideWeeklyReport(action) {
  const rep = (await coachWeeklyReportDecide(action, tz())).data
  cacheSet('mf_weekly_report', rep)
  if (rep.state) keep(rep.state)
  const parts = rep.suggestion?.changes?.length ? rep.suggestion.changes : [rep.suggestion?.change].filter(Boolean)
  if (action === 'accept' && parts.some((c) => c.field === 'kcal')) await loadTargets().catch(() => {})
  changed()
  return rep
}
/** Report history: every completed week since Week 1, in 4-week months. */
export async function weeklyReports() {
  return (await coachWeeklyReports(tz())).data
}
/** One past week's report (saved, else rebuilt read-only); the latest week = the live report. */
export async function weeklyReportWeek(start) {
  return (await coachWeeklyReportWeek(start, tz())).data
}
/** The monthly report (a summary, no change). */
export async function monthlyReport(n) {
  return (await coachMonthlyReport(n, tz())).data
}
export async function answerWhy(answer) {
  return (await coachWeeklyAnswer(answer, tz())).data
}
/** Habit XP: reconcile with the user's data, then this week's entries. One request at a time: two cards mounting
 *  together share it (E2E 2026-12-06: two parallel syncs raced on the server). */
let habitsInFlight = null
export function syncHabits() {
  habitsInFlight ??= habitsSync().then((r) => r.data).finally(() => { habitsInFlight = null })
  return habitsInFlight
}
export async function resetPlan() {
  return keep((await coachReset()).data)
}
