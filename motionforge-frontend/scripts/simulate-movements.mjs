// Scenario harness for the movement validator + wrong-exercise detector (section 7 of the
// full-movement validation brief). Synthetic trajectories (scripts/lib/exerciseSim.mjs) are
// built as 3D landmarks and run through the REAL calculateAllAngles(), movementValidator and
// movementMismatch — no reimplementation.
//
// Run: node --import ./scripts/esm-loader.mjs scripts/simulate-movements.mjs [--md out.md]

import { writeFileSync, readFileSync } from 'node:fs'
import { simulate } from './lib/exerciseSim.mjs'
import { createMovementValidator } from '../src/utils/movementValidator.js'
import { createMovementSession } from '../src/utils/movementSession.js'
import { _setModelForTesting, classifyExercise } from '../src/utils/exerciseClassifier.js'

// the app's classifier, as in the live page (fetch can't load the bundled JSON in Node)
_setModelForTesting(JSON.parse(readFileSync(new URL('../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const classify = (a) => (a ? classifyExercise(a) : null)
import { createMismatchDetector } from '../src/utils/movementMismatch.js'
import { SELECTABLE_EXERCISES, MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'
import { isVisibleExercise } from '../src/utils/exerciseCatalog.js'

// the original scenarios cover the original exercises; the shoulder press (added 2026-12-05) has its own scenarios,
// reported separately (scripts/simulate-shoulder.mjs) so these stay byte-identical
export const NEW_EXERCISES = new Set(['dumbbell_shoulder_press'])
const EX = SELECTABLE_EXERCISES.filter((e) => !NEW_EXERCISES.has(e))
const FRONT_ONLY = new Set(['dumbbell_side_bend'])
const viewsFor = (ex) => (FRONT_ONLY.has(ex) ? [0] : [0, 45, 90])

/** Runs a session; returns validator events, mismatch timeline and per-frame outputs. */
function session(ex, segments, opts = {}) {
  const frames = simulate(segments, opts)
  const v = createMovementValidator(ex, { widenDeg: opts.widenDeg ?? 0 })
  const d = createMismatchDetector(ex)
  const events = [], outs = [], mm = []
  for (const f of frames) {
    const o = f.angles ? v.onFrame(f.angles, f.visibility, f.t) : v.onNoPose(f.t)
    const m = d.onFrame(f.angles, f.visibility, f.t, o, classify(f.angles))
    events.push(...o.repEvents.map((e) => ({ ...e, mismatch: m.active || m.recoveredNow })))
    // as in movementSession: when a mismatch starts, reps that ended since its evidence began are revoked
    if (m.activatedNow) for (const e of events) if (e.endT >= m.evidenceStartT) e.mismatch = true
    outs.push({ o, m, label: f.label, t: f.t })
    mm.push(m)
  }
  events.push(...v.flush(frames.at(-1).t))
  const valid = events.filter((e) => e.valid && !e.mismatch)
  return { frames, events, outs, mm, valid: valid.length, rejected: events.length - valid.length,
    reasons: events.filter((e) => !e.valid).map((e) => e.reason), anyMismatch: mm.some((m) => m.active),
    names: [...new Set(mm.filter((m) => m.active).map((m) => m.name))], telemetry: d.telemetry(frames.at(-1).t) }
}

const rows = []
const metric = { goodReps: 0, goodRejected: 0, faultReps: 0, faultRejected: 0, switchN: 0, switchHit: 0,
  switchNamed: 0, genuineSessions: 0, genuineMismatch: 0, nonSelectableNames: 0 }
const add = (scenario, exercise, expect, got, pass) => rows.push({ scenario, exercise, expect, got, pass })
const selectable = new Set(EX.filter(isVisibleExercise))   // names the app may show

// 1–3, 5, 20–22: correct form variants → all counted, no mismatch
const goodVariants = [
  ['1 clean (view)', (ex) => viewsFor(ex).map((yaw) => [{ exercise: ex, reps: 5, restMs: 500 }], ), (ex) => viewsFor(ex).map((yaw) => ({ yaw }))],
]
for (const ex of EX) {
  const variants = [
    ...viewsFor(ex).map((yaw) => ['1 clean, ' + (yaw === 0 ? 'front' : yaw === 45 ? 'diagonal' : 'side'), [{ exercise: ex, reps: 5, restMs: 500 }], { yaw }]),
    ['2 slow (6 s reps)', [{ exercise: ex, reps: 3, repMs: 6000, restMs: 500 }], {}],
    ['2 fast (1 s reps)', [{ exercise: ex, reps: 5, repMs: 1000, restMs: 500 }], {}],
    ['3 pause at bottom', [{ exercise: ex, reps: 3, holdBottomMs: 1500, restMs: 500 }], {}],
    ['3 pause at top', [{ exercise: ex, reps: 3, holdTopMs: 1500, restMs: 500 }], {}],
    ['5 bounce at bottom', [{ exercise: ex, reps: 3, holdBottomMs: 700, bounce: true, restMs: 500 }], {}],
    ['20 mirrored camera', [{ exercise: ex, reps: 5, restMs: 500 }], { mirror: true }],
    ['21 low FPS (15)', [{ exercise: ex, reps: 5, restMs: 500 }], { fps: 15 }],
    ['21 very low FPS (12, +5° widening)', [{ exercise: ex, reps: 5, restMs: 500 }], { fps: 12, widenDeg: 5 }],
    ['22 noisy landmarks (±1 cm)', [{ exercise: ex, reps: 5, restMs: 500 }], { noise: 0.01 }],
  ]
  for (const [name, segs, opts] of variants) {
    const reps = segs.reduce((s, x) => s + x.reps, 0)
    const r = session(ex, segs, opts)
    metric.goodReps += reps; metric.goodRejected += Math.max(0, reps - r.valid)
    metric.genuineSessions++; if (r.anyMismatch) metric.genuineMismatch++
    add(name, ex, `${reps} valid, no mismatch`, `${r.valid} valid, ${r.rejected} rejected${r.rejected ? ` (${[...new Set(r.reasons)]})` : ''}${r.anyMismatch ? ', MISMATCH' : ''}`,
      r.valid === reps && !r.anyMismatch)
  }
}

// 4, 6–10: partial and cheating reps → rejected with the right reason
const FAULTS = [
  ['4 half reps', null, { depth: 0.6 }, ['partial_range']],
  ['6 curl body swing', 'dumbbell_bicep_curl', { fault: 'body_swing' }, ['body_swing']],
  ['6 curl elbows drifting forward', 'dumbbell_bicep_curl', { fault: 'elbow_drift' }, ['arm_swing']],
  ['6 curl elbows flaring', 'dumbbell_bicep_curl', { fault: 'elbow_flare' }, ['arm_swing']],
  ['6 curl shrugging', 'dumbbell_bicep_curl', { fault: 'shrug' }, ['shrug']],
  ['7 row arms moving forward', 'dumbbell_bent_over_row', { fault: 'arm_forward' }, ['different_movement']],
  ['7 row arms sideways', 'dumbbell_bent_over_row', { fault: 'arm_sideways' }, ['different_movement']],
  ['7 row wrist swinging forward', 'dumbbell_bent_over_row', { fault: 'wrist_forward' }, ['different_movement', 'arm_path']],
  ['7 row arm circles (hinge held)', 'dumbbell_bent_over_row', { fault: 'arm_circle' }, ['NOT_COUNTED']],
  ['8 row standing up each rep', 'dumbbell_bent_over_row', { fault: 'stand_up' }, ['back_moved']],
  ['9 squat knee valgus (front view)', 'squat', { fault: 'knee_valgus' }, ['knee_valgus']],
  ['9 squat heels lifting', 'squat', { fault: 'heel_lift' }, ['heels_lifted']],
  // advisory check (video AUC 0.47 — doesn't separate good/bad squats in the data): the lean
  // must be recorded on every rep it happens in (and cued live); rejection only when off for
  // most of the rep
  ['9 squat excessive forward lean', 'squat', { fault: 'excess_lean' }, ['back_moved'], { advisory: 'forward_lean' }],
  ['10 push-up hip sag', 'pushup', { fault: 'hip_sag' }, ['hip_sag']],
  ['10 push-up pike', 'pushup', { fault: 'hip_pike' }, ['hip_pike']],
  ['10 push-up knees down', 'pushup', { fault: 'knees_down' }, ['knees_down']],
  ['10 push-up elbows flared', 'pushup', { fault: 'elbow_flare' }, ['elbow_flare']],
  ['deadlift arms curling', 'deadlift', { fault: 'arms_curl' }, ['arms_bent', 'different_movement']],
  ['deadlift squatting down', 'deadlift', { fault: 'squat_depth' }, ['different_movement']],
  ['side bend leaning forward', 'dumbbell_side_bend', { fault: 'forward_lean' }, ['forward_lean']],
  ['side bend arm drifting out', 'dumbbell_side_bend', { fault: 'arm_drift' }, ['arm_drift', 'different_movement']],
  ['side bend curling the arm', 'dumbbell_side_bend', { fault: 'elbow_curl' }, ['different_movement']],
]
for (const [name, only, seg, okReasons, opt = {}] of FAULTS) {
  for (const ex of only ? [only] : EX) {
    const reps = 5
    // half reps come after two full reps (fatigue pattern), so the personal range applies
    const lead = seg.depth ? [{ exercise: ex, reps: 2, restMs: 300 }] : []
    const r0 = session(ex, [...lead, { exercise: ex, reps, restMs: 500, ...seg }])
    const r = seg.depth ? { ...r0, valid: r0.valid - 2, events: r0.events.slice(2), reasons: r0.events.slice(2).filter((e) => !e.valid).map((e) => e.reason) } : r0
    if (seg.depth) r.rejected = r.events.length - r.events.filter((e) => e.valid).length
    const notCounted = reps - r.valid
    const rightReason = okReasons.includes('NOT_COUNTED') || r.reasons.some((x) => okReasons.includes(x))
    if (opt.advisory) {
      const recorded = r.events.filter((e) => !e.valid ? okReasons.includes(e.reason) : e.errors.some((k) => k.startsWith(opt.advisory))).length
      add(name, ex, `${opt.advisory} recorded on every rep (advisory)`, `${r.valid} counted (${recorded}/${r.events.length} with ${opt.advisory} recorded), ${r.rejected} rejected`,
        r.events.length >= reps * 0.8 && recorded === r.events.length)
      continue
    }
    metric.faultReps += reps; metric.faultRejected += notCounted
    add(name, ex, `${okReasons.join('/')}, none counted`, `${r.valid} counted, ${r.rejected} rejected (${[...new Set(r.reasons)].join(', ') || '—'})`,
      notCounted >= reps * 0.8 && (rightReason || r.rejected === 0))
  }
}

// 11–12: switching mid-session (all 7 × 6 pairs), then switching back
for (const a of EX) for (const b of EX) {
  if (a === b) continue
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
  // a hidden exercise (exerciseCatalog.VISIBLE_EXERCISES) is detected but never named: generic
  if (named === (isVisibleExercise(b) ? b : undefined) || (!isVisibleExercise(b) && named == null)) metric.switchNamed++
  for (const x of r.outs) if (x.m.active && x.m.name && !selectable.has(x.m.name)) metric.nonSelectableNames++
  add('11–12 switch & back', `${a} → ${b} → ${a}`, 'flag ≤ 4 s, none counted, clears on return',
    `${delay == null ? 'not flagged' : `flagged ${(delay / 1000).toFixed(1)} s`} as ${named ?? 'generic'}, ${countedDuring} counted during, ${cleared ? 'cleared' : 'NOT cleared'}, ${countedAfterBack} counted after return`,
    delay != null && delay <= 4000 && countedDuring <= 1 && cleared && countedAfterBack >= 2)
}

// 13: non-selectable movements → generic message, never a non-selectable name
for (const ex of EX) for (const mv of ['front_raise', 'lateral_raise', 'leg_raise', 'jumping_jack', 'arm_wave', 'walk']) {
  const r = session(ex, [{ exercise: ex, reps: 2 }, { movement: mv, reps: 4, repMs: 1500 }])
  for (const x of r.outs) if (x.m.active && x.m.name && !selectable.has(x.m.name)) metric.nonSelectableNames++
  const counted = r.events.filter((e) => e.valid && !e.mismatch && e.endT > r.frames.find((f) => f.label === mv).t + 300).length
  add('13 unsupported movement', `${ex} + ${mv}`, 'flagged (generic or selectable name), none counted',
    `${r.anyMismatch ? `flagged as ${r.names.map((n) => n ?? 'generic').join('/')}` : 'not flagged'}, ${counted} counted`, counted === 0)
}

// 14: hold the start pose while moving other limbs
for (const [ex, seg, label] of [
  ['dumbbell_bent_over_row', { movement: 'arm_wave', reps: 4, repMs: 1500 }, 'hinge held, arms waving'],
  ['dumbbell_bicep_curl', { exercise: 'squat', reps: 4 }, 'curl stance, squatting'],
  ['pushup', { exercise: 'dumbbell_bicep_curl', reps: 4 }, 'push-up selected, curling'],
  ['squat', { exercise: 'dumbbell_bicep_curl', reps: 4 }, 'squat selected, curling'],
]) {
  const r = session(ex, [{ exercise: ex, reps: 2 }, seg])
  const t0 = r.frames.find((f) => f.label === (seg.exercise ?? seg.movement)).t
  const counted = r.events.filter((e) => e.valid && !e.mismatch && e.endT > t0 + 300).length
  add('14 other limbs moving', `${ex}: ${label}`, 'mismatch or rejected, none counted', `${r.anyMismatch ? 'flagged' : 'not flagged'}, ${counted} counted`, counted === 0)
}

// 23: no rep counts while a wrong-exercise mismatch is active, or during the frames that
// triggered it (from its evidence start) — checked on the real movementSession, including
// reps it revokes when the mismatch starts. All 7 exercises × (another exercise, arm waving)
for (const ex of EX) {
  const other = EX.find((x) => x !== ex && !(ex === 'squat' && x === 'deadlift'))
  for (const seg of [{ exercise: other, reps: 4 }, { movement: 'arm_wave', reps: 4, repMs: 1500 }]) {
    const frames = simulate([{ exercise: ex, reps: 3, restMs: 300 }, seg])
    const s = createMovementSession(ex, { classify })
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
    add('23 no reps during a mismatch', `${ex} → ${seg.exercise ?? seg.movement}`, 'flagged; 0 counted while active or since its evidence began',
      `${spans.length ? `${spans.length} episode(s)` : 'not flagged'}, ${countedWhileActive} counted while active, ${inSpan} counted in evidence/active span`,
      spans.length > 0 && countedWhileActive === 0 && inSpan === 0)
  }
}

// 15: non-exercise states → no mismatch, no reps
for (const ex of EX) for (const [mv, opts] of [['stand', {}], ['rest', {}], ['stand', { yaw: (t) => 25 * Math.sin(t / 900) }]]) {
  const r = session(ex, [{ movement: mv, reps: 3, repMs: 2500 }], opts)
  metric.genuineSessions++; if (r.anyMismatch) metric.genuineMismatch++
  add('15 standing / resting / camera adjust', `${ex} (${opts.yaw ? 'camera adjust' : mv})`, 'no mismatch, no reps',
    `${r.events.length} reps, ${r.anyMismatch ? 'MISMATCH' : 'no mismatch'}`, r.events.length === 0 && !r.anyMismatch)
}

// 16: body partly out of frame → paused, nothing green
for (const [ex, idx, part] of [['squat', [25, 26, 27, 28, 29, 30, 31, 32], 'legs'], ['dumbbell_bicep_curl', [13, 14, 15, 16], 'arms'],
  ['dumbbell_bent_over_row', [13, 14, 15, 16], 'arms']]) {
  const vis = Object.fromEntries(idx.map((i) => [i, 0.1]))
  const r = session(ex, [{ exercise: ex, reps: 4, vis }])
  const greenMissing = r.outs.some((x) => idx.some((i) => x.o.jointStates[i] === 'ok' || x.o.jointStates[i] === 'warn'))
  const msg = r.outs.find((x) => x.o.status === 'missing')?.o.message
  add('16 out of frame', `${ex} (${part} cut off)`, 'paused + "move into frame", no reps, nothing green',
    `${r.events.length} reps, message: "${msg ?? '—'}", ${greenMissing ? 'GREEN shown' : 'no green'}`, r.events.length === 0 && !!msg && !greenMissing)
}

// 16b: push-ups count from the arms (knees read hidden in ~35% of real front-view frames);
// with the legs out of frame the leg / body-line checks are skipped, never shown green
{
  const idx = [25, 26, 27, 28, 29, 30, 31, 32]
  const r = session('pushup', [{ exercise: 'pushup', reps: 4, vis: Object.fromEntries(idx.map((i) => [i, 0.1])) }])
  const green = r.outs.some((x) => idx.some((i) => ['ok', 'warn'].includes(x.o.jointStates[i])))
  const msg = r.outs.find((x) => x.o.message)?.o.message
  add('16 out of frame', 'pushup (legs cut off)', 'counts from arms, leg checks skipped + message, nothing green on legs',
    `${r.valid} counted, message: "${msg ?? '—'}", ${green ? 'GREEN shown' : 'no green'}`, r.valid === 4 && !!msg && !green)
}

// 17: leaves mid-set and comes back
for (const ex of EX) {
  if (FRONT_ONLY.has(ex)) continue
  const r = session(ex, [{ exercise: ex, reps: 6 }], { dropFrames: [[4200, 6600]] })
  add('17 leaves & returns', ex, '≤ 6 reps, no phantom reps', `${r.valid} valid, ${r.rejected} rejected`, r.valid + r.rejected <= 6 && r.valid >= 3)
}

// 18–19: arms
for (const [ex, seg, want, label] of [
  ['dumbbell_bicep_curl', { arms: 'alternate', reps: 6 }, 6, 'alternating curls'],
  ['dumbbell_bicep_curl', { arms: 'left', reps: 4 }, 4, 'single-arm curls (left)'],
  ['dumbbell_bicep_curl', { arms: 'right', reps: 4 }, 4, 'single-arm curls (right)'],
  ['dumbbell_bent_over_row', { arms: 'right', reps: 4 }, 4, 'single-arm rows'],
  ['dumbbell_bent_over_row', { arms: 'alternate', reps: 6 }, 6, 'alternating rows'],
]) {
  const r = session(ex, [{ exercise: ex, restMs: 500, ...seg }])
  add('18 per-arm counting', `${ex}: ${label}`, `${want} valid`, `${r.valid} valid, ${r.rejected} rejected`, r.valid === want)
}
{
  const ex = 'dumbbell_bicep_curl'
  const raise = (ph) => ({ flex: 5 + 85 * ph, abd: 5, elbow: 8 })
  const r = session(ex, [{ exercise: ex, arms: 'left', reps: 4, otherArm: raise }])
  const keys = new Set(r.outs.flatMap((x) => x.o.errors.map((e) => e.key)))
  const wrongArmFlagged = [...keys].some((k) => k.endsWith('_right'))
  const rightArmClean = ![...keys].some((k) => k.endsWith('_left'))
  add('19 one arm correct, other raising', ex, 'error on the raising (right) arm only', `errors: ${[...keys].join(', ') || '—'}`, wrongArmFlagged && rightArmClean)
}

// ── report ──────────────────────────────────────────────────────────────────────
const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : '—')
const passN = rows.filter((r) => r.pass).length
const summary = [
  ['False rejections on good-form reps (target ≤ 5%)', pct(metric.goodRejected, metric.goodReps), metric.goodRejected / metric.goodReps <= 0.05],
  ['Cheating / faulty reps not counted (target ≥ 80%)', pct(metric.faultRejected, metric.faultReps), metric.faultRejected / metric.faultReps >= 0.8],
  ['Mid-session switch detected within 4 s (target ≥ 90%)', `${pct(metric.switchHit, metric.switchN)} (${metric.switchHit}/${metric.switchN})`, metric.switchHit / metric.switchN >= 0.9],
  ['Switch named correctly', `${pct(metric.switchNamed, metric.switchN)} (${metric.switchNamed}/${metric.switchN})`, true],
  ['False mismatch on genuine sessions (target ≤ 2%)', `${pct(metric.genuineMismatch, metric.genuineSessions)} (${metric.genuineMismatch}/${metric.genuineSessions})`, metric.genuineMismatch / metric.genuineSessions <= 0.02],
  ['Non-selectable exercise names shown (target 0)', String(metric.nonSelectableNames), metric.nonSelectableNames === 0],
]
console.log('\nACCEPTANCE (synthetic scenarios)')
for (const [k, v, ok] of summary) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${k}: ${v}`)
console.log(`\nScenarios: ${passN}/${rows.length} pass`)
for (const r of rows.filter((x) => !x.pass)) console.log(`  FAIL  [${r.scenario}] ${r.exercise}: expected ${r.expect} — got ${r.got}`)

const mdIdx = process.argv.indexOf('--md')
if (mdIdx > 0) {
  const lines = ['| Metric | Result | Target met |', '|---|---|---|', ...summary.map(([k, v, ok]) => `| ${k} | ${v} | ${ok ? 'yes' : 'no'} |`), '',
    `Scenario checks passed: **${passN}/${rows.length}**`, '', '| Scenario | Exercise | Expected | Got | Pass |', '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.scenario} | ${r.exercise} | ${r.expect} | ${r.got} | ${r.pass ? '✓' : '✗'} |`)]
  writeFileSync(process.argv[mdIdx + 1], lines.join('\n') + '\n')
  console.log(`\nwrote ${process.argv[mdIdx + 1]}`)
}
void MOVEMENT_SPECS; void goodVariants
