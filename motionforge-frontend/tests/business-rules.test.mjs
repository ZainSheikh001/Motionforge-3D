// SDS 5.3 Business Rules Testing — decision tables over the pure frontend rule functions
// (setTracker, sessionRecord, sessionScoring, workoutPlanGenerator, athleteMetrics). Every row is
// recorded (inputs, expected, actual) to docs/testing/results/business-rules/frontend.json, then asserted.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createSetTracker, validateCustom, customTarget, mergePendingProgress, setSummary, setupChoices,
} from '../src/utils/setTracker.js'
import { isCompleted, setReached } from '../src/utils/sessionRecord.js'
import { sessionOutcome } from '../src/utils/sessionScoring.js'
import {
  planVolume, REST_SECONDS, GYM_WEEK_VOLUMES, ATHLETE_WEEK_VOLUMES, checkAndAdvancePlanWeek, getPlanWeek, TOTAL_PLAN_WEEKS,
} from '../src/utils/workoutPlanGenerator.js'
import { consistencyPct, fatigueCheck, repsPerMinute } from '../src/utils/athleteMetrics.js'

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs/testing/results/business-rules/frontend.json')
const FILE = 'motionforge-frontend/tests/business-rules.test.mjs'
const ROWS = []
after(() => { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(ROWS, null, 1)) })

// rules that fail and are logged as defects (not fixed — testing only): recorded as Fail, not asserted
const KNOWN_DEFECTS = { 'BR-6.11': 'D-19' }
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v))
function check(name, rows) {
  const bad = []
  for (const [rule, conditions, expected, actual] of rows) {
    let ok = true
    try { assert.deepEqual(actual, expected) } catch { ok = false }
    ROWS.push({ rule, conditions, expected: show(expected), actual: show(actual), result: ok ? 'Pass' : 'Fail', test: `${FILE}::${name}` })
    if (!ok && !KNOWN_DEFECTS[rule]) bad.push([rule, expected, actual])
  }
  assert.deepEqual(bad, [])
}

// ── BR-3 (frontend mirror of the server status) ──────────────────────────────
test('BR-3 frontend isCompleted / setReached mirror the server rule', () => {
  const r = (o) => ({ outcome: 'completed', active_seconds: 20, reps_valid: 1, ...o })
  const set = (reps, valid, extra = {}) => r({ active_seconds: 10, reps_valid: valid, target: { sets: 3, reps }, set_number: 1, target_reached: true, ...extra })
  check('BR-3 frontend isCompleted / setReached mirror the server rule', [
    ['BR-3.13', 'isCompleted: completed, 20 s, 1 valid', true, isCompleted(r({}))],
    ['BR-3.14', 'isCompleted: 19 s, 1 valid, no set', false, isCompleted(r({ active_seconds: 19 }))],
    ['BR-3.15', 'isCompleted: 20 s, 0 valid', false, isCompleted(r({ reps_valid: 0 }))],
    ['BR-3.16', 'isCompleted: outcome needs_work, 60 s, 3 valid', false, isCompleted(r({ outcome: 'needs_work', active_seconds: 60, reps_valid: 3 }))],
    ['BR-3.17', 'isCompleted: 10 s, set reached 5 / 5', true, isCompleted(set(5, 5))],
    ['BR-3.18', 'isCompleted: 10 s, set flag, 4 valid, target 4 (needs 5)', false, isCompleted(set(4, 4))],
    ['BR-3.19', 'setReached: 9 valid, target 10', false, setReached(set(10, 9))],
    ['BR-3.20', 'setReached: 10 valid, target 10', true, setReached(set(10, 10))],
  ])
})

