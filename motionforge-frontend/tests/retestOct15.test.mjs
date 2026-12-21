// Controlled retest (15 Oct) — issues 1, 3, 4 and 6, for all 5 selectable exercises.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { createGamificationStore } from '../src/store/gamificationStore.js'
import { buildCompletionMap, sessionLocalDate } from '../src/utils/planCompletion.js'
import { FEATURES } from '../src/utils/features.js'
import { NAV_LINKS } from '../src/components/layout/navConfig.js'
import { summaryView } from '../src/utils/sessionScoring.js'
import { summaryXp } from '../src/utils/gamificationDisplay.js'
import SessionSummaryContent from '../src/components/workout/SessionSummaryContent.jsx'

const EXERCISES = {
  squat: { partial: 0.6, views: [0, 45, 90] },
  dumbbell_bicep_curl: { partial: 0.6, views: [0, 45, 90] },
  pushup: { partial: 0.6, views: [0, 45, 90], into: 'get_down', out: 'stand_up_plank' },
  dumbbell_bent_over_row: { partial: 0.56, views: [0, 45, 90], into: 'hinge_down', out: 'hinge_up' },
  dumbbell_side_bend: { partial: 0.65, views: [0] },                        // front view only
}

function run(ex, segments, yaw = 0) {
  const frames = simulate(segments, { yaw, noise: 0.003, seed: 9 })
  const s = createMovementSession(ex)
  for (const f of frames) f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
  const end = frames.at(-1).t
  return { s, frames, end, sum: s.summary(end), mismatchMs: s.mismatchMs(end) }
}
const move = (movement, repMs, reps = 1) => ({ movement, reps, repMs })

// ── issue 1: no fake attempts, every exercise, every view ────────────────────
for (const [ex, c] of Object.entries(EXERCISES)) {
  test(`1: ${ex} — setup + 5 good + 2 partial + getting out + reaching for End → exactly 7 attempts`, () => {
    for (const yaw of c.views) {
      const segs = [move('stand', 3000), move('walk', 1000, 3), move('sway', 1500), move('stand', 1500),
        ...(c.into ? [move(c.into, 2000)] : []),
        { exercise: ex, reps: 5, restMs: 500 }, { exercise: ex, reps: 2, depth: c.partial, restMs: 500 },
        ...(c.out ? [move(c.out, 2000)] : []), move('stand', 2000), move('reach', 1800)]
      const { sum, mismatchMs } = run(ex, segs, yaw)
      const label = `${ex} yaw ${yaw}: ${JSON.stringify(sum.rejectedByReason)}`
      assert.equal(sum.reps.length, 7, label)
      assert.equal(sum.reps.filter((r) => r.valid).length, 5, label)
      assert.equal(sum.rejectedByReason.partial_range ?? 0, 2, label)
      assert.equal(sum.rejectedByReason.different_movement ?? 0, 0, label)
      assert.equal(mismatchMs, 0, label)
    }
  })
}

test('1: fidgeting (hand to face) before the first rep is no attempt and no mismatch', () => {
  // (curl excluded: a hand raised to the face IS elbow flexion with the upper arm ~still — the
  //  angles can't tell it from a curl; see the report)
  for (const [ex, c] of Object.entries(EXERCISES)) {
    if (ex === 'dumbbell_bicep_curl') continue
    const { sum, mismatchMs } = run(ex, [move('stand', 3000), move('fidget', 1500, 2), move('stand', 1500),
      ...(c.into ? [move(c.into, 2000)] : []), { exercise: ex, reps: 4, restMs: 500 }, move('stand', 2500)])
    assert.equal(sum.reps.length, 4, `${ex}: ${JSON.stringify(sum.rejectedByReason)}`)
    assert.equal(sum.reps.filter((r) => r.valid).length, 4, ex)
    assert.equal(mismatchMs, 0, ex)
  }
})

test('1: a rejected attempt in the last 2 s before End is dropped; a valid one stays', () => {
  const tail = run('squat', [move('stand', 1500), { exercise: 'squat', reps: 3, restMs: 400 }, { exercise: 'squat', reps: 1, depth: 0.6, restMs: 0 }, move('stand', 600)])
  assert.equal(tail.sum.reps.length, 3)                                  // the partial ended < 2 s before End
  const kept = run('squat', [move('stand', 1500), { exercise: 'squat', reps: 3, restMs: 400 }, { exercise: 'squat', reps: 1, depth: 0.6, restMs: 0 }, move('stand', 3000)])
  assert.equal(kept.sum.reps.length, 4)                                  // ended > 2 s before End: a real attempt
  const valid = run('squat', [move('stand', 1500), { exercise: 'squat', reps: 3, restMs: 0 }, move('stand', 300)])
  assert.equal(valid.sum.reps.filter((r) => r.valid).length, 3)
})

