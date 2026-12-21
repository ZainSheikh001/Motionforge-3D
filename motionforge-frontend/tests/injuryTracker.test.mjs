/** Injury module Part A — region map coverage, tracker rules, backend parity (tests/fixtures shared). */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { INJURY, INJURY_REGION_OF_KEY, INJURY_RISK_REPORT } from '../src/utils/constants.js'
import { MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'
import { SAFETY_KEYS, SAFETY_REASONS, CHECK_VIEWS, REJECTED_FAULT_SHARE, buildInjurySummary, historyRegions, regionOfKey, sessionScores } from '../src/utils/injuryTracker.js'
import { CASES, FIXTURE_META } from './injuryTrackerCases.mjs'

const root = new URL('../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')

/** Every key the engine can save or reject with, read from the specs and the validator / session source. */
function engineKeys() {
  const keys = new Set(['range', 'partial_range', 'different_movement', 'too_fast', 'too_slow', 'exercise_mismatch'])
  for (const s of Object.values(MOVEMENT_SPECS)) {
    for (const c of s.stabilizers ?? []) { keys.add(c.id); if (c.reason) keys.add(c.reason) }
    for (const f of s.forbidden ?? []) keys.add(f.id)
    for (const t of s.travel ?? []) { keys.add(t.reason); keys.add(`travel_${t.field.replace('{s}', '')}`); keys.add(`travel_${t.field}`) }
  }
  const src = read('motionforge-frontend/src/utils/movementValidator.js') + read('motionforge-frontend/src/utils/movementSession.js')
  for (const m of src.matchAll(/reasons\.(?:push|unshift)\('([a-z_]+)'\)/g)) keys.add(m[1])
  for (const m of src.matchAll(/\? '(too_fast|too_slow)' : '(too_fast|too_slow)'/g)) { keys.add(m[1]); keys.add(m[2]) }
  for (const m of src.matchAll(/key: '([a-z_]+)'/g)) keys.add(m[1])
  return [...keys].filter(Boolean)
}

test('every engine error key is mapped to a region or listed as form-only', () => {
  const missing = engineKeys().filter((k) => regionOfKey(k) === undefined)
  assert.deepEqual(missing, [], `add these keys to INJURY_REGION_OF_KEY: ${missing.join(', ')}`)
  for (const v of Object.values(INJURY_REGION_OF_KEY)) assert.ok([null, 'knee', 'spine', 'shoulder'].includes(v))
})

test('the region map agrees with the Injury Risk page map on every shared key', () => {
  for (const [k, r] of Object.entries(INJURY_RISK_REPORT.REGION_OF_KEY)) assert.equal(INJURY_REGION_OF_KEY[k], r, k)
})

test('form-only keys never add risk; side suffixes resolve', () => {
  assert.equal(regionOfKey('partial_range'), null)
  assert.equal(regionOfKey('range_left'), null)
  assert.equal(regionOfKey('arm_raise_body'), null)
  assert.equal(regionOfKey('heel_lift_left'), 'knee')
  assert.equal(regionOfKey('elbow_flare_right'), 'shoulder')
  assert.equal(regionOfKey('no_such_key'), undefined)
})

test('score = min(100, 100·t_error/t_active + 50·t_high/t_active + k·flags) — hand-checked', () => {
  const rep = (d) => ({ valid: true, duration_ms: 2000, errors: [{ key: 'knee_valgus', duration_ms: d }] })
  const sc = sessionScores({ exercise_type: 'squat', active_seconds: 60, reps: [rep(1000), rep(1000), rep(1000)] })
  // knee: 100·3000/60000 = 5, safety 50·3000/60000 = 2.5, one flag × 20
  assert.equal(sc.regions.knee.score, 27.5)
  assert.equal(INJURY.RISK_PER_FLAG, 20)
  // a non-safety error: no t_high
  const h = sessionScores({ exercise_type: 'squat', active_seconds: 60, reps: [{ duration_ms: 2000, errors: [{ key: 'heel_lift_left', duration_ms: 1200 }] }] })
  assert.equal(h.regions.knee.score, 2)
  // capped at 100
  const many = Array.from({ length: 30 }, () => rep(2000))
  assert.equal(sessionScores({ exercise_type: 'squat', active_seconds: 20, reps: many }).regions.knee.score, 100)
})

test('a flag is raised once per streak; 2 in a row for a region in the injury history', () => {
  const rep = { duration_ms: 2000, errors: [{ key: 'elbow_flare', duration_ms: 100 }] }
  const six = { exercise_type: 'pushup', active_seconds: 60, reps: Array(6).fill(rep) }
  assert.equal(sessionScores(six).regions.shoulder.flags, 1)
  const broken = { ...six, reps: [rep, rep, rep, { duration_ms: 2000, errors: [] }, rep, rep, rep] }
  assert.equal(sessionScores(broken).regions.shoulder.flags, 2)
  const two = { ...six, reps: [rep, rep] }
  assert.equal(sessionScores(two).regions.shoulder.flags, 0)
  assert.equal(sessionScores(two, ['shoulder']).regions.shoulder.flags, 1)
})

test('injury history regions come only from whole words in the profile text', () => {
  assert.deepEqual(historyRegions('ACL tear 2023, sore lower back'), ['knee', 'spine'])
  assert.deepEqual(historyRegions('tennis elbow'), ['shoulder'])
  assert.deepEqual(historyRegions('kneeling is fine, backpack'), [])
  assert.deepEqual(historyRegions(null), [])
})

test('fewer than 2 sessions → not enough data (no invented score); short / posture sessions skipped', () => {
  const s = (id, a = 60, ex = 'squat') => ({ id, started_at: '2026-11-28T10:00:00Z', active_seconds: a, exercise_type: ex, reps: [] })
  const o = { now: '2026-11-29T12:00:00Z', today: '2026-11-29' }
  const one = buildInjurySummary([s('a'), s('b', 19), s('c', 60, 'posture_analysis')], o)
  assert.equal(one.status, 'not_enough_data')
  assert.equal(one.overall.score, null)
  assert.equal(one.sessions_skipped, 2)
  assert.equal(buildInjurySummary([s('a'), s('b')], o).status, 'ok')
})

test('shared cases: the fixture equals the JS output (backend test_injury.py checks Python against it)', () => {
  const fx = JSON.parse(read('motionforge-backend/tests/fixtures/injury_tracker_cases.json'))
  assert.equal(fx.cases.length, CASES.length)
  for (const c of fx.cases) {
    const got = buildInjurySummary(c.sessions, { now: FIXTURE_META.now, today: FIXTURE_META.today, history: c.history, resets: c.resets ?? [] })
    assert.deepEqual(JSON.parse(JSON.stringify(got)), c.expected, c.name)
  }
})

test('backend catalog mirrors the frontend constants, region map and safety checks', () => {
  const py = read('motionforge-backend/app/injury/catalog.py')
  const num = (name) => Number(py.match(new RegExp(`^${name} = ([0-9.]+)`, 'm'))?.[1])
  for (const k of ['CONSECUTIVE_REPS_THRESHOLD', 'RISK_PER_FLAG', 'LOW_THRESHOLD', 'HIGH_THRESHOLD', 'ERROR_TIME_WEIGHT',
    'HIGH_TIME_WEIGHT', 'HISTORY_CONSECUTIVE_THRESHOLD', 'TRACKER_WINDOW_DAYS', 'RECENCY_HALF_LIFE_DAYS',
    'TREND_STEADY_POINTS', 'TRACKER_MIN_ACTIVE_S', 'TRACKER_MIN_SESSIONS']) assert.equal(num(k), INJURY[k], k)
  const block = py.slice(py.indexOf('REGION_OF_KEY = {'), py.indexOf('SAFETY_KEYS = {'))
  const pyMap = Object.fromEntries([...block.matchAll(/"([a-zA-Z_]+)": (None|"[a-z]+")/g)].map(([, k, v]) => [k, v === 'None' ? null : v.slice(1, -1)]))
  assert.deepEqual(pyMap, INJURY_REGION_OF_KEY)
  const lists = (s) => Object.fromEntries([...s.matchAll(/"([a-z_]+)": \[([^\]]*)\]/g)].map(([, ex, l]) => [ex, [...l.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort()]))
  const sb = py.slice(py.indexOf('SAFETY_KEYS = {'), py.indexOf('# A1 (2026-12-05)'))
  assert.deepEqual(lists(sb), SAFETY_KEYS)
  // A1 (2026-12-05): safety rejection reasons, view-restricted checks, the rejected-rep share
  const a1 = py.slice(py.indexOf('# A1 (2026-12-05)'))
  assert.deepEqual(lists(a1.slice(a1.indexOf('SAFETY_REASONS = {'), a1.indexOf('CHECK_VIEWS = {'))), SAFETY_REASONS)
  const cv = a1.slice(a1.indexOf('CHECK_VIEWS = {'), a1.indexOf('REJECTED_FAULT_SHARE = '))
  const pyViews = {}
  for (const [, ex, inner] of cv.matchAll(/"([a-z_]+)": \{([^}]*)\}/g)) pyViews[ex] = lists(inner)
  assert.deepEqual(pyViews, CHECK_VIEWS)
  assert.equal(Number(a1.match(/^REJECTED_FAULT_SHARE = ([0-9.]+)/m)?.[1]), REJECTED_FAULT_SHARE)
})