// ── BR-4 sets & targets ──────────────────────────────────────────────────────
test('BR-4 sets, targets, setup choices, tracker, next set, summary', () => {
  const v = (sets, reps) => validateCustom({ sets, reps }).length === 0
  const tr = createSetTracker({ reps: 10 })
  const t9 = tr.update(9, 0).events.map((e) => e.type)
  const t10 = tr.update(10, 1000).events.map((e) => e.type)
  const t11 = tr.update(11, 2000)
  const tFin = tr.update(11, 3000).events.map((e) => e.type)
  const tAgain = tr.update(12, 4000).events.map((e) => e.type)
  const target = { sets: 3, reps: 10 }
  const ctx = { exercise: 'squat', source: 'custom', target, today: '2026-10-17', localDate: (rec) => rec.day }
  const pend = (n, reached, day = '2026-10-17', extra = {}) => ({ exercise_type: 'squat', source: 'custom', target, set_number: n, target_reached: reached, day, group_id: 'g', ...extra })
  const sum = (n, reached) => setSummary({ source: 'custom', target: { sets: 3, reps: 10, rest_s: 90 }, set_number: n, target_reached: reached })
  check('BR-4 sets, targets, setup choices, tracker, next set, summary', [
    ['BR-4.1', 'custom 1 set × 5 reps', true, v(1, 5)],
    ['BR-4.2', 'custom 5 sets × 50 reps', true, v(5, 50)],
    ['BR-4.3', 'custom 0 sets', false, v(0, 10)],
    ['BR-4.4', 'custom 6 sets', false, v(6, 10)],
    ['BR-4.5', 'custom 4 reps', false, v(3, 4)],
    ['BR-4.6', 'custom 51 reps', false, v(3, 51)],
    ['BR-4.7', 'custom rest, Gym', 90, customTarget('gym', 3, 10).rest_s],
    ['BR-4.8', 'custom rest, Athlete', 60, customTarget('athlete', 3, 10).rest_s],
    ['BR-4.9', 'choices: Gym, exercise in today\'s plan', { options: ['plan', 'custom'], active: 'plan' }, setupChoices({ mode: 'gym', hasPlan: true })],
    ['BR-4.10', 'choices: Gym, not in plan', { options: ['custom'], active: 'custom' }, setupChoices({ mode: 'gym', hasPlan: false })],
    ['BR-4.11', 'choices: Gym with a stored "challenge" choice (never offered)', { options: ['custom'], active: 'custom' },
      setupChoices({ mode: 'gym', hasPlan: false, choice: 'challenge' })],
    ['BR-4.12', 'choices: Athlete, in plan', { options: ['plan', 'challenge', 'custom'], active: 'plan' }, setupChoices({ mode: 'athlete', hasPlan: true })],
    ['BR-4.13', 'choices: Athlete, not in plan', { options: ['challenge', 'custom'], active: 'custom' }, setupChoices({ mode: 'athlete', hasPlan: false })],
    ['BR-4.14', 'tracker 10 reps: 9th valid rep', [], t9],
    ['BR-4.15', 'tracker 10 reps: 10th valid rep', ['set_complete'], t10],
    ['BR-4.16', 'tracker: an 11th rep after the target — reps shown', 10, t11.state.repsInSet],
    ['BR-4.17', 'tracker: 2 s after set_complete', ['finish'], tFin],
    ['BR-4.18', 'tracker: later update (finish only once)', [], tAgain],
    ['BR-4.19', 'next set: server 1 done + outbox Set 2 reached', { next_set: 3, sets_done: 2, done: false }, (({ next_set, sets_done, done }) => ({ next_set, sets_done, done }))(mergePendingProgress({ next_set: 2, sets_done: 1, done: false, group_id: 'g' }, [pend(2, true)], ctx))],
    ['BR-4.20', 'next set: server 2 done + outbox Set 3 reached', { next_set: null, done: true }, (({ next_set, done }) => ({ next_set, done }))(mergePendingProgress({ next_set: 3, sets_done: 2, done: false, group_id: 'g' }, [pend(3, true)], ctx))],
    ['BR-4.21', 'next set: outbox Set 1 not reached', 1, mergePendingProgress(null, [pend(1, false)], ctx).next_set],
    ['BR-4.22', 'next set: outbox Set 1 reached on another day', 1, mergePendingProgress(null, [pend(1, true, '2026-10-16')], ctx).next_set],
    ['BR-4.23', 'next set: outbox Set 1 reached with other custom values (3 × 12)', 1, mergePendingProgress(null, [pend(1, true, '2026-10-17', { target: { sets: 3, reps: 12 } })], ctx).next_set],
    ['BR-4.24', 'summary: Set 2 of 3 not reached', { kind: 'repeat', nextSet: 2 }, (({ kind, nextSet }) => ({ kind, nextSet }))(sum(2, false))],
    ['BR-4.25', 'summary: Set 2 of 3 reached (rest 90 s)', { kind: 'next', nextSet: 3, detail: 'Next: Set 3 (rest 90 s recommended)' }, (({ kind, nextSet, detail }) => ({ kind, nextSet, detail }))(sum(2, true))],
    ['BR-4.26', 'summary: Set 3 of 3 reached', { kind: 'done', nextSet: null }, (({ kind, nextSet }) => ({ kind, nextSet }))(sum(3, true))],
  ])
})

