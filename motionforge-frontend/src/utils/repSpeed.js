/**
 * Rep speed — post-processing of the reps the engine already counted. No pose / engine logic here, nothing changes
 * what counts as a rep. Used by the live page's "Last rep" panel and the Session Summary (and History, which shows
 * the same summary), for EVERY selectable exercise with reps. Target and source: constants.js REP_SPEED (2–4 s).
 *
 * A rep's time = rep.extra.time_ms (utils/repTiming.js: turnaround to turnaround, real timestamps, pauses at the
 * start pose left out). Records saved before 2026-12-08 have only the engine's duration_ms (band leave → return).
 *
 *   repMs(rep)                   the rep's time (ms) | null
 *   repSpeedLabel(exercise, ms)  'fast' | 'controlled' | 'slow' | null (no speed feedback for it / no time)
 *   liveSpeed(exercise, reps)    the last timed rep: "Rep 3 · 1.4 s · Too fast - slow down"; 2 fast in a row → warning
 *   sessionSpeed(record)         every rep with its time, average, reps in the target, pace and the coach's advice
 */
import { REP_SPEED } from './constants'
import { EXERCISE_DISPLAY } from './exerciseCatalog'

export const SPEED_LABELS = { fast: 'Fast', controlled: 'Controlled', slow: 'Slow' }

// Per exercise: the plural for the texts and HOW to move at the target speed (DESIGN CHOICE wording; the 2 s + 2 s
// split is the guideline's 1–2 s lifting + 1–2 s lowering, taken at its upper end so the rep lands inside 2–4 s)
const EXERCISE_SPEED = {
  squat:                  { plural: 'squats',     tip: 'Lower for 2 s, stand up for 2 s.' },
  dumbbell_bicep_curl:    { plural: 'curls',      tip: "Curl up for 2 s, lower for 2 s. Don't let the weight drop." },
  pushup:                 { plural: 'push-ups',   tip: 'Lower your chest for 2 s, push up for 2 s.' },
  dumbbell_bent_over_row: { plural: 'rows',       tip: 'Pull for 2 s, lower for 2 s. Keep your back still.' },
  dumbbell_side_bend:     { plural: 'side bends', tip: 'Bend for 2 s, come back up for 2 s.' },
  dumbbell_shoulder_press: { plural: 'presses',   tip: 'Press up for 2 s, lower for 2 s. Keep your ribs down.' },
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0
const secs = (ms) => `${(Math.round(ms / 100) / 10).toFixed(1)} s`
const hasSpeed = (exercise) => REP_SPEED.EXERCISES.includes(exercise) && EXERCISE_SPEED[exercise] != null
const targetRange = () => `${REP_SPEED.TARGET_MIN_MS / 1000}–${REP_SPEED.TARGET_MAX_MS / 1000} s`

/** The target for an exercise: { min_ms, max_ms, range ("2–4 s"), tip } | null. */
export function speedTarget(exercise) {
  if (!hasSpeed(exercise)) return null
  return { min_ms: REP_SPEED.TARGET_MIN_MS, max_ms: REP_SPEED.TARGET_MAX_MS, range: targetRange(), tip: EXERCISE_SPEED[exercise].tip }
}

export function repSpeedLabel(exercise, ms) {
  if (!hasSpeed(exercise) || !isNum(ms)) return null
  if (ms < REP_SPEED.TARGET_MIN_MS) return 'fast'
  if (ms > REP_SPEED.TARGET_MAX_MS) return 'slow'
  return 'controlled'
}

/** The rep's time in ms: the real time (extra.time_ms), else (older records) the engine's band-to-band time. */
export const repMs = (r) => (isNum(r?.extra?.time_ms) ? r.extra.time_ms : isNum(r?.duration_ms) ? r.duration_ms : null)

const timedValid = (reps, time = repMs) => (reps ?? []).filter((r) => r && r.valid !== false && isNum(time(r)))

// the live cue after each counted rep (brief 2026-12-08 wording)
const LIVE_TEXT = { fast: 'Too fast - slow down', controlled: 'Good pace', slow: 'A bit slow' }

/** Live, after each counted rep: the last valid rep whose real time is known (it lands a moment after the rep, once
 *  the turnaround after it is seen). "Rep 3 · 1.4 s · Too fast - slow down"; the last LAST_FAST_RUN reps all fast →
 *  warning "Too fast - 2 s up, 2 s down". Only extra.time_ms: the engine's duration_ms isn't the rep's time. */
export function liveSpeed(exercise, reps) {
  if (!hasSpeed(exercise)) return null
  const live = (r) => (isNum(r?.extra?.time_ms) ? r.extra.time_ms : null)
  const timed = timedValid(reps, live)
  const last = timed.at(-1)
  if (!last) return null
  const ms = live(last)
  const label = repSpeedLabel(exercise, ms)
  const run = timed.slice(-REP_SPEED.LAST_FAST_RUN)
  const tooFast = run.length === REP_SPEED.LAST_FAST_RUN && run.every((r) => repSpeedLabel(exercise, live(r)) === 'fast')
  return {
    ms, text: secs(ms), label, labelText: SPEED_LABELS[label], rep_number: last.rep_number,
    cue: `Rep ${last.rep_number} · ${secs(ms)} · ${LIVE_TEXT[label]}`,
    target: `Target ${targetRange()}`,
    warning: tooFast ? 'Too fast - 2 s up, 2 s down' : null,
  }
}

/** How exact the times are: about one frame (± half a frame interval). extra.step_ms = the median frame interval. */
export function timingAccuracy(reps) {
  const steps = (reps ?? []).map((r) => r?.extra?.step_ms).filter(isNum)
  if (!steps.length) return null
  const step = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)]
  return `Times are measured from the camera frames: accurate to about ±${(step / 2000).toFixed(2)} s at ${Math.round(1000 / step)} fps.`
}

