// Shoulder press scenarios (added 2026-12-05), reported SEPARATELY from the original 249 in
// simulate-movements.mjs (those stay byte-identical). Same harness: synthetic trajectories
// (scripts/lib/exerciseSim.mjs) through the REAL calculateAllAngles(), movementValidator,
// movementMismatch, movementSession and the shipped classifier.
//
// Run: node --import ./scripts/esm-loader.mjs scripts/simulate-shoulder.mjs [--md out.md]

import { writeFileSync, readFileSync } from 'node:fs'
import { simulate } from './lib/exerciseSim.mjs'
import { createMovementValidator } from '../src/utils/movementValidator.js'
import { createMovementSession } from '../src/utils/movementSession.js'
import { _setModelForTesting, classifyExercise } from '../src/utils/exerciseClassifier.js'
import { createMismatchDetector } from '../src/utils/movementMismatch.js'
import { isVisibleExercise, VISIBLE_EXERCISES } from '../src/utils/exerciseCatalog.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const classify = (a) => (a ? classifyExercise(a) : null)

const PRESS = 'dumbbell_shoulder_press'
const VIEWS = [[0, 'front'], [45, '45°']]
// the other exercises the user can pick (posture analysis isn't a rep exercise)
const OTHERS = VISIBLE_EXERCISES.filter((e) => e !== PRESS && e !== 'posture_analysis')

/** Runs a session (validator + mismatch detector, as in simulate-movements.mjs). */
function session(ex, segments, opts = {}) {
  const frames = simulate(segments, opts)
  const v = createMovementValidator(ex, { widenDeg: opts.widenDeg ?? 0 })
  const d = createMismatchDetector(ex)
  const events = [], outs = [], mm = []
  for (const f of frames) {
    const o = f.angles ? v.onFrame(f.angles, f.visibility, f.t) : v.onNoPose(f.t)
    const m = d.onFrame(f.angles, f.visibility, f.t, o, classify(f.angles))
    events.push(...o.repEvents.map((e) => ({ ...e, mismatch: m.active || m.recoveredNow })))
    if (m.activatedNow) for (const e of events) if (e.endT >= m.evidenceStartT) e.mismatch = true
    outs.push({ o, m, label: f.label, t: f.t })
    mm.push(m)
  }
  events.push(...v.flush(frames.at(-1).t))
  const valid = events.filter((e) => e.valid && !e.mismatch)
  return { frames, events, outs, valid: valid.length, rejected: events.length - valid.length,
    reasons: events.filter((e) => !e.valid).map((e) => e.reason), anyMismatch: mm.some((m) => m.active),
    names: [...new Set(mm.filter((m) => m.active).map((m) => m.name))] }
}

const rows = []
const metric = { goodReps: 0, goodRejected: 0, faultReps: 0, faultRejected: 0, genuine: 0, genuineMismatch: 0, switchN: 0, switchHit: 0, switchNamed: 0 }
const add = (group, scenario, expect, got, pass) => rows.push({ group, scenario, expect, got, pass })

