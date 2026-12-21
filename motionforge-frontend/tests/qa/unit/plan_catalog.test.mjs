// Part A (5.1) — exercise catalog, plan generator, plan completion from saved sessions, session
// outbox (offline save), One Euro filter and gamification labels.
import { qaTable, fmt } from '../harness.mjs'
import {
  VISIBLE_EXERCISES, isVisibleExercise, MODE_EXERCISE_KEYS, getExercisesForMode, EXERCISE_META,
} from '../../../src/utils/exerciseCatalog.js'
import {
  planDays, planVolume, volumeText, getTodayScheduleFromLocalPlan, REST_SECONDS, GYM_WEEK_VOLUMES, ATHLETE_WEEK_VOLUMES,
  debugDayOverride, localDateStr, mergeCompletionEntry,
} from '../../../src/utils/workoutPlanGenerator.js'
import { buildCompletionMap, sessionLocalDate } from '../../../src/utils/planCompletion.js'
import { createSessionOutbox } from '../../../src/services/sessionOutbox.js'
import { createOneEuroFilter } from '../../../src/utils/oneEuroFilter.js'
import {
  levelProgressLabel, toNextLevelLabel, badgeProgressLabel, endsInLabel, rankCardText, rankingPreview,
  gamificationToasts, summaryXp, leaderboardRows,
} from '../../../src/utils/gamificationDisplay.js'

const F = import.meta.url