// ── BR-5 outcomes (one row per rule in sessionOutcome, in its order) ─────────
test('BR-5 session outcomes', () => {
  const o = (x) => sessionOutcome({ attempts: 5, valid: 3, score: 80, activeSeconds: 60, durationSeconds: 60, mismatchShare: 0, movingShare: 0.8, outOfFrameShare: 0, ...x })
  check('BR-5 session outcomes', [
    ['BR-5.1', '0 attempts, body out of frame 51 % of a 30 s session', { outcome: 'no_movement', reason: 'out_of_frame' }, o({ attempts: 0, valid: 0, score: null, outOfFrameShare: 0.51, activeSeconds: 10, durationSeconds: 30 })],
    ['BR-5.2', '0 attempts, out of frame exactly 50 %, 30 s still', { outcome: 'no_movement', reason: 'still' }, o({ attempts: 0, valid: 0, score: null, outOfFrameShare: 0.5, movingShare: 0.1, activeSeconds: 30, durationSeconds: 30 })],
    ['BR-5.3', 'active 19 s, 3 valid', { outcome: 'too_short', reason: null }, o({ activeSeconds: 19 })],
    ['BR-5.4', 'active 20 s, 3 valid', 'completed', o({ activeSeconds: 20 }).outcome],
    ['BR-5.5', 'posture analysis, score 70', { outcome: 'completed', reason: null }, o({ isPosture: true, score: 70 })],
    ['BR-5.6', 'posture analysis, no score', { outcome: 'no_movement', reason: 'out_of_frame' }, o({ isPosture: true, score: null })],
    ['BR-5.7', '1 valid rep, score 80', { outcome: 'completed', reason: null }, o({ valid: 1 })],
    ['BR-5.8', '1 valid rep, score 59', { outcome: 'completed', reason: 'low_score' }, o({ valid: 1, score: 59 })],
    ['BR-5.9', '1 valid rep, score 60', { outcome: 'completed', reason: null }, o({ valid: 1, score: 60 })],
    ['BR-5.10', '0 valid, different movement 51 % of active time', { outcome: 'wrong_exercise', reason: null }, o({ valid: 0, mismatchShare: 0.51 })],
    ['BR-5.11', '0 valid, 5 attempts, different movement 50 %', { outcome: 'needs_work', reason: 'no_valid_reps' }, o({ valid: 0, mismatchShare: 0.5 })],
    ['BR-5.12', '0 attempts, moving 24 % of frames', { outcome: 'no_movement', reason: 'still' }, o({ attempts: 0, valid: 0, score: null, movingShare: 0.24 })],
    ['BR-5.13', '0 attempts, moving 25 % of frames', { outcome: 'wrong_exercise', reason: 'no_attempts' }, o({ attempts: 0, valid: 0, score: null, movingShare: 0.25 })],
    ['BR-5.14', '5 attempts, 0 valid, no mismatch', { outcome: 'needs_work', reason: 'no_valid_reps' }, o({ valid: 0 })],
  ])
})