// ── A. good reps → all counted, no mismatch ─────────────────────────────────────────
for (const [yaw, view] of VIEWS) {
  const variants = [
    ['clean', [{ exercise: PRESS, reps: 5, restMs: 500 }], {}],
    ['slow (6 s reps)', [{ exercise: PRESS, reps: 3, repMs: 6000, restMs: 500 }], {}],
    ['fast (1 s reps)', [{ exercise: PRESS, reps: 5, repMs: 1000, restMs: 500 }], {}],
    ['pause at the top', [{ exercise: PRESS, reps: 3, holdBottomMs: 1500, restMs: 500 }], {}],
    ['pause at the shoulders', [{ exercise: PRESS, reps: 3, holdTopMs: 1500, restMs: 500 }], {}],
    ['mirrored camera', [{ exercise: PRESS, reps: 5, restMs: 500 }], { mirror: true }],
    ['low FPS (15)', [{ exercise: PRESS, reps: 5, restMs: 500 }], { fps: 15 }],
    ['very low FPS (12, +5° widening)', [{ exercise: PRESS, reps: 5, restMs: 500 }], { fps: 12, widenDeg: 5 }],
    ['noisy landmarks (±1 cm)', [{ exercise: PRESS, reps: 5, restMs: 500 }], { noise: 0.01 }],
    ['alternating arms (6 = 3 per arm)', [{ exercise: PRESS, arms: 'alternate', reps: 6, restMs: 500 }], {}],
    ['single arm (left)', [{ exercise: PRESS, arms: 'left', reps: 4, restMs: 500 }], {}],
    ['single arm (right)', [{ exercise: PRESS, arms: 'right', reps: 4, restMs: 500 }], {}],
  ]
  for (const [name, segs, opts] of variants) {
    const reps = segs.reduce((s, x) => s + x.reps, 0)
    const r = session(PRESS, segs, { yaw, ...opts })
    metric.goodReps += reps; metric.goodRejected += Math.max(0, reps - r.valid)
    metric.genuine++; if (r.anyMismatch) metric.genuineMismatch++
    add('A good reps', `${name}, ${view}`, `${reps} valid, no mismatch`,
      `${r.valid} valid, ${r.rejected} rejected${r.rejected ? ` (${[...new Set(r.reasons)]})` : ''}${r.anyMismatch ? ', MISMATCH' : ''}`,
      r.valid === reps && !r.anyMismatch)
  }
}

// ── B. side view → not judged: the camera hint, no reps ─────────────────────────────
{
  const r = session(PRESS, [{ exercise: PRESS, reps: 5, restMs: 500 }], { yaw: 90 })
  const msg = r.outs.map((x) => x.o.message).find((m) => /45°|side-on/.test(m ?? ''))
  add('B side view', 'clean reps filmed side-on', 'camera hint shown, 0 reps', `${r.events.length} reps, message: "${msg ?? '—'}"`, r.events.length === 0 && !!msg)
}

// ── C. faults → rejected with the right reason (or recorded, for advisory checks) ───
const FAULTS = [
  ['partial range (half reps after 2 full)', { depth: 0.55 }, ['partial_range']],
  ['elbows flaring out wide', { fault: 'elbow_flare' }, ['elbow_flare']],
  ['leaning back / back arch (advisory)', { fault: 'back_arch' }, ['back_arch'], 'back_arch'],
  ['shrugging (advisory)', { fault: 'shrug' }, ['shrug'], 'shrug'],
  ['driving with the legs (advisory)', { fault: 'leg_drive' }, ['body_swing'], 'knees_moving'],
]
for (const [yaw, view] of VIEWS) {
  for (const [name, seg, okReasons, advisory] of FAULTS) {
    const reps = 5
    const lead = seg.depth ? [{ exercise: PRESS, reps: 2, restMs: 300 }] : []
    const r0 = session(PRESS, [...lead, { exercise: PRESS, reps, restMs: 500, ...seg }], { yaw })
    const events = r0.events.slice(lead.length ? 2 : 0)
    const valid = events.filter((e) => e.valid && !e.mismatch).length
    const reasons = events.filter((e) => !e.valid).map((e) => e.reason)
    if (advisory) {
      const recorded = events.filter((e) => (!e.valid ? okReasons.includes(e.reason) : e.errors.some((k) => k.startsWith(advisory)))).length
      add('C faults', `${name}, ${view}`, `${advisory} recorded on every rep (advisory: cue + score, rep may count)`,
        `${valid} counted (${recorded}/${events.length} with ${advisory} recorded), ${events.length - valid} rejected${r0.anyMismatch ? ', MISMATCH' : ''}`,
        events.length >= reps * 0.8 && recorded === events.length)
      continue
    }
    const notCounted = reps - valid
    metric.faultReps += reps; metric.faultRejected += notCounted
    add('C faults', `${name}, ${view}`, `${okReasons.join('/')}, none counted`,
      `${valid} counted, ${events.length - valid} rejected (${[...new Set(reasons)].join(', ') || '—'})`,
      notCounted >= reps * 0.8 && reasons.some((x) => okReasons.includes(x)))
  }
}