// ── exercise catalog ─────────────────────────────────────────────────────────────────────
const EC = qaTable(F, 'UF-catalog', {
  level: 'unit', unit: 'exerciseCatalog', file: 'src/utils/exerciseCatalog.js',
  title: 'getExercisesForMode() exercises offered per training mode',
  objective: 'To verify that Gym offers the 5 selectable exercises, Athlete 4 (no bicep curl), Posture only posture analysis, and that Deadlift and Hip Thrust are not selectable anywhere.',
})
const keys = (m) => getExercisesForMode(m).map((e) => e.key)
EC.case({ name: 'Selectable exercises', attr: 'VISIBLE_EXERCISES', expected: 'squat, curl, push-up, side bend, row (5)', run: () => VISIBLE_EXERCISES, pass: (v) => v.length === 5 && ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row'].every((k) => v.includes(k)) })
EC.case({ name: 'Gym mode list', attr: "getExercisesForMode('gym')", expected: '5 exercises incl. curl', run: () => keys('gym'), pass: (v) => v.length === 5 && v.includes('dumbbell_bicep_curl') })
EC.case({ name: 'Athlete mode list', attr: "getExercisesForMode('athlete')", expected: '4 exercises, no curl', run: () => keys('athlete'), pass: (v) => v.length === 4 && !v.includes('dumbbell_bicep_curl') })
EC.case({ name: 'Posture mode list', attr: "getExercisesForMode('posture')", expected: '[posture_analysis]', run: () => keys('posture'), pass: (v) => v.join() === 'posture_analysis' })
EC.case({ name: 'Unknown / missing mode falls back to Gym', attr: "getExercisesForMode('rehab'), (undefined)", expected: 'Gym list (5)', run: () => [keys('rehab').length, keys(undefined).length], pass: (v) => v[0] === 5 && v[1] === 5 })
for (const k of ['deadlift', 'hip_thrust']) {
  EC.case({ name: `${k} hidden`, attr: `isVisibleExercise('${k}') + every mode list`, expected: 'false, in no list', run: () => [isVisibleExercise(k), ...Object.keys(MODE_EXERCISE_KEYS).map((m) => keys(m).includes(k))], pass: (v) => v.every((x) => x === false) })
}
EC.case({ name: 'Every selectable exercise has metadata', attr: 'EXERCISE_META[key].name', expected: 'name present for all 5', run: () => VISIBLE_EXERCISES.map((k) => EXERCISE_META[k]?.name ?? null), pass: (v) => v.every(Boolean) })

// ── plan generator ───────────────────────────────────────────────────────────────────────
const PG = qaTable(F, 'UF-plan-generator', {
  level: 'unit', unit: 'planDays / getTodayScheduleFromLocalPlan / planVolume', file: 'src/utils/workoutPlanGenerator.js',
  title: 'Plan generator: every mode × goal × level × days per week',
  objective: 'To verify that each plan uses only selectable exercises of its mode, has exactly the chosen number of workout days, and the volume / rest of the mode and level.',
})
const GOALS = { gym: ['strength', 'muscle', 'weight', 'active'], athlete: ['stamina', 'calories', 'agility'] }
for (const mode of ['gym', 'athlete']) for (const goal of GOALS[mode]) for (const level of ['beginner', 'intermediate', 'advanced']) for (const days of [3, 4, 5]) {
  const vol0 = (mode === 'gym' ? GYM_WEEK_VOLUMES : ATHLETE_WEEK_VOLUMES)[level][0]
  PG.case({
    name: `${mode} / ${goal} / ${level} / ${days} days`,
    attr: `mode=${mode}, goal=${goal}, level=${level}, days_per_week=${days}`,
    expected: `${days} workout days, only ${mode} exercises, ${vol0.sets}×${vol0.reps}, rest ${REST_SECONDS[mode][level]} s`,
    run: () => {
      const week = [0, 1, 2, 3, 4, 5, 6].map((d) => getTodayScheduleFromLocalPlan(mode, { fitness_level: level, workout_goal: goal, days_per_week: days }, d))
      const work = week.filter((s) => !s.isRest)
      const ex = [...new Set(work.flatMap((s) => s.exercises.map((e) => e.key)))]
      const v = planVolume(mode, level, 1)
      return { workDays: work.length, ex, sets: v.sets, reps: v.reps, rest: v.rest_s }
    },
    pass: (r) => r.workDays === days && r.ex.every((k) => MODE_EXERCISE_KEYS[mode].includes(k) && isVisibleExercise(k)) && r.sets === vol0.sets && r.reps === vol0.reps && r.rest === REST_SECONDS[mode][level],
    show: (r) => `${r.workDays} days, [${r.ex.join(', ')}], ${r.sets}×${r.reps}, rest ${r.rest} s`,
  })
}

const PX = qaTable(F, 'UF-plan-extra', {
  level: 'unit', unit: 'planDays / planVolume / volumeText / debugDayOverride / localDateStr', file: 'src/utils/workoutPlanGenerator.js',
  title: 'Plan helpers: day split, programme weeks, volume text, today override, local date',
  objective: 'To verify the Gym Upper / Lower and Athlete A / B / C splits, week 1–4 volumes, the volume text, the ?debug=1&day=N override and the LOCAL date string.',
})
PX.case({ name: 'Gym split', attr: "planDays('gym','strength')", expected: 'Upper (curl, row, push-up) / Lower & core (squat, side bend)', run: () => planDays('gym', 'strength').map((d) => `${d.name}: ${d.exercises.join(', ')}`), pass: (v) => v.length === 2 && v[0].includes('dumbbell_bicep_curl') && v[1].includes('squat') && v[1].includes('dumbbell_side_bend') })
PX.case({ name: 'Athlete split', attr: "planDays('athlete','stamina')", expected: '3 days A / B / C, no curl', run: () => planDays('athlete', 'stamina').map((d) => `${d.name}: ${d.exercises.join(', ')}`), pass: (v) => v.length === 3 && !v.join().includes('curl') })
PX.case({ name: 'Unknown goal → default rotation', attr: "planDays('gym','xyz')", expected: 'same as strength', run: () => planDays('gym', 'xyz').map((d) => d.name).join(' / '), pass: (v) => v === planDays('gym', 'strength').map((d) => d.name).join(' / ') })
for (const w of [1, 2, 3, 4]) {
  const want = GYM_WEEK_VOLUMES.beginner[w - 1]
  PX.case({ name: `Gym beginner week ${w}`, attr: `planVolume('gym','beginner',${w})`, expected: `${want.sets}×${want.reps}`, run: () => planVolume('gym', 'beginner', w), pass: (v) => v.sets === want.sets && v.reps === want.reps, show: (v) => `${v.sets}×${v.reps}` })
}
PX.case({ name: 'Week out of range → week 1', attr: "planVolume('athlete','advanced',9)", expected: '4×20', run: () => planVolume('athlete', 'advanced', 9), pass: (v) => v.sets === 4 && v.reps === 20, show: (v) => `${v.sets}×${v.reps}` })
PX.case({ name: 'Volume text', attr: '{sets 3, reps 8, rest 90}', expected: '"3 sets × 8 reps · rest 90 s"', run: () => volumeText({ sets: 3, reps: 8, rest_s: 90 }), pass: (v) => v === '3 sets × 8 reps · rest 90 s' })
for (const [q, want] of [['?debug=1&day=3', 3], ['?day=3', null], ['?debug=1&day=7', null], ['?debug=1&day=-1', null], ['?debug=1&day=2.5', null]]) {
  PX.case({ name: `Day override ${q}`, attr: q, expected: fmt(want), run: () => debugDayOverride(q), pass: (v) => v === want })
}
PX.case({ name: 'Local date, not UTC', attr: 'new Date(2026, 9, 17, 0, 30)', expected: '"2026-10-17"', run: () => localDateStr(new Date(2026, 9, 17, 0, 30)), pass: (v) => v === '2026-10-17' })

// ── plan completion ──────────────────────────────────────────────────────────────────────
const PC = qaTable(F, 'UF-plan-completion', {
  level: 'unit', unit: 'buildCompletionMap / sessionLocalDate', file: 'src/utils/planCompletion.js',
  title: 'buildCompletionMap() My Plan progress built from saved sessions only',
  objective: 'To verify that only completed plan sessions count, on their LOCAL date in their own timezone, each client_session_id once, and an exercise is done only when its last plan set is reached.',
})
// week Sun 11 … Sat 17 Oct 2026; Gym beginner 3 days → Mon (upper), Wed (lower), Fri (upper); week-1 volume 3 × 8
const WEEK = ['2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17']
const PREFS = { fitness_level: 'beginner', workout_goal: 'strength', days_per_week: 3 }
const row = (o) => ({ client_session_id: o.id, exercise_type: 'dumbbell_bicep_curl', started_at: '2026-10-12T10:00:00Z', timezone: 'Asia/Karachi', status: 'completed', reps_valid: 8, accuracy_avg: 90, duration_seconds: 60, source: 'plan', target: { sets: 3, reps: 8 }, set_number: 1, target_reached: true, ...o })
const cmap = (rows, since) => buildCompletionMap(rows, { mode: 'gym', prefs: PREFS, weekDates: WEEK, since })
const curlMon = (m) => m['2026-10-12']?.dumbbell_bicep_curl
PC.case({ name: 'Set 1 of 3 reached → partial 1/3', attr: 'one completed curl session, Monday, set 1 reached', expected: 'partial, sets 1/3, reps 8', run: () => curlMon(cmap([row({ id: 'a' })])), pass: (e) => e?.status === 'partial' && e.sets_done === 1 && e.sets_total === 3 && e.reps_done === 8, show: (e) => (e ? `${e.status}, sets ${e.sets_done}/${e.sets_total}, reps ${e.reps_done}` : 'no entry') })
PC.case({ name: 'All 3 sets reached → full', attr: 'sets 1, 2, 3 reached', expected: 'full, 3/3, reps 24', run: () => curlMon(cmap([1, 2, 3].map((n) => row({ id: `s${n}`, set_number: n })))), pass: (e) => e?.status === 'full' && e.sets_done === 3 && e.reps_done === 24, show: (e) => (e ? `${e.status}, sets ${e.sets_done}/${e.sets_total}, reps ${e.reps_done}` : 'no entry') })
PC.case({ name: 'Sets 1 and 3 reached (2 missing) → not done', attr: 'sets 1, 3 reached', expected: 'partial, sets 1/3', run: () => curlMon(cmap([1, 3].map((n) => row({ id: `s${n}`, set_number: n })))), pass: (e) => e?.status === 'partial' && e.sets_done === 1, show: (e) => (e ? `${e.status}, sets ${e.sets_done}/${e.sets_total}` : 'no entry') })
PC.case({ name: 'Incomplete session adds nothing', attr: "status 'incomplete'", expected: 'no entry', run: () => curlMon(cmap([row({ id: 'a', status: 'incomplete' })])), pass: (e) => e == null, show: (e) => (e ? e.status : 'no entry') })
PC.case({ name: 'Custom set never counts toward the plan', attr: "source 'custom'", expected: 'no entry', run: () => curlMon(cmap([row({ id: 'a', source: 'custom' })])), pass: (e) => e == null, show: (e) => (e ? e.status : 'no entry') })
PC.case({ name: '60 s challenge never counts', attr: "source 'challenge'", expected: 'no entry', run: () => curlMon(cmap([row({ id: 'a', source: 'challenge' })])), pass: (e) => e == null, show: (e) => (e ? e.status : 'no entry') })
PC.case({ name: 'Synced record + its outbox copy counted once', attr: 'same client_session_id twice', expected: 'reps 8 (not 16)', run: () => curlMon(cmap([row({ id: 'a' }), row({ id: 'a' })])), pass: (e) => e?.reps_done === 8, show: (e) => (e ? `reps ${e.reps_done}` : 'no entry') })
PC.case({ name: 'Session before the plan week started is ignored', attr: "since '2026-10-12T12:00:00Z', session 10:00Z", expected: 'no entry', run: () => curlMon(cmap([row({ id: 'a' })], '2026-10-12T12:00:00Z')), pass: (e) => e == null, show: (e) => (e ? e.status : 'no entry') })
PC.case({ name: 'Exercise not planned that day', attr: 'squat on Monday (upper day)', expected: 'no entry', run: () => cmap([row({ id: 'a', exercise_type: 'squat' })])['2026-10-12'], pass: (e) => e == null, show: (e) => (e ? JSON.stringify(Object.keys(e)) : 'no entry') })
PC.case({ name: '00:30 Karachi belongs to the Karachi day', attr: "squat started '2026-10-13T19:30:00Z', tz Asia/Karachi", expected: 'entry on 2026-10-14 (Wed), none on 13th', run: () => cmap([row({ id: 'a', exercise_type: 'squat', started_at: '2026-10-13T19:30:00Z' })]), pass: (m) => !!m['2026-10-14']?.squat && !m['2026-10-13'], show: (m) => Object.keys(m).join(', ') || 'no entry' })
PC.case({ name: 'Local date of an instant (Karachi)', attr: "sessionLocalDate('2026-10-15T18:59:00Z','Asia/Karachi')", expected: '"2026-10-15"', run: () => sessionLocalDate('2026-10-15T18:59:00Z', 'Asia/Karachi'), pass: (v) => v === '2026-10-15' })
PC.case({ name: 'Offset-less timestamp parsed as UTC', attr: "sessionLocalDate('2026-10-15T19:00:00','Asia/Karachi')", expected: '"2026-10-16"', run: () => sessionLocalDate('2026-10-15T19:00:00', 'Asia/Karachi'), pass: (v) => v === '2026-10-16' })
PC.case({ name: 'Invalid timestamp', attr: "sessionLocalDate('garbage')", expected: 'null', run: () => sessionLocalDate('garbage', 'Asia/Karachi'), pass: (v) => v === null })
PC.case({ name: 'Older session without sets marks the exercise done', attr: 'no set_number, 8 reps', expected: 'full', run: () => mergeCompletionEntry(null, { client_session_id: 'x', exerciseType: 'squat', repCount: 8, accuracy: 90, durationMs: 60000, completed: true }, { isRest: false, exercises: [{ key: 'squat' }], volume: { label: '3 × 8' } }), pass: (e) => e?.status === 'full', show: (e) => e?.status ?? 'no entry' })

// ── session outbox ───────────────────────────────────────────────────────────────────────
const OB = qaTable(F, 'UF-outbox', {
  level: 'unit', unit: 'createSessionOutbox', file: 'src/services/sessionOutbox.js',
  title: 'createSessionOutbox() offline-safe session save',
  objective: 'To verify that a record is stored locally before sending, kept when offline, sent on flush, never sent twice at once, dropped from retries on a permanent 4xx (but not 401 / 408 / 429), and kept per user.',
})
const memStore = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) } }
const httpErr = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { detail: 'x' } } })
const makeOb = (sendImpl, user = 'u1', storage = memStore()) => { const calls = []; const ob = createSessionOutbox({ send: async (r) => { calls.push(r.client_session_id); return sendImpl(r, calls.length) }, storage, storageKey: () => `mf_outbox:${user}` }); return { ob, calls, storage } }
OB.case({ name: 'Online save is sent and leaves the outbox', attr: 'send OK', expected: 'synced, outbox empty', run: async () => { const { ob } = makeOb(async () => ({ id: 's1' })); const r = await ob.save({ client_session_id: 'c1' }); return { synced: r.synced, pending: ob.pending().length } }, pass: (v) => v.synced && v.pending === 0, show: (v) => `synced ${v.synced}, pending ${v.pending}` })
OB.case({ name: 'Offline save is kept', attr: 'send throws network error', expected: 'not synced, 1 pending, attempts 1', run: async () => { const { ob } = makeOb(async () => { throw new Error('Network Error') }); const r = await ob.save({ client_session_id: 'c1' }); const p = ob.pending(); return { synced: r.synced, n: p.length, st: p[0]?.status, att: p[0]?.attempts } }, pass: (v) => !v.synced && v.n === 1 && v.st === 'pending' && v.att === 1, show: (v) => `synced ${v.synced}, pending ${v.n} (${v.st}, attempts ${v.att})` })
OB.case({ name: 'Back online: flush sends it', attr: 'fail once, then OK; flush()', expected: 'flush → 0 pending, sent 2× total', run: async () => { const { ob, calls } = makeOb(async (_, n) => { if (n === 1) throw new Error('offline'); return { id: 's' } }); await ob.save({ client_session_id: 'c1' }); const left = await ob.flush(); return { left, sends: calls.length } }, pass: (v) => v.left === 0 && v.sends === 2, show: (v) => `pending ${v.left}, sends ${v.sends}` })
OB.case({ name: '422 refused → failed, not retried', attr: 'send → 422; flush()', expected: "status 'failed', no second send", run: async () => { const { ob, calls } = makeOb(async () => { throw httpErr(422) }); await ob.save({ client_session_id: 'c1' }); await ob.flush(); return { st: ob.pending()[0]?.status, sends: calls.length } }, pass: (v) => v.st === 'failed' && v.sends === 1, show: (v) => `status ${v.st}, sends ${v.sends}` })
for (const st of [401, 408, 429, 500]) {
  OB.case({ name: `${st} → kept for retry`, attr: `send → ${st}`, expected: "status 'pending'", run: async () => { const { ob } = makeOb(async () => { throw httpErr(st) }); await ob.save({ client_session_id: 'c1' }); return ob.pending()[0]?.status }, pass: (v) => v === 'pending' })
}
OB.case({ name: 'Never sent twice at once', attr: 'slow send; save() + flush() + flush() together', expected: '1 send', run: async () => { let release; const gate = new Promise((r) => { release = r }); const { ob, calls } = makeOb(async () => { await gate; return { id: 's' } }); const storage = null; void storage; const p1 = ob.save({ client_session_id: 'c1' }); await new Promise((r) => setTimeout(r, 5)); const p2 = ob.flush(); const p3 = ob.flush(); release(); await Promise.all([p1, p2, p3]); return calls.length }, pass: (v) => v === 1, show: (v) => `${v} send(s)` })
OB.case({ name: 'Saving the same record twice keeps one copy', attr: 'offline; save(c1) ×2', expected: '1 pending', run: async () => { const { ob } = makeOb(async () => { throw new Error('offline') }); await ob.save({ client_session_id: 'c1' }); await ob.save({ client_session_id: 'c1' }); return ob.pending().length }, pass: (v) => v === 1 })
OB.case({ name: 'Corrupt storage reads as empty', attr: "storage value '{bad'", expected: '[]', run: () => { const s = memStore(); s.setItem('mf_outbox:u1', '{bad'); return makeOb(async () => ({}), 'u1', s).ob.pending() }, pass: (v) => Array.isArray(v) && v.length === 0, show: (v) => JSON.stringify(v) })
OB.case({ name: 'Outbox is per user', attr: 'user A offline save; read as user B', expected: 'A 1 pending, B 0', run: async () => { const s = memStore(); const a = makeOb(async () => { throw new Error('offline') }, 'A', s).ob; await a.save({ client_session_id: 'c1' }); const b = makeOb(async () => ({}), 'B', s).ob; return [a.pending().length, b.pending().length] }, pass: (v) => v[0] === 1 && v[1] === 0 })