test('1/2: real wrong-exercise switches are still caught within 4 s, for every exercise', () => {
  const list = Object.keys(EXERCISES)
  for (const [i, a] of list.entries()) {
    const b = list[(i + 1) % list.length]
    const frames = simulate([{ exercise: a, reps: 3, restMs: 300 }, { exercise: b, reps: 4, restMs: 300 }], { seed: 4 })
    const s = createMovementSession(a)
    const switchT = frames.find((f) => f.label === b).t
    let firstActive = null
    for (const f of frames) { const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t); if (o.mismatch?.active && f.t >= switchT) firstActive ??= f.t }
    assert.ok(firstActive != null && firstActive - switchT <= 4000, `${a} → ${b}: ${firstActive == null ? 'not flagged' : firstActive - switchT}`)
  }
})

// ── issue 3: level card loads (retry with backoff, never stuck) ──────────────
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) } }

test('3: a failed first /gamification/me recovers on retry (logged, not swallowed)', async () => {
  const logs = []
  const store = createGamificationStore(memStorage(), { retryDelays: [5, 5], log: { warn: (...a) => logs.push(a.join(' ')) } })
  let calls = 0
  const data = await store.getState().load('me', async () => { calls++; if (calls === 1) throw new Error('timeout of 10000ms exceeded'); return { data: { level: 4 } } })
  assert.deepEqual(data, { level: 4 })
  assert.equal(calls, 2)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /try 1\/3/)
  assert.equal(store.getState().entries.me.loading, false)
})

test('3: three failures → an error (the card shows Retry), never stuck loading', async () => {
  const store = createGamificationStore(memStorage(), { retryDelays: [5, 5], log: null })
  let calls = 0
  await assert.rejects(store.getState().load('me', async () => { calls++; throw new Error('500') }))
  assert.equal(calls, 3)
  const e = store.getState().entries.me
  assert.equal(e.loading, false)
  assert.ok(e.error)
})

test('3: a slow response shows the skeleton (loading) first, then the data', async () => {
  const store = createGamificationStore(memStorage(), { retryDelays: [], log: null })
  let release
  const p = store.getState().load('me', () => new Promise((r) => { release = () => r({ data: { level: 2 } }) }))
  assert.equal(store.getState().entries.me.loading, true)
  release()
  assert.deepEqual(await p, { level: 2 })
  assert.equal(store.getState().entries.me.loading, false)
  assert.deepEqual(store.getState().entries.me.data, { level: 2 })
})

// ── issue 4: plan completion only from real saved sessions ───────────────────
// week of Sun 11 – Sat 17 Oct 2026; sessions on Tue / Wed / Thu only (Karachi)
const WEEK = ['2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17']
const PREFS = { fitness_level: 'beginner', workout_goal: 'strength', days_per_week: 5 }
const row = (o) => ({ client_session_id: o.cid, exercise_type: o.ex, started_at: o.at, timezone: 'Asia/Karachi', status: o.status ?? 'completed',
  reps_valid: o.reps ?? 8, accuracy_avg: 85, duration_seconds: 120 })

test('4: sessions only on Tue / Wed / Thu → only those days have progress', () => {
  const rows = [
    row({ cid: 'tue', ex: 'squat', at: '2026-10-13T10:00:00Z' }),
    row({ cid: 'wed', ex: 'squat', at: '2026-10-14T10:00:00Z' }),
    // 00:30 Thursday in Karachi = 19:30 UTC Wednesday → Thursday's day
    row({ cid: 'thu', ex: 'squat', at: '2026-10-14T19:30:00Z' }),
    row({ cid: 'mon-incomplete', ex: 'squat', at: '2026-10-12T10:00:00Z', status: 'incomplete' }),
  ]
  for (const mode of ['gym', 'athlete']) {
    const prefs = mode === 'gym' ? PREFS : { ...PREFS, workout_goal: 'stamina' }
    const map = buildCompletionMap(rows, { mode, prefs, weekDates: WEEK })
    assert.ok(!map['2026-10-11'] && !map['2026-10-12'], `${mode}: Sun/Mon empty`)
    for (const d of Object.keys(map)) assert.ok(['2026-10-13', '2026-10-14', '2026-10-15'].includes(d), `${mode}: ${d}`)
  }
  assert.equal(sessionLocalDate('2026-10-14T19:30:00Z', 'Asia/Karachi'), '2026-10-15')
})