// ── D. switching: press ↔ every other selectable exercise ───────────────────────────
const switchCase = (a, b) => {
  const r = session(a, [{ exercise: a, reps: 3 }, { exercise: b, reps: 4 }, { exercise: a, reps: 3 }])
  const switchT = r.frames.find((f) => f.label === b).t
  const backT = r.frames.findLast((f) => f.label === b).t
  const first = r.outs.find((x) => x.t >= switchT && x.m.active)
  const delay = first ? first.t - switchT : null
  const named = first ? r.outs.filter((x) => x.t >= switchT && x.t <= backT && x.m.active).at(-1)?.m.name : null
  const countedDuring = r.events.filter((e) => e.valid && !e.mismatch && e.endT > switchT + 300 && e.endT <= backT).length
  const cleared = !r.outs.at(-1).m.active
  const countedAfterBack = r.events.filter((e) => e.valid && !e.mismatch && e.endT > backT).length
  metric.switchN++
  if (delay != null && delay <= 4000) metric.switchHit++
  if (named === (isVisibleExercise(b) ? b : undefined)) metric.switchNamed++
  add('D switch & back', `${a} → ${b} → ${a}`, 'flag ≤ 4 s, none counted, clears on return',
    `${delay == null ? 'not flagged' : `flagged ${(delay / 1000).toFixed(1)} s`} as ${named ?? 'generic'}, ${countedDuring} counted during, ${cleared ? 'cleared' : 'NOT cleared'}, ${countedAfterBack} counted after return`,
    delay != null && delay <= 4000 && countedDuring <= 1 && cleared && countedAfterBack >= 2)
}
for (const b of OTHERS) switchCase(PRESS, b)
for (const a of OTHERS) switchCase(a, PRESS)

// ── E. no rep counts during a mismatch (real movementSession) ───────────────────────
for (const seg of [{ exercise: 'squat', reps: 4 }, { movement: 'arm_wave', reps: 4, repMs: 1500 }]) {
  const frames = simulate([{ exercise: PRESS, reps: 3, restMs: 300 }, seg])
  const s = createMovementSession(PRESS, { classify })
  const spans = []
  let countedWhileActive = 0
  for (const f of frames) {
    const fr = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    const mm = fr.mismatch
    if (mm?.activatedNow) spans.push([mm.evidenceStartT, Infinity])
    if (mm && !mm.active && spans.length && spans.at(-1)[1] === Infinity) spans.at(-1)[1] = f.t
    if (mm?.active) countedWhileActive += fr.newReps.filter((r) => r.valid).length
  }
  const reps = s.summary(frames.at(-1).t).reps
  const inSpan = reps.filter((r) => r.valid && spans.some(([a, b]) => r.end_t >= a && r.end_t <= b)).length
  add('E no reps during a mismatch', `${PRESS} → ${seg.exercise ?? seg.movement}`, 'flagged; 0 counted while active or since its evidence began',
    `${spans.length ? `${spans.length} episode(s)` : 'not flagged'}, ${countedWhileActive} counted while active, ${inSpan} counted in evidence/active span`,
    spans.length > 0 && countedWhileActive === 0 && inSpan === 0)
}

// ── F. moves that aren't a press → none counted ─────────────────────────────────────
for (const mv of ['front_raise', 'lateral_raise', 'leg_raise', 'jumping_jack', 'arm_wave', 'walk']) {
  const r = session(PRESS, [{ exercise: PRESS, reps: 2 }, { movement: mv, reps: 4, repMs: 1500 }])
  const counted = r.events.filter((e) => e.valid && !e.mismatch && e.endT > r.frames.find((f) => f.label === mv).t + 300).length
  add('F other movements', `${PRESS} + ${mv}`, 'none counted',
    `${r.anyMismatch ? `flagged as ${r.names.map((n) => n ?? 'generic').join('/')}` : 'not flagged'}, ${counted} counted`, counted === 0)
}