// ── One Euro filter ──────────────────────────────────────────────────────────────────────
const OE = qaTable(F, 'UF-one-euro', {
  level: 'unit', unit: 'createOneEuroFilter', file: 'src/utils/oneEuroFilter.js',
  title: 'createOneEuroFilter() smoothing of the judged values',
  objective: 'To verify the first sample passes through, a constant signal is unchanged, a step is smoothed (between old and new), non-numbers pass through and a gap > 500 ms or time going backwards restarts the filter.',
})
const seq = (pairs, opts) => { const f = createOneEuroFilter(opts); return pairs.map(([v, t]) => f(v, t)) }
OE.case({ name: 'First sample passes through', attr: 'f(120, 0)', expected: '120', run: () => seq([[120, 0]])[0], pass: (v) => v === 120 })
OE.case({ name: 'Constant signal unchanged', attr: '90° for 30 frames', expected: '90', run: () => seq(Array.from({ length: 30 }, (_, i) => [90, i * 33])).at(-1), pass: (v) => Math.abs(v - 90) < 1e-9 })
OE.case({ name: 'Step is smoothed', attr: '0 then 10 at 33 ms', expected: '0 < y < 10', run: () => seq([[0, 0], [10, 33]])[1], pass: (v) => v > 0 && v < 10, show: (v) => v.toFixed(3) })
OE.case({ name: 'Converges to a held step', attr: '0 then 10 for 2 s', expected: 'within 0.1 of 10', run: () => seq([[0, 0], ...Array.from({ length: 60 }, (_, i) => [10, (i + 1) * 33])]).at(-1), pass: (v) => Math.abs(v - 10) < 0.1, show: (v) => v.toFixed(3) })
OE.case({ name: 'Faster motion, less lag (higher beta)', attr: 'step 0→100, beta 0.02 vs 0', expected: 'beta 0.02 output > beta 0 output', run: () => [seq([[0, 0], [100, 33]], { beta: 0.02 })[1], seq([[0, 0], [100, 33]], { beta: 0 })[1]], pass: (v) => v[0] > v[1], show: (v) => `${v[0].toFixed(2)} vs ${v[1].toFixed(2)}` })
OE.case({ name: 'Non-number passes through', attr: 'f(NaN), f(null)', expected: 'NaN, null', run: () => seq([[90, 0], [NaN, 33], [null, 66]]).slice(1), pass: (v) => Number.isNaN(v[0]) && v[1] === null, show: (v) => fmt(v) })
OE.case({ name: 'Gap > 500 ms restarts', attr: '0 at 0 ms, 50 at 600 ms', expected: '50 (no smoothing)', run: () => seq([[0, 0], [50, 600]])[1], pass: (v) => v === 50 })
OE.case({ name: 'Time going backwards restarts', attr: '0 at 100 ms, 50 at 50 ms', expected: '50', run: () => seq([[0, 100], [50, 50]])[1], pass: (v) => v === 50 })