/** Reps per minute of active time (valid reps only); null without active time. */
export function pacePerMinute(validCount, activeSeconds) {
  if (!isNum(activeSeconds)) return null
  return Math.round(validCount / (activeSeconds / 60))
}

/** The Session Summary's speed card, with the coach's target and advice. null when there's nothing to describe. */
export function sessionSpeed(record) {
  const ex = record?.exercise_type
  if (!record || !hasSpeed(ex)) return null
  const valid = timedValid((record.reps ?? []).filter((r) => r.valid))
  if (valid.length === 0) return null
  const { plural, tip } = EXERCISE_SPEED[ex]
  const labels = valid.map((r) => repSpeedLabel(ex, repMs(r)))
  const counts = { fast: 0, controlled: 0, slow: 0 }
  for (const l of labels) counts[l]++
  const avg = valid.reduce((a, r) => a + repMs(r), 0) / valid.length
  const overall = repSpeedLabel(ex, avg)
  const rpm = pacePerMinute((record.reps ?? []).filter((r) => r.valid).length, record.active_seconds)
  const pace = rpm != null && rpm > 0 ? { per_min: rpm, text: `About ${rpm} ${plural} in 60 s` } : null

  const n = REP_SPEED.LAST_FAST_RUN
  const lastFast = valid.length > n && labels.slice(-n).every((l) => l === 'fast') && overall !== 'fast'
  let advice
  if (overall === 'fast') advice = `Too fast. Next set, slow down: ${tip}`
  else if (overall === 'slow') advice = `A bit slow: a little quicker is fine. ${tip}`
  else if (lastFast) advice = `Your last ${n} reps got too fast. Keep the same speed to the end: ${tip}`
  else advice = `Great, keep this speed. ${tip}`

  return {
    avg_ms: Math.round(avg), avg_text: `${secs(avg)} per rep`, overall, overall_text: SPEED_LABELS[overall],
    counts, in_target: counts.controlled,
    reps: valid.map((r, i) => ({
      n: i + 1, rep_number: r.rep_number, ms: repMs(r), text: secs(repMs(r)), label: labels[i], label_text: SPEED_LABELS[labels[i]],
      in_target: labels[i] === 'controlled',
      ...(isNum(r.extra?.up_ms) && isNum(r.extra?.down_ms) ? { up_text: secs(r.extra.up_ms), down_text: secs(r.extra.down_ms) } : {}),
    })),
    // one record = one exercise, one set: the list's heading ("Dumbbell Shoulder Press - Set 1")
    group: `${EXERCISE_DISPLAY[ex] ?? ex}${isNum(record.set_number) ? ` - Set ${record.set_number}` : ''}`,
    real_times: valid.every((r) => isNum(r.extra?.time_ms)),
    accuracy: timingAccuracy(valid),
    pace,
    coach: {
      target: `Target speed for ${plural}: ${targetRange()} per rep`,
      result: `Your average: ${secs(avg)} · ${counts.controlled} of ${valid.length} reps in the target`,
      advice,
    },
  }
}