// ── G. standing / resting / camera adjust → no mismatch, no reps ────────────────────
for (const [mv, opts] of [['stand', {}], ['rest', {}], ['stand', { yaw: (t) => 25 * Math.sin(t / 900) }]]) {
  const r = session(PRESS, [{ movement: mv, reps: 3, repMs: 2500 }], opts)
  metric.genuine++; if (r.anyMismatch) metric.genuineMismatch++
  add('G not exercising', opts.yaw ? 'camera adjust' : mv, 'no mismatch, no reps', `${r.events.length} reps, ${r.anyMismatch ? 'MISMATCH' : 'no mismatch'}`,
    r.events.length === 0 && !r.anyMismatch)
}

// ── H. arms out of frame → paused, nothing green; leaves mid-set and comes back ─────
{
  const idx = [13, 14, 15, 16]
  const r = session(PRESS, [{ exercise: PRESS, reps: 4, vis: Object.fromEntries(idx.map((i) => [i, 0.1])) }])
  const green = r.outs.some((x) => idx.some((i) => ['ok', 'warn'].includes(x.o.jointStates[i])))
  const msg = r.outs.find((x) => x.o.status === 'missing')?.o.message
  add('H out of frame', 'arms cut off', 'paused + "move into frame", no reps, nothing green',
    `${r.events.length} reps, message: "${msg ?? '—'}", ${green ? 'GREEN shown' : 'no green'}`, r.events.length === 0 && !!msg && !green)
}
{
  const r = session(PRESS, [{ exercise: PRESS, reps: 6 }], { dropFrames: [[4200, 6600]] })
  add('H out of frame', 'leaves mid-set and returns', '≤ 6 reps, no phantom reps', `${r.valid} valid, ${r.rejected} rejected`, r.valid + r.rejected <= 6 && r.valid >= 3)
}

// ── report ──────────────────────────────────────────────────────────────────────────
const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : '—')
const passN = rows.filter((r) => r.pass).length
const summary = [
  ['False rejections on good-form reps (target ≤ 5%)', pct(metric.goodRejected, metric.goodReps), metric.goodRejected / metric.goodReps <= 0.05],
  ['Faulty reps not counted (target ≥ 80%)', pct(metric.faultRejected, metric.faultReps), metric.faultRejected / metric.faultReps >= 0.8],
  ['Switch detected within 4 s (target ≥ 90%)', `${pct(metric.switchHit, metric.switchN)} (${metric.switchHit}/${metric.switchN})`, metric.switchHit / metric.switchN >= 0.9],
  ['Switch named correctly', `${pct(metric.switchNamed, metric.switchN)} (${metric.switchNamed}/${metric.switchN})`, true],
  ['False mismatch on genuine sessions (target ≤ 2%)', `${pct(metric.genuineMismatch, metric.genuine)} (${metric.genuineMismatch}/${metric.genuine})`, metric.genuineMismatch / metric.genuine <= 0.02],
]
console.log('\nSHOULDER PRESS (synthetic scenarios, separate from the 249)')
for (const [k, v, ok] of summary) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${k}: ${v}`)
console.log(`\nPress scenarios: ${passN}/${rows.length} pass`)
for (const r of rows.filter((x) => !x.pass)) console.log(`  FAIL  [${r.group}] ${r.scenario}: expected ${r.expect} — got ${r.got}`)
if (process.argv.includes('--all')) for (const r of rows) console.log(`  ${r.pass ? 'ok  ' : 'FAIL'}  [${r.group}] ${r.scenario}: ${r.got}`)

const mdIdx = process.argv.indexOf('--md')
if (mdIdx > 0) {
  const lines = ['| Metric | Result | Target met |', '|---|---|---|', ...summary.map(([k, v, ok]) => `| ${k} | ${v} | ${ok ? 'yes' : 'no'} |`), '',
    `Press scenario checks passed: **${passN}/${rows.length}**`, '', '| Group | Scenario | Expected | Got | Pass |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.group} | ${r.scenario} | ${r.expect} | ${r.got} | ${r.pass ? '✓' : '✗'} |`)]
  writeFileSync(process.argv[mdIdx + 1], lines.join('\n') + '\n')
  console.log(`\nwrote ${process.argv[mdIdx + 1]}`)
}