// ── gamification labels ──────────────────────────────────────────────────────────────────
const GD = qaTable(F, 'UF-gamification-display', {
  level: 'unit', unit: 'gamificationDisplay', file: 'src/utils/gamificationDisplay.js',
  title: 'gamificationDisplay: level / badge / rank / XP labels from backend values',
  objective: 'To verify that the frontend only formats the backend numbers: level progress, badge progress, challenge end time, rank card text, ranking preview, toasts (honouring settings) and the summary XP state.',
})
const NOW = new Date('2026-10-17T12:00:00Z')
GD.case({ name: 'Level progress', attr: '{xp_into_level 296, xp_level_span 900}', expected: '"296 / 900 XP"', run: () => levelProgressLabel({ xp_into_level: 296, xp_level_span: 900 }), pass: (v) => v === '296 / 900 XP' })
GD.case({ name: 'XP to next level, thousands separator', attr: '{xp_to_next_level 1200, level 4}', expected: '"1,200 XP to Level 5"', run: () => toNextLevelLabel({ xp_to_next_level: 1200, level: 4 }), pass: (v) => v === '1,200 XP to Level 5' })
GD.case({ name: 'Badge progress', attr: "{key no_knee_valgus, 32/50 'clean squats'}", expected: '"32/50 clean squats"', run: () => badgeProgressLabel({ key: 'no_knee_valgus', progress: 32, target: 50, unit: 'clean squats' }), pass: (v) => v === '32/50 clean squats' })
GD.case({ name: 'Perfect form badge progress', attr: '{key perfect_form, 89/95}', expected: '"Best 89% / 95%"', run: () => badgeProgressLabel({ key: 'perfect_form', progress: 89, target: 95 }), pass: (v) => v === 'Best 89% / 95%' })
for (const [ms, want] of [[-1, 'Ended'], [30 * 60e3, 'Ends soon'], [3600e3, 'Ends in 1 hour'], [5 * 3600e3, 'Ends in 5 hours'], [24 * 3600e3, 'Ends in 1 day'], [3 * 24 * 3600e3 - 1, 'Ends in 3 days']]) {
  GD.case({ name: `Challenge ends in ${ms} ms`, attr: `ends_at = now + ${ms} ms`, expected: `"${want}"`, run: () => endsInLabel(new Date(NOW.getTime() + ms).toISOString(), NOW), pass: (v) => v === want })
}
for (const [name, me, period, want] of [
  ['Hidden from leaderboard', { hidden: true }, 'week', "You're hidden from the leaderboard. Turn on to see your rank"],
  ['Not ranked this week', { rank: null }, 'week', 'No XP this week yet: complete a workout to get ranked'],
  ['Not ranked all time', { rank: null }, 'all', 'Not ranked yet: complete a workout to join'],
  ['Fewer than 10 ranked → #N of M', { rank: 2, ranked_users: 4, percentile: null }, 'week', '#2 of 4 athletes'],
  ['10+ ranked → percentile', { rank: 3, ranked_users: 40, percentile: 8 }, 'month', 'Top 8% of all users'],
]) GD.case({ name: `Rank card: ${name}`, attr: JSON.stringify(me), expected: `"${want}"`, run: () => rankCardText(me, period), pass: (v) => v === want })
const lbRows = Array.from({ length: 6 }, (_, i) => ({ rank: i + 1, display_name: `U${i + 1}` }))
GD.case({ name: 'Ranking preview: you are #12', attr: '6 rows loaded, me rank 12', expected: 'top 4, gap, your row #12', run: () => rankingPreview({ rows: lbRows, me: { rank: 12, display_name: 'Me' } }).rows.map((r) => (r.gap ? '…' : r.rank)), pass: (v) => v.join() === '1,2,3,4,…,12' })
GD.case({ name: 'Ranking preview: you are in the top 5', attr: 'row 2 is_you', expected: 'top 5, no gap', run: () => rankingPreview({ rows: lbRows.map((r) => ({ ...r, is_you: r.rank === 2 })), me: { rank: 2 } }).rows.map((r) => (r.gap ? '…' : r.rank)), pass: (v) => v.join() === '1,2,3,4,5' })
GD.case({ name: 'Full list pins your row', attr: '6 rows, me rank 30', expected: '6 rows + gap + #30', run: () => leaderboardRows(lbRows, { rank: 30 }).map((r) => (r.gap ? '…' : r.rank)), pass: (v) => v.length === 8 && v.at(-1) === 30 })
const ev = { status: 'awarded', leveled_up: true, level_after: 3, level_title: 'Beginner', new_badges: [{ name: 'First Session', xp_reward: 100 }], completed_challenges: [{ title: 'Streak 3', xp_reward: 150 }], xp_earned: 190, breakdown: { base: 50, rep_xp: 40, perfect_session_xp: 100 } }
GD.case({ name: 'Toasts: all on', attr: 'level-up + 1 badge + 1 challenge, default settings', expected: '3 toasts', run: () => gamificationToasts(ev).map((t) => t.kind), pass: (v) => v.join() === 'level,badge,challenge' })
GD.case({ name: 'Toasts honour settings', attr: '{badge_unlocked:false, level_up:false}', expected: 'challenge only', run: () => gamificationToasts(ev, { badge_unlocked: false, level_up: false }).map((t) => t.kind), pass: (v) => v.join() === 'challenge' })
GD.case({ name: 'No toasts unless awarded', attr: "status 'pending'", expected: '[]', run: () => gamificationToasts({ ...ev, status: 'pending' }), pass: (v) => v.length === 0, show: (v) => JSON.stringify(v) })
GD.case({ name: 'Summary XP: awarded', attr: 'the 190 XP example', expected: '"+190 XP", "Base 50 + Reps ≥ 90% 40 + Perfect session 100"', run: () => summaryXp({ eligible: true, events: ev, syncState: 'synced' }), pass: (s) => s.headline === '+190 XP' && s.text === 'Base 50 + Reps ≥ 90% 40 + Perfect session 100', show: (s) => `${s.headline}; ${s.text}` })
GD.case({ name: 'Summary XP: offline', attr: "syncState 'pending'", expected: '"XP will be added when your session syncs"', run: () => summaryXp({ eligible: true, events: null, syncState: 'pending' }).text, pass: (v) => v === 'XP will be added when your session syncs' })
GD.case({ name: 'Summary XP: not eligible', attr: 'eligible false', expected: '"No XP: no valid reps this session"', run: () => summaryXp({ eligible: false }).text, pass: (v) => v === 'No XP: no valid reps this session' })
GD.case({ name: 'Summary XP: daily cap shown', attr: 'breakdown.capped true', expected: 'text ends "(daily XP cap reached)"', run: () => summaryXp({ eligible: true, events: { ...ev, breakdown: { ...ev.breakdown, capped: true } }, syncState: 'synced' }).text, pass: (v) => v.endsWith('(daily XP cap reached)') })