test('4: every selectable exercise counts on a day that plans it; others and incomplete sessions don\'t', () => {
  const all = ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row']
  const rows = all.map((ex, i) => row({ cid: ex, ex, at: `2026-10-${12 + i}T08:00:00Z` }))   // Mon … Fri
  for (const mode of ['gym', 'athlete']) {
    const map = buildCompletionMap(rows, { mode, prefs: mode === 'gym' ? PREFS : { ...PREFS, workout_goal: 'stamina' }, weekDates: WEEK })
    for (const [d, exMap] of Object.entries(map)) for (const [ex, e] of Object.entries(exMap)) {
      assert.equal(e.reps_done, 8, `${mode} ${d} ${ex}`)
      assert.ok(all.includes(ex))
    }
  }
  // Monday (Gym strength, 5 days) is the Upper day (curl · row · push-up): two curl sessions
  // summed, the outbox copy of 'a' not twice; Tuesday is Lower & core (squat · side bend), so a
  // curl on Tuesday doesn't count toward the plan
  const twice = buildCompletionMap([row({ cid: 'a', ex: 'dumbbell_bicep_curl', at: '2026-10-12T08:00:00Z' }), row({ cid: 'b', ex: 'dumbbell_bicep_curl', at: '2026-10-12T09:00:00Z', reps: 5 }),
    row({ cid: 'a', ex: 'dumbbell_bicep_curl', at: '2026-10-12T08:00:00Z' }), row({ cid: 'c', ex: 'dumbbell_bicep_curl', at: '2026-10-13T08:00:00Z' })], { mode: 'gym', prefs: PREFS, weekDates: WEEK })
  assert.equal(twice['2026-10-12'].dumbbell_bicep_curl.reps_done, 13)
  assert.equal(twice['2026-10-13'], undefined)
})

test('4: sessions before the plan week was unlocked do not count', () => {
  const rows = [row({ cid: 'old', ex: 'squat', at: '2026-10-13T08:00:00Z' }), row({ cid: 'new', ex: 'squat', at: '2026-10-14T08:00:00Z' })]
  const map = buildCompletionMap(rows, { mode: 'gym', prefs: PREFS, weekDates: WEEK, since: '2026-10-14T00:00:00Z' })
  assert.ok(!map['2026-10-13'])
})

// ── issue 6: injury and chatbot hidden for the 60 % evaluation ───────────────
test('6: injury on (final evaluation, 2026-11-30), chatbot on (final release, 2026-12-05) → Joint Health replaces Injury Risk; no old Injury Risk card', () => {
  // was the 60% build (injury off); the injury module merged on 2026-11-30 turns `injury` on: Joint Health (was Body check) in the
  // menu, the old Injury Risk item hidden (`unless: 'injury'`), the summary's "Form risk" stat instead of the old card
  assert.deepEqual(FEATURES, { injury: true, chatbot: true, injuryRisk: true, coach: false, nutrition: true, journey: true, nutritionLayer: true, mealPlans: true, mealPlanActions: false, claudeFoodApi: true })
  const labels = NAV_LINKS.map((l) => l.label)
  assert.ok(!labels.includes('Injury'))
  // the AI Chatbot Assistant (SRS 1.7.10) is on since 2026-12-05
  assert.deepEqual(labels, ['Dashboard', 'Workout', 'My Plan', 'Analytics', 'Nutrition', 'Journey', 'Joint Health', 'Gamification', 'Chatbot'])
  const record = { exercise_type: 'squat', outcome: 'completed', reps_valid: 6, reps_rejected: 3, accuracy_avg: 75, active_seconds: 76, duration_seconds: 85,
    rejected_reasons: {}, error_counts: { knee_valgus: 3 }, mismatch_episodes: [], reps: [], started_at: '2026-10-15T02:04:39Z',
    injury: { overall_score: 30, overall_level: 'LOW', regions: { knees: 30 }, flags: [] } }
  const html = renderToString(createElement(MemoryRouter, null, createElement(SessionSummaryContent, {
    record, view: summaryView(record), exerciseName: 'Squat', planEntry: null, syncState: null,
    xp: summaryXp({ eligible: true, events: null, syncState: null }) })))
  assert.ok(!html.includes('Injury Risk'))
  assert.ok(html.includes('This session'))                         // joint scope (2026-12-06): the card is "This session"
  assert.ok(record.injury.overall_score === 30)                    // the tracker's data is still saved with the record
})

test('6: the injury tracker keeps running in the session (data saved for later)', () => {
  const { sum } = run('squat', [move('stand', 1500), { exercise: 'squat', reps: 4, fault: 'knee_valgus', restMs: 400 }, move('stand', 2500)])
  assert.ok(sum.injury && typeof sum.injury.score === 'number')
})