// ── BR-6 modes & plan ────────────────────────────────────────────────────────
test('BR-6 modes, plan volumes, rest, week unlock', () => {
  const rows = []
  let n = 0
  const vol = (v) => `${v.sets} × ${v.reps}`
  for (const mode of ['gym', 'athlete']) {
    for (const level of ['beginner', 'intermediate', 'advanced']) {
      const table = (mode === 'gym' ? GYM_WEEK_VOLUMES : ATHLETE_WEEK_VOLUMES)[level]
      const w1 = planVolume(mode, level, 1), w4 = planVolume(mode, level, 4)
      const grows = table.every((v, i) => i === 0 || v.sets * v.reps >= table[i - 1].sets * table[i - 1].reps)
      rows.push([`BR-6.${++n}`, `${mode} ${level}: week 1 / week 4 volume, rest; weekly volume never drops`,
        { week1: vol(table[0]), week4: vol(table[3]), rest_s: REST_SECONDS[mode][level], grows: true },
        { week1: vol(w1), week4: vol(w4), rest_s: w1.rest_s, grows }])
    }
  }
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    rows.push([`BR-6.${++n}`, `${level}: Athlete week-1 reps > Gym week-1 reps, Athlete rest < Gym rest`, true,
      ATHLETE_WEEK_VOLUMES[level][0].reps > GYM_WEEK_VOLUMES[level][0].reps && REST_SECONDS.athlete[level] < REST_SECONDS.gym[level]])
  }
  rows.push([`BR-6.${++n}`, 'Gym plan rest within the documented 90–120 s (CLAUDE.md "Training Modes")', true,
    Object.values(REST_SECONDS.gym).every((s) => s >= 90 && s <= 120)])
  rows.push([`BR-6.${++n}`, 'Athlete plan rest within the documented 20–45 s (CLAUDE.md "Training Modes")', true,
    Object.values(REST_SECONDS.athlete).every((s) => s >= 20 && s <= 45)])
  rows.push([`BR-6.${++n}`, 'Gym never offers "Max reps in 60 s" (with or without a plan)', false,
    setupChoices({ mode: 'gym', hasPlan: true }).options.includes('challenge') || setupChoices({ mode: 'gym', hasPlan: false }).options.includes('challenge')])

  // week unlock: a real key/value storage
  const mem = new Map()
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) }
  const full = (d) => ({ [d]: { squat: { status: 'full' }, pushup: { status: 'full' } } })
  const twoFull = { ...full('2026-10-12'), ...full('2026-10-14') }
  const partial = { ...twoFull, '2026-10-16': { squat: { status: 'full' }, pushup: { status: 'partial' } } }
  const three = { ...twoFull, ...full('2026-10-16') }
  mem.set('mf_plan_week', '1')
  const r1 = checkAndAdvancePlanWeek(3, twoFull)
  const r2 = checkAndAdvancePlanWeek(3, partial)
  const wBefore = getPlanWeek()
  const r3 = checkAndAdvancePlanWeek(3, three)
  const wAfter = getPlanWeek()
  mem.set('mf_plan_week', String(TOTAL_PLAN_WEEKS))
  checkAndAdvancePlanWeek(3, three)
  const wCycle = getPlanWeek()
  rows.push([`BR-6.${++n}`, '3-day plan, 2 days fully done', false, r1])
  rows.push([`BR-6.${++n}`, '3-day plan, 2 full days + 1 day with one exercise partial', false, r2])
  rows.push([`BR-6.${++n}`, '3-day plan, 3 days fully done → week 1 unlocks week 2', { advanced: true, before: 1, after: 2 }, { advanced: r3, before: wBefore, after: wAfter }])
  rows.push([`BR-6.${++n}`, `week ${TOTAL_PLAN_WEEKS} completed → cycles to week 1`, 1, wCycle])
  delete globalThis.localStorage
  check('BR-6 modes, plan volumes, rest, week unlock', rows)
})

// ── BR-6 Athlete metrics (post-processing, Athlete sessions only) ────────────
test('BR-6 athlete metrics thresholds', () => {
  const km = (xs) => xs.map((x) => ({ key_metric: x }))
  const acc = (xs) => xs.map((x) => ({ accuracy_score: x }))
  check('BR-6 athlete metrics thresholds', [
    ['BR-6.A1', 'reps per minute: 30 valid in 60 s active', 30, repsPerMinute(30, 60)],
    ['BR-6.A2', 'reps per minute: 0 s active', null, repsPerMinute(5, 0)],
    ['BR-6.A3', 'consistency: 2 reps (needs ≥ 3)', null, consistencyPct(km([90, 92]))],
    ['BR-6.A4', 'consistency: 100, 100, 111 (111 outside ±10 % of the median)', 67, consistencyPct(km([100, 100, 111]))],
    ['BR-6.A5', 'fatigue: 5 reps (needs ≥ 6)', null, fatigueCheck(acc([90, 90, 90, 80, 80]))],
    ['BR-6.A6', 'fatigue: first third 90, last third 80.1 (drop 9.9)', null, fatigueCheck(acc([90, 90, 85, 85, 80.1, 80.1])).message],
    ['BR-6.A7', 'fatigue: first third 90, last third 80 (drop 10)', 'Your form dropped in the last reps; rest longer between sets.', fatigueCheck(acc([90, 90, 85, 85, 80, 80])).message],
  ])
})
