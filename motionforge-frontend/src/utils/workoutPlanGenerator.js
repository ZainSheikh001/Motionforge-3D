import { EXERCISE_DISPLAY, isVisibleExercise } from './exerciseCatalog'
import { applyDeltas, heldLevel, readHolds, readPlanDeltas, readLevel, readRegionLevels, repsBand } from './coach/planOverlay'
import { applyLevel } from './coach/levels'
import { isEnabled } from './features'
import { TRAINING_DAYS } from './constants'

// ─────────────────────────────────────────────────────────────────────────────
// Local-plan helpers (read from motionforge_workout_prefs localStorage)
// Mirrors the rotation logic in WorkoutPlanPage so the plan is consistent.
// ─────────────────────────────────────────────────────────────────────────────

// ── Training days ────────────────────────────────────────────────────────────
// The user picks their workout days (0 = Sun … 6 = Sat), 1–6 of them (TRAINING_DAYS); the rotation runs over them in
// weekday order. Older profiles without a choice keep the fixed days for their count (3 → Mon · Wed · Fri, …).
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]          // Mon first, for pickers and text

/** Sorted unique weekday indices, or null unless it is a valid choice (1–6 days, each 0–6). */
export function validTrainingDays(days) {
  if (!Array.isArray(days)) return null
  const out = [...new Set(days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b)
  return out.length === days.length && out.length >= TRAINING_DAYS.MIN && out.length <= TRAINING_DAYS.MAX ? out : null
}
/** The plan's workout days: the user's choice, else the default days for days_per_week (else 4). */
export function trainingDaysOf(prefs) {
  return validTrainingDays(prefs?.training_days)
    ?? TRAINING_DAYS.DEFAULT_DAYS[Number(prefs?.days_per_week)] ?? TRAINING_DAYS.DEFAULT_DAYS[4]
}
/** Which rotation day a workout day is: the number of training days before it in the week (Monday first, so a
 *  Sunday workout is the week's last). Same result as before for the old fixed days (none of them had Sunday). */
export const rotationIndex = (days, dayIdx) => WEEK_ORDER.slice(0, WEEK_ORDER.indexOf(dayIdx)).filter((d) => days.includes(d)).length
/** "Mon · Wed · Fri" (Monday first). */
export const trainingDaysText = (days) => WEEK_ORDER.filter((d) => days.includes(d)).map((d) => WEEKDAY_SHORT[d]).join(' · ')

// Modes share the validated exercises and differ by training style:
//   Gym     = strength days: Upper (curl + shoulder press + push-up) / Lower & Core (squat + side bend) —
//             GYM_WEEK_VOLUMES (fewer reps, more sets) and longer rest
//   Athlete = conditioning days A / B / C — ATHLETE_WEEK_VOLUMES (more reps), short rest
// The shoulder press took the hidden bent-over row's slot on 2026-12-05 (same day, position and volumes).
// Every goal of a mode uses the same split (goals only reorder the days).
const GYM_DAYS = {
  upper: { name: 'Upper body', exercises: ['dumbbell_bicep_curl', 'dumbbell_shoulder_press', 'pushup'] },
  lower: { name: 'Lower body & core', exercises: ['squat', 'dumbbell_side_bend'] },
}
const ATHLETE_DAYS = {
  a: { name: 'Conditioning A', exercises: ['pushup', 'squat'] },
  b: { name: 'Conditioning B', exercises: ['dumbbell_shoulder_press', 'dumbbell_side_bend', 'pushup'] },
  c: { name: 'Conditioning C', exercises: ['squat', 'pushup'] },
}
const LP_GYM_ROTATIONS = {
  strength: ['upper', 'lower'], muscle: ['upper', 'lower'],
  weight: ['lower', 'upper'], active: ['lower', 'upper'],
}
const LP_ATHLETE_ROTATIONS = {
  stamina: ['a', 'b', 'c'], calories: ['a', 'b', 'c'], agility: ['b', 'a', 'c'],
}
/** Rest between sets (s): strength = longer rest, conditioning = short rest. */
export const REST_SECONDS = {
  gym:     { beginner: 90, intermediate: 90, advanced: 120 },
  athlete: { beginner: 60, intermediate: 45, advanced: 30 },
}

const LP_EXERCISE_NAMES = {
  squat: 'Squat', deadlift: 'Deadlift',
  dumbbell_bicep_curl: 'Bicep Curl', hip_thrust: 'Hip Thrust',
  pushup: 'Push-up', dumbbell_side_bend: 'Side Bend', dumbbell_bent_over_row: 'Bent-over Row',
  dumbbell_shoulder_press: 'Shoulder Press',
}

const LP_VOLUME = {
  gym: {
    beginner:     { label: '3 × 8',  duration: '20 min' },
    intermediate: { label: '3 × 12', duration: '30 min' },
    advanced:     { label: '4 × 15', duration: '45 min' },
  },
  athlete: {
    beginner:     { label: '3 × 30', duration: '15 min' },
    intermediate: { label: '3 × 50', duration: '25 min' },
    advanced:     { label: '4 × 60', duration: '35 min' },
  },
}

// ── Today ────────────────────────────────────────────────────────────────────
// The real LOCAL date. For testing only: ?debug=1&day=N (0 Sun … 6 Sat) pretends today is
// that weekday of the current week — never active without ?debug=1.
export function debugDayOverride(search = typeof window !== 'undefined' ? window.location.search : '') {
  const q = new URLSearchParams(search)
  if (q.get('debug') !== '1' || q.get('day') == null) return null
  const d = Number(q.get('day'))
  return Number.isInteger(d) && d >= 0 && d <= 6 ? d : null
}
const getToday = () => debugDayOverride() ?? new Date().getDay()
export const getSimulatedDay = getToday          // (kept name) today's weekday, 0 = Sun

/** "YYYY-MM-DD" of a Date in LOCAL time (toISOString() is UTC: before 05:00 in Pakistan it
 *  would still say yesterday). */
export function localDateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** A goal's rotation (one entry per workout day), with hidden exercises removed; days left
 *  empty are skipped. The ONE source for Today's Workout, the plan page and plan adherence. */
export function planRotation(mode, goal) {
  return planDays(mode, goal).map((d) => d.exercises)
}
/** The rotation's days with their names: [{ name, exercises: [keys] }] (hidden exercises removed). */
export function planDays(mode, goal) {
  const isGym = mode !== 'athlete'
  const days = isGym ? GYM_DAYS : ATHLETE_DAYS
  const order = isGym
    ? (LP_GYM_ROTATIONS[goal] || LP_GYM_ROTATIONS.strength)
    : (LP_ATHLETE_ROTATIONS[goal] || LP_ATHLETE_ROTATIONS.stamina)
  return order.map((k) => ({ name: days[k].name, exercises: days[k].exercises.filter(isVisibleExercise) }))
    .filter((d) => d.exercises.length > 0)
}
/** One week's volume for a mode / level: { label, duration, sets, reps, rest_s }. */
export function planVolume(mode, level, weekNum = getPlanWeek()) {
  const isGym = mode !== 'athlete'
  const volArr = (isGym ? GYM_WEEK_VOLUMES : ATHLETE_WEEK_VOLUMES)[level] || (isGym ? GYM_WEEK_VOLUMES : ATHLETE_WEEK_VOLUMES).intermediate
  const vol = volArr[weekNum - 1] || volArr[0]
  const rest = REST_SECONDS[isGym ? 'gym' : 'athlete']
  return { ...vol, rest_s: rest[level] ?? rest.intermediate }
}
/** The level's reps band for the Coach's bounds: [min, max] over the programme's weeks. */
export function planRepsBand(mode, level) {
  return repsBand(mode !== 'athlete' ? GYM_WEEK_VOLUMES : ATHLETE_WEEK_VOLUMES, level)
}
/** One exercise's volume: the week's generated volume plus the Coach changes the user approved
 *  (feature flag `journey`; bounded — utils/coach/planOverlay). Only target numbers, never the engine. */
export function exerciseVolume(mode, level, exerciseKey, weekNum = getPlanWeek(), deltas = null, weeklyLevel = undefined) {
  let vol = planVolume(mode, level, weekNum)
  // Checkpoint 6b: the weekly level's sets (only layer ON + Guided users have one)
  const wl = weeklyLevel === undefined ? (isEnabled('nutritionLayer') ? readLevel() : null) : weeklyLevel
  // injury module R1: an exercise loading a Medium region keeps the level it had before an approved level up
  if (wl) vol = applyLevel(vol, isEnabled('injury') ? heldLevel(exerciseKey, wl, readHolds(), readRegionLevels()) : wl)
  if (!isEnabled('journey')) return vol
  const all = deltas ?? readPlanDeltas()
  // the weekly report's "+1 set" applies to every exercise (exercise '_all', 2026-12-09)
  const one = all[exerciseKey], every = all._all
  const d = one || every ? { sets: (one?.sets ?? 0) + (every?.sets ?? 0), reps: (one?.reps ?? 0) + (every?.reps ?? 0) } : null
  return d ? applyDeltas(vol, d, planRepsBand(mode, level)) : vol
}
/** "3 sets × 8 reps · rest 90 s" */
export const volumeText = (v) => (v ? `${v.sets} sets × ${v.reps} reps · rest ${v.rest_s} s` : '')
/** A day's (or the plan's) volume line from its exercises' volumes WITH the Coach changes (exerciseVolume):
 *  "4 sets × 12 reps · rest 90 s" when they all match, else "3–4 sets × 12 reps · rest 90 s". `coach` = any change in it.
 *  (Weekly report 2026-12-09: an accepted "+1 set" applies to every exercise, so the day line must show it too.) */
export function dayVolumeText(volumes, fallback = null) {
  const vs = (volumes ?? []).filter(Boolean)
  if (!vs.length) return { text: volumeText(fallback), label: fallback?.label ?? '', coach: false }
  const range = (k) => { const lo = Math.min(...vs.map((v) => v[k])), hi = Math.max(...vs.map((v) => v[k])); return lo === hi ? `${lo}` : `${lo}–${hi}` }
  return { text: `${range('sets')} sets × ${range('reps')} reps · rest ${vs[0].rest_s} s`, label: `${range('sets')} × ${range('reps')}`,
    coach: vs.some((v) => v.adjusted) }
}
/** Joint Health (#9 2026-12-07, round 2 #3): today's volume line for a planned exercise, from injuryLoadRules.todayRow —
 *  "Paused today" / "3 sets × 10 reps · rest 90 s today (plan 3 × 12)" / the plan's volume. Dashboard + My Plan. */
export function todayVolumeText(load, volume) {
  if (load?.action === 'paused') return 'Paused today'
  const changed = load?.target && volume && (load.target.sets !== volume.sets || load.target.reps !== volume.reps)
  return changed ? `${volumeText({ ...volume, sets: load.target.sets, reps: load.target.reps })} today (plan ${volume.sets} × ${volume.reps})` : volumeText(volume)
}
export const planExerciseName = (key) => LP_EXERCISE_NAMES[key] || EXERCISE_DISPLAY[key] || key
// ─────────────────────────────────────────────────────────────────────────────

/** The plan inputs from a profile (server data): { fitness_level, workout_goal, days_per_week, training_days? } | null. */
export function prefsFromProfile(profile) {
  if (!profile?.workout_goal || !profile?.days_per_week) return null
  const days = validTrainingDays(profile.workout_plan?.training_days)
  return {
    fitness_level: profile.fitness_level || 'intermediate',
    workout_goal:  profile.workout_goal,
    days_per_week: Number(profile.days_per_week),
    ...(days ? { training_days: days } : {}),       // only when the user picked their days
  }
}

/** Plan inputs. The saved profile is the source of truth (motionforge_profile = the last
 *  GET/PUT /profile/me response); motionforge_workout_prefs is only an offline fallback (e.g.
 *  preferences saved while the API was unreachable). Before 17 Oct the local copy won, so a
 *  second browser showed the default plan (QA defect D-9). */
export function getLocalWorkoutPrefs() {
  try {
    const fromProfile = prefsFromProfile(JSON.parse(localStorage.getItem('motionforge_profile') || 'null'))
    if (fromProfile) return fromProfile
    const prefs = JSON.parse(localStorage.getItem('motionforge_workout_prefs') || 'null')
    return prefs?.workout_goal && prefs?.days_per_week ? prefs : null
  } catch { return null }
}

/** A weekday's schedule entry from the locally-stored plan (today unless `dayIdx`, 0 = Sun).
 *  Shape: { isRest, dayName, exercises: [{ key, name, volume }], volume: { label, duration, sets, reps, rest_s } } | null */
export function getTodayScheduleFromLocalPlan(mode, prefs, dayIdx = getToday()) {
  if (!prefs) return null
  const { fitness_level, workout_goal } = prefs
  const days      = planDays(mode, workout_goal)
  const vol       = planVolume(mode, fitness_level)
  const trainingDays = trainingDaysOf(prefs)
  if (!trainingDays.includes(dayIdx)) return { isRest: true, exercises: [], volume: vol }

  const day = days[rotationIndex(trainingDays, dayIdx) % days.length]
  return {
    isRest: false,
    dayName: day.name,
    exercises: day.exercises.map(k => ({ key: k, name: LP_EXERCISE_NAMES[k] || k, volume: exerciseVolume(mode, fitness_level, k) })),
    volume: vol,
  }
}

// ── Completed-days persistence ────────────────────────────────────────────────
// Storage shape: { "YYYY-MM-DD": { status:'full'|'partial', exercise, reps_done,
//                                   reps_target, accuracy, duration_min } }
const COMPLETED_KEY = 'mf_completed_days'

export function getCompletionMap() {
  try {
    const raw    = localStorage.getItem(COMPLETED_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    // Old format was a plain array — wipe it and start with the new object format
    if (Array.isArray(parsed)) {
      localStorage.removeItem(COMPLETED_KEY)
      return {}
    }
    return parsed
  } catch { return {} }
}

// Storage shape (nested per exercise):
// { "YYYY-MM-DD": { "squat": { status, reps_done, reps_target, accuracy, duration_min },
//                   "deadlift": { ... } } }

/** Returns all exercise entries for a date, or {}. */
export function getDayEntry(dateStr) {
  return getCompletionMap()[dateStr] ?? {}
}

/** Returns the entry for a specific exercise on a date, or null. */
export function getExerciseEntry(dateStr, exerciseKey) {
  return getCompletionMap()[dateStr]?.[exerciseKey] ?? null
}

/** Saves/updates one exercise entry within a day. */
export function saveExerciseEntry(dateStr, exerciseKey, entry) {
  const map = getCompletionMap()
  if (!map[dateStr]) map[dateStr] = {}
  map[dateStr][exerciseKey] = entry
  localStorage.setItem(COMPLETED_KEY, JSON.stringify(map))
}

/** Replace the whole cached completion map — it is REBUILT from real saved sessions
 *  (utils/planCompletion.buildCompletionMap, hooks/usePlanCompletion); entries that don't come
 *  from a saved session (old simulated-day tests, the removed "Mark done" button) disappear. */
export function replaceCompletionMap(map) {
  try {
    if (map && Object.keys(map).length) localStorage.setItem(COMPLETED_KEY, JSON.stringify(map))
    else localStorage.removeItem(COMPLETED_KEY)
  } catch { /* storage unavailable */ }
}

/** Removes all exercise entries for a date. */
export function removeDayEntry(dateStr) {
  const map = getCompletionMap()
  delete map[dateStr]
  localStorage.setItem(COMPLETED_KEY, JSON.stringify(map))
}

/**
 * Derives a day-level status from individual exercise entries.
 * 'full'    → every planned exercise is 'full'
 * 'partial' → at least one exercise has any entry (done but not all full)
 * null      → nothing done
 */
export function getDayStatus(dateStr, plannedExerciseKeys, map = null) {
  const dayMap = map ? (map[dateStr] ?? {}) : getDayEntry(dateStr)
  const keys   = plannedExerciseKeys ?? []
  if (keys.length === 0) return null
  const entries = keys.map((k) => dayMap[k]?.status)
  if (entries.every((s) => s === 'full'))               return 'full'
  if (entries.some((s) => s === 'full' || s === 'partial')) return 'partial'
  return null
}

/** Returns "YYYY-MM-DD" (local) for the weekday index (0=Sun) in the current week. */
export function getDateForWeekdayIdx(dayIdx) {
  const today  = new Date()
  const diff   = dayIdx - getToday()
  const target = new Date(today)
  target.setDate(today.getDate() + diff)
  return localDateStr(target)
}

/** Returns { full, partial, target } for the current week. */
export function getWeekCompletionStats(daysPerWeek, completion = null) {
  const map       = completion ?? getCompletionMap()
  const today     = new Date()
  const dayOfWeek = getToday()
  const monday    = new Date(today)
  monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
  monday.setHours(0, 0, 0, 0)

  let full = 0, partial = 0
  for (let i = 0; i < 7; i++) {
    const d       = new Date(monday)
    d.setDate(monday.getDate() + i)
    const dayMap  = map[localDateStr(d)]
    if (!dayMap || Object.keys(dayMap).length === 0) continue
    const statuses = Object.values(dayMap).map((e) => e.status)
    if (statuses.every((s) => s === 'full'))                    full++
    else if (statuses.some((s) => s === 'full' || s === 'partial')) partial++
  }
  return { full, partial, target: Number(daysPerWeek) || 4 }
}

// ── Week progression (unlock model) ──────────────────────────────────────────
const PLAN_WEEK_KEY     = 'mf_plan_week'
const WEEK_ADVANCED_KEY = 'mf_week_just_advanced'
const PLAN_WEEK_STARTED_KEY = 'mf_plan_week_started'
/** When the current plan week was unlocked (ISO) — earlier sessions don't count toward it. */
export function getPlanWeekStartedAt() {
  try { return localStorage.getItem(PLAN_WEEK_STARTED_KEY) } catch { return null }
}

/** The current week's dates, Sun … Sat, "YYYY-MM-DD" in local time. */
export const currentWeekDates = () => Array.from({ length: 7 }, (_, i) => getDateForWeekdayIdx(i))
export const TOTAL_PLAN_WEEKS = 4

/**
 * Volume table for each week of the programme.
 * Each entry corresponds to weekNumber 1–4.
 */
export const GYM_WEEK_VOLUMES = {
  beginner: [
    { label: '3 × 8',  duration: '20 min', sets: 3, reps: 8  },
    { label: '3 × 10', duration: '25 min', sets: 3, reps: 10 },
    { label: '4 × 10', duration: '30 min', sets: 4, reps: 10 },
    { label: '4 × 12', duration: '35 min', sets: 4, reps: 12 },
  ],
  intermediate: [
    { label: '3 × 12', duration: '30 min', sets: 3, reps: 12 },
    { label: '4 × 12', duration: '35 min', sets: 4, reps: 12 },
    { label: '4 × 15', duration: '40 min', sets: 4, reps: 15 },
    { label: '5 × 12', duration: '45 min', sets: 5, reps: 12 },
  ],
  advanced: [
    { label: '4 × 15', duration: '45 min', sets: 4, reps: 15 },
    { label: '4 × 15', duration: '45 min', sets: 4, reps: 15 },
    { label: '5 × 12', duration: '50 min', sets: 5, reps: 12 },
    { label: '5 × 15', duration: '55 min', sets: 5, reps: 15 },
  ],
}

export const ATHLETE_WEEK_VOLUMES = {
  // conditioning: more reps than Gym, short rest — one set per session (16 Oct: the old
  // 3 × 30 … 5 × 70 table was far too high for one set at a time)
  beginner: [
    { label: '3 × 10', duration: '12 min', sets: 3, reps: 10 },
    { label: '3 × 12', duration: '14 min', sets: 3, reps: 12 },
    { label: '4 × 12', duration: '16 min', sets: 4, reps: 12 },
    { label: '4 × 15', duration: '18 min', sets: 4, reps: 15 },
  ],
  intermediate: [
    { label: '3 × 15', duration: '15 min', sets: 3, reps: 15 },
    { label: '4 × 15', duration: '18 min', sets: 4, reps: 15 },
    { label: '4 × 20', duration: '20 min', sets: 4, reps: 20 },
    { label: '5 × 20', duration: '24 min', sets: 5, reps: 20 },
  ],
  advanced: [
    { label: '4 × 20', duration: '18 min', sets: 4, reps: 20 },
    { label: '4 × 25', duration: '20 min', sets: 4, reps: 25 },
    { label: '5 × 25', duration: '24 min', sets: 5, reps: 25 },
    { label: '5 × 30', duration: '27 min', sets: 5, reps: 30 },
  ],
}

/** Returns the current week number (1–4). */
export function getPlanWeek() {
  try {
    const raw = localStorage.getItem(PLAN_WEEK_KEY)
    const n   = raw ? parseInt(raw, 10) : 1
    return (isNaN(n) || n < 1 || n > TOTAL_PLAN_WEEKS) ? 1 : n
  } catch { return 1 }
}

/** Counts workout days in `mf_completed_days` where ALL exercises are 'full'. */
export function countFullCompletedDays(completion = null) {
  const map = completion ?? getCompletionMap()
  let count = 0
  for (const dayMap of Object.values(map)) {
    if (!dayMap || typeof dayMap !== 'object') continue
    const statuses = Object.values(dayMap).map((e) => e?.status)
    if (statuses.length > 0 && statuses.every((s) => s === 'full')) count++
  }
  return count
}

/**
 * Call this on page load.
 * If all `target` days are fully done → advance to next week, clear completions.
 * Returns true if the week was advanced this call.
 */
export function checkAndAdvancePlanWeek(target, completion = null) {
  const full = countFullCompletedDays(completion)
  if (full < target) return false

  const current = getPlanWeek()
  const next    = current >= TOTAL_PLAN_WEEKS ? 1 : current + 1  // cycle after week 4
  localStorage.setItem(PLAN_WEEK_KEY, String(next))
  localStorage.removeItem(COMPLETED_KEY)     // fresh slate for the new week
  // sessions before this instant no longer count (the map is rebuilt from sessions)
  localStorage.setItem(PLAN_WEEK_STARTED_KEY, new Date().toISOString())
  localStorage.setItem(WEEK_ADVANCED_KEY, JSON.stringify({ from: current, to: next }))
  return true
}

/**
 * Returns advance info `{ from, to }` if week just advanced, otherwise null.
 * Clears the flag so the banner only shows once.
 */
export function consumeWeekAdvancedFlag() {
  try {
    const raw = localStorage.getItem(WEEK_ADVANCED_KEY)
    if (!raw) return null
    localStorage.removeItem(WEEK_ADVANCED_KEY)
    return JSON.parse(raw)
  } catch { return null }
}

// ── Session result matching ───────────────────────────────────────────────────
const REP_COMPLETION_THRESHOLD = 0.9   // 90% of target reps = "full"
const ACCURACY_THRESHOLD       = 70    // minimum acceptable accuracy %

/**
 * Given live session data and today's plan, derives a completion entry.
 * Returns { status, exercise, reps_done, reps_target, accuracy, duration_min }
 */
export function deriveCompletionEntry(sessionData, todaySchedule) {
  const { exerciseType, repCount, accuracy, durationMs } = sessionData
  if (!todaySchedule || todaySchedule.isRest) return null

  const planEx = todaySchedule.exercises.find((e) => e.key === exerciseType)
  if (!planEx) return null   // exercise not in today's plan

  // Parse target reps from volume label "3 × 50" → 150
  const [sets, repsPerSet] = (todaySchedule.volume?.label || '3 × 12')
    .split('×').map((s) => parseInt(s.trim(), 10))
  const repsTarget = (sets || 3) * (repsPerSet || 12)

  // valid reps only; a session without a score (null) is never "full"
  const isFull =
    repCount >= repsTarget * REP_COMPLETION_THRESHOLD &&
    accuracy != null && accuracy >= ACCURACY_THRESHOLD

  return {
    status:      isFull ? 'full' : 'partial',
    exercise:    exerciseType,
    reps_done:   repCount,
    reps_target: repsTarget,
    accuracy:    accuracy == null ? null : Math.round(accuracy),
    duration_min: Math.round((durationMs || 0) / 60000),
  }
}

/**
 * Today's plan progress for one exercise: the SUM of valid reps over today's COMPLETED
 * sessions of it (too_short / no_movement / wrong_exercise / needs_work sessions add nothing),
 * keyed by client_session_id so a re-render or a re-opened summary never counts twice.
 * `session` = { client_session_id, exerciseType, repCount, accuracy, durationMs, completed }.
 * Returns the updated entry, or the existing one unchanged when the session doesn't count.
 */
export function mergeCompletionEntry(existing, session, todaySchedule) {
  const single = deriveCompletionEntry(session, todaySchedule)
  if (!single) return existing ?? null
  const sessions = { ...(existing?.sessions ?? {}) }
  if (session.completed && session.client_session_id) {
    sessions[session.client_session_id] = { reps: session.repCount, accuracy: session.accuracy, duration_min: single.duration_min,
      set_number: session.setNumber ?? null, sets_total: session.setsTotal ?? null, reached: !!session.targetReached }
  }
  const list = Object.values(sessions)
  if (!list.length) return existing ?? null
  const reps = list.reduce((a, x) => a + (x.reps || 0), 0)
  const scored = list.filter((x) => x.accuracy != null && x.reps > 0)
  const accuracy = scored.length
    ? Math.round(scored.reduce((a, x) => a + x.accuracy * x.reps, 0) / scored.reduce((a, x) => a + x.reps, 0))
    : null
  // one set = one session: a planned exercise is DONE for its day when its LAST plan set reached
  // its reps (every set 1…N reached); before that it's partial with "2 / 3 sets". An older
  // session without sets (before 16 Oct) still marks the exercise done.
  const setSessions = list.filter((x) => x.set_number)
  const setsTotal = setSessions.reduce((m, x) => Math.max(m, x.sets_total || 0), 0) || null
  const reachedSets = new Set(setSessions.filter((x) => x.reached).map((x) => x.set_number))
  let setsDone = 0
  while (reachedSets.has(setsDone + 1)) setsDone++
  const legacy = list.some((x) => !x.set_number)
  const done = legacy || (setsTotal != null && setsDone >= setsTotal)
  return {
    status: done ? 'full' : 'partial', exercise: single.exercise, reps_done: reps, reps_target: single.reps_target,
    accuracy, duration_min: list.reduce((a, x) => a + (x.duration_min || 0), 0), sessions,
    sets_done: setsTotal != null ? Math.min(setsDone, setsTotal) : null, sets_total: setsTotal,
  }
}

/**
 * Round 2 #2 (2026-12-08): the Summary's plan bar uses the target the session REALLY ran — today's plan target after the
 * Joint Health load rules (e.g. 3 × 10 = 30 at Medium, not the plan's 3 × 12 = 36), saved on the record as `target`.
 * Only a plan session with a saved target changes the entry; status / sets are untouched. (Live Workout stays frozen.)
 */
export function withSessionTarget(entry, record) {
  const t = record?.target
  if (!entry || record?.source !== 'plan' || !(t?.sets > 0) || !(t?.reps > 0)) return entry
  return { ...entry, reps_target: t.sets * t.reps }
}

const DAYS_BY_LEVEL = { beginner: 3, intermediate: 4, advanced: 5 }

const WORKOUT_DAY_TEMPLATES = {
  3: ['Monday', 'Wednesday', 'Friday'],
  4: ['Monday', 'Tuesday', 'Thursday', 'Saturday'],
  5: ['Monday', 'Tuesday', 'Wednesday', 'Friday', 'Saturday'],
}

const INJURY_EXCLUSIONS = [
  { keywords: ['knee', 'knees', 'patella'], exercises: ['squat', 'hip_thrust'] },
  { keywords: ['back', 'spine', 'lumbar', 'lower back'], exercises: ['deadlift', 'dumbbell_bent_over_row', 'dumbbell_side_bend', 'dumbbell_shoulder_press'] },
  { keywords: ['shoulder', 'rotator', 'wrist', 'elbow'], exercises: ['dumbbell_bicep_curl', 'pushup', 'dumbbell_bent_over_row', 'dumbbell_shoulder_press'] },
  { keywords: ['hip', 'hips', 'groin'], exercises: ['squat', 'hip_thrust', 'deadlift'] },
]

const ALL_EXERCISES = [
  'squat',
  'deadlift',
  'dumbbell_bicep_curl',
  'hip_thrust',
  'pushup',
  'dumbbell_side_bend',
  'dumbbell_bent_over_row',
  'dumbbell_shoulder_press',
].filter(isVisibleExercise)

export { EXERCISE_DISPLAY }

const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function detectExcludedExercises(injuryHistory) {
  if (!injuryHistory) return []
  const text = injuryHistory.toLowerCase()
  const excluded = new Set()
  for (const { keywords, exercises } of INJURY_EXCLUSIONS) {
    if (keywords.some((k) => text.includes(k))) {
      exercises.forEach((e) => excluded.add(e))
    }
  }
  return [...excluded]
}

export function generateWorkoutPlan(profile) {
  const level = profile?.fitness_level || 'intermediate'
  const excluded = detectExcludedExercises(profile?.injury_history)
  const available = ALL_EXERCISES.filter((e) => !excluded.includes(e))
  const daysPerWeek = DAYS_BY_LEVEL[level] || 4
  const workoutDays = WORKOUT_DAY_TEMPLATES[daysPerWeek] || WORKOUT_DAY_TEMPLATES[4]

  const schedule = workoutDays.map((day, dayIdx) => {
    const exercises = available.filter((_, exIdx) => exIdx % daysPerWeek === dayIdx)
    return {
      day,
      exercises: exercises.length > 0 ? exercises : [available[dayIdx % available.length]],
    }
  })

  return {
    days_per_week: daysPerWeek,
    fitness_level: level,
    available_exercises: available,
    excluded_exercises: excluded,
    schedule,
    generated_at: new Date().toISOString(),
  }
}

export function getTodaysExercises(workoutPlan) {
  if (!workoutPlan?.schedule) return []
  const jsDay = getToday()
  const today = WEEK_DAYS[jsDay === 0 ? 6 : jsDay - 1]
  return workoutPlan.schedule.find((s) => s.day === today)?.exercises || []
}

export function getNextWorkoutDay(workoutPlan) {
  if (!workoutPlan?.schedule) return null
  const jsDay   = getToday()
  const todayIdx = jsDay === 0 ? 6 : jsDay - 1
  const scheduledIdxs = workoutPlan.schedule.map((s) => WEEK_DAYS.indexOf(s.day))
  const next = scheduledIdxs.find((d) => d > todayIdx)
  return next !== undefined ? WEEK_DAYS[next] : WEEK_DAYS[scheduledIdxs[0]]
}
