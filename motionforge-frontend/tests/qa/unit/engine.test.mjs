// Part A (5.1) — workout engine logic on SYNTHETIC pose sequences (scripts/lib/exerciseSim.mjs:
// parametric trajectories → landmarks → the real calculateAllAngles()). No camera, no video.
//  • angle boundaries: the simulator depth is tuned until the MEASURED angle sits at the spec
//    threshold −10 / −5 / −1 / 0 / +1 / +5 / +10°; Expected = the spec rule applied to that
//    measured value, Actual = what the validator decided
//  • validator scenarios: clean reps, partial reps, faults, posture / attempt gates, views,
//    low fps, lost frames, error attribution
//  • wrong-exercise detector gates
// Real-camera accuracy (detection rate, camera angles) is deferred to the next phase.
import { qaTable, fmt } from '../harness.mjs'
import { simulate, runValidator } from '../../../scripts/lib/exerciseSim.mjs'
import { createMovementValidator } from '../../../src/utils/movementValidator.js'
import { createMismatchDetector } from '../../../src/utils/movementMismatch.js'
import { MOVEMENT_SPECS } from '../../../src/utils/movementSpecs.js'

const F = import.meta.url
const OFFSETS = [-10, -5, -1, 0, 1, 5, 10]
const SEG = { reps: 1, holdBottomMs: 400, holdTopMs: 600, restMs: 600 }   // a held bottom: the judged value settles on the real one

const framesAt = (ex, depth, yaw) => simulate([{ exercise: ex, depth, ...SEG }], { yaw })
const rawExtreme = (frames, field, dir) => {
  const v = frames.filter((f) => f.angles).map((f) => f.angles[field]).filter((x) => typeof x === 'number')
  return dir === 'decrease' ? Math.min(...v) : Math.max(...v)
}
/** depth (0–1) whose measured value is `target` (monotonic bisection; returns the closest found). */
function solveDepth(measure, target, increasing) {
  let lo = 0.05, hi = 1.2, best = null
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    const m = measure(mid)
    if (m == null || !Number.isFinite(m)) { lo = mid; continue }
    if (!best || Math.abs(m - target) < Math.abs(best.m - target)) best = { depth: mid, m }
    if (Math.abs(m - target) < 0.01) break
    const tooFar = increasing ? m > target : m < target      // past the target in the depth direction
    if (tooFar) hi = mid; else lo = mid
  }
  return best
}
const r1 = (x) => Math.round(x * 10) / 10
const r2 = (x) => Math.round(x * 100) / 100

// ── (a) working end of the rep: mover angle vs spec.mover.end ───────────────────────────
const NAMES = { squat: 'Squat', pushup: 'Push-up', dumbbell_bicep_curl: 'Bicep curl', dumbbell_bent_over_row: 'Bent-over row', dumbbell_side_bend: 'Side bend' }
const END_CFG = [
  { ex: 'squat', field: 'avgKneeAngle', label: 'knee angle', yaw: 90 },
  { ex: 'pushup', field: 'avgElbowAngle', label: 'elbow angle', yaw: 90 },
  { ex: 'dumbbell_bicep_curl', field: 'leftElbowAngle', label: 'elbow angle', yaw: 90 },
  { ex: 'dumbbell_bent_over_row', field: 'leftElbowAngle', label: 'elbow angle', yaw: 90 },
  { ex: 'dumbbell_side_bend', field: 'trunkSideBendDeg', label: 'side-bend angle', yaw: 0 },
]
for (const c of END_CFG) {
  const m = MOVEMENT_SPECS[c.ex].mover
  const dec = m.direction === 'decrease'
  const view = c.yaw === 90 ? 'side' : 'front'
  const T = qaTable(F, `UF-bound-end-${c.ex}`, {
    level: 'unit', unit: 'createMovementValidator', file: 'src/utils/movementValidator.js',
    title: `createMovementValidator('${c.ex}') ${NAMES[c.ex]} working-end boundary (${c.label} ${dec ? '≤' : '≥'} ${m.end}°)`,
    objective: `To verify that a ${NAMES[c.ex].toLowerCase()} rep reaches its working end exactly when the measured ${c.label} is ${dec ? 'at or below' : 'at or above'} ${m.end}° (spec mover.end), tested at −10, −5, −1, 0, +1, +5 and +10° around it (${view} view, synthetic pose).`,
  })
  for (const o of OFFSETS) {
    const target = m.end + o
    T.case({
      name: `${c.label} = ${m.end}° ${o >= 0 ? '+' : '−'} ${Math.abs(o)}°`,
      attr: `target ${target}°, ${view} view, 30 fps`,
      expected: `end ${dec ? (target <= m.end ? 'reached' : 'not reached') : (target >= m.end ? 'reached' : 'not reached')}`,
      run: () => {
        const sol = solveDepth((d) => rawExtreme(framesAt(c.ex, d, c.yaw), c.field, m.direction), target, !dec)
        const frames = framesAt(c.ex, sol.depth, c.yaw)
        const r = runValidator(createMovementValidator(c.ex), frames)
        const e = r.events[0]
        const measured = r2(sol.m)
        return { measured, want: dec ? sol.m <= m.end : sol.m >= m.end, reached: !!e?.reachedEnd, ev: e ? (e.valid ? 'counted' : `rejected ${e.reasons.join(',')}`) : 'no rep event (below the start band)' }
      },
      pass: (v) => v.reached === v.want,
      show: (v) => `measured ${v.measured}° → end ${v.reached ? 'reached' : 'not reached'} (${v.ev})`,
    })
  }
}

// ── (b) counted / rejected boundary (the rule that decides the rep, first rep of a session) ─
//   squat:     hip depth reach_below 102° side view (+ knee end 110°, hip drop ≥ 40°)
//   curl / row / side bend: personal range — a rep covers fraction × the dataset median range
//              for the view until 3 full reps exist (curl 0.7 × 76 side, row 0.7 × 39 front,
//              side bend 0.55 × 14)
const COUNT_CFG = [
  { ex: 'squat', yaw: 90, view: 'side', kind: 'hip' },
  { ex: 'dumbbell_bicep_curl', yaw: 90, view: 'side', kind: 'rom' },
  { ex: 'dumbbell_bent_over_row', yaw: 0, view: 'front', kind: 'rom' },
  { ex: 'dumbbell_side_bend', yaw: 0, view: 'front', kind: 'rom' },
]
for (const c of COUNT_CFG) {
  const spec = MOVEMENT_SPECS[c.ex]
  const m = spec.mover
  const dec = m.direction === 'decrease'
  if (c.kind === 'hip') {
    const reach = spec.travel.find((t) => t.mode === 'reach_below')
    const lim = reach.byView[c.view]
    const drop = spec.travel.find((t) => t.mode === 'decrease').value
    const T = qaTable(F, `UF-bound-count-${c.ex}`, {
      level: 'unit', unit: 'createMovementValidator', file: 'src/utils/movementValidator.js',
      title: `createMovementValidator('squat') squat counted boundary (hip angle ≤ ${lim}°, side view)`,
      objective: `To verify that a squat is counted only when the hips get to ${lim}° or lower (side view, spec travel reach_below) with the knees at ≤ ${m.end}° and a hip drop ≥ ${drop}°, tested at −10 … +10° around ${lim}°.`,
    })
    for (const o of OFFSETS) {
      const target = lim + o
      T.case({
        name: `hip angle = ${lim}° ${o >= 0 ? '+' : '−'} ${Math.abs(o)}°`,
        attr: `target hip ${target}°, side view`,
        expected: target <= lim ? 'counted (if knee ≤ 110° and hip drop ≥ 40°)' : 'rejected: partial_range',
        run: () => {
          const sol = solveDepth((d) => rawExtreme(framesAt('squat', d, c.yaw), 'avgHipAngle', 'decrease'), target, false)
          const frames = framesAt('squat', sol.depth, c.yaw)
          const knee = rawExtreme(frames, 'avgKneeAngle', 'decrease')
          const hipDrop = rawExtreme(frames, 'avgHipAngle', 'increase') - sol.m
          const want = sol.m <= lim && knee <= m.end && hipDrop >= drop
          const e = runValidator(createMovementValidator('squat'), frames).events[0]
          return { hip: r2(sol.m), knee: r1(knee), hipDrop: r1(hipDrop), want, valid: !!e?.valid, why: e ? e.reasons.join(',') : 'no rep event' }
        },
        pass: (v) => v.valid === v.want,
        show: (v) => `hip ${v.hip}°, knee ${v.knee}°, drop ${v.hipDrop}° → ${v.valid ? 'counted' : `rejected ${v.why}`}`,
      })
    }
    continue
  }
  const pr = spec.personalRange
  const typical = typeof pr.defaultRom === 'number' ? pr.defaultRom : pr.defaultRom[c.view]
  const need = Math.max(m.minRom, pr.fraction * typical)
  const T = qaTable(F, `UF-bound-count-${c.ex}`, {
    level: 'unit', unit: 'createMovementValidator', file: 'src/utils/movementValidator.js',
    title: `createMovementValidator('${c.ex}') ${NAMES[c.ex]} counted boundary (range ≥ ${r1(need)}°, ${c.view} view)`,
    objective: `To verify that a first ${NAMES[c.ex].toLowerCase()} rep is counted only when its range of motion from the start pose is at least ${r1(need)}° (personal range ${pr.fraction} × dataset median ${typical}° for the ${c.view} view, and ≥ minRom ${m.minRom}°) and the working end is reached, tested at −10 … +10° around it.`,
  })
  const romOf = (e) => (e ? Math.abs(e.peak - e.startValue) : null)
  const runAt = (d) => runValidator(createMovementValidator(c.ex), framesAt(c.ex, d, c.yaw)).events[0]
  for (const o of OFFSETS) {
    const target = need + o
    T.case({
      name: `range = ${r1(need)}° ${o >= 0 ? '+' : '−'} ${Math.abs(o)}°`,
      attr: `target range ${r1(target)}°, ${c.view} view`,
      expected: target >= need ? 'counted (if end reached)' : 'rejected: partial_range',
      run: () => {
        const sol = solveDepth((d) => romOf(runAt(d)), target, true)
        const e = runAt(sol.depth)
        const rom = romOf(e)
        const want = rom != null && rom >= need && e.reachedEnd
        return { start: e?.startValue, peak: e?.peak, rom: rom == null ? null : r1(rom), end: e?.reachedEnd, want, valid: !!e?.valid, why: e ? e.reasons.join(',') : 'no rep event' }
      },
      pass: (v) => v.valid === v.want,
      show: (v) => `start ${fmt(v.start)}°, turnaround ${fmt(v.peak)}°, range ${fmt(v.rom)}°, end ${v.end ? 'reached' : 'not reached'} → ${v.valid ? 'counted' : `rejected ${v.why}`}`,
    })
  }
}

// ── validator scenarios ──────────────────────────────────────────────────────────────────
const VS = qaTable(F, 'UF-validator', {
  level: 'unit', unit: 'createMovementValidator', file: 'src/utils/movementValidator.js',
  title: 'createMovementValidator() rep validation scenarios (synthetic sequences)',
  objective: 'To verify that clean reps are counted, partial reps and form faults are rejected with the right reason, non-attempts are not logged, views the exercise cannot be judged from pause counting, and low frame rate / lost frames behave as specified.',
})
const run = (ex, segs, opts = {}) => runValidator(createMovementValidator(ex), simulate(segs, opts))
const summary = (r) => `${r.valid} counted, ${r.rejected} rejected${r.rejected ? ` (${Object.entries(r.reasons).map(([k, n]) => `${k}×${n}`).join(', ')})` : ''}`
const sc = (name, attr, expected, fn, pass) => VS.case({ name, attr, expected, run: fn, pass, show: summary })
const VIEWS = { squat: [90, 45, 0], pushup: [90, 45], dumbbell_bicep_curl: [90, 45, 0], dumbbell_bent_over_row: [90, 45, 0], dumbbell_side_bend: [0] }
const VNAME = { 90: 'side', 45: 'diagonal', 0: 'front' }
for (const [ex, yaws] of Object.entries(VIEWS)) for (const yaw of yaws) {
  sc(`${NAMES[ex]}: 5 clean reps, ${VNAME[yaw]} view`, `${ex}, 5 reps, yaw ${yaw}°`, '5 counted, 0 rejected', () => run(ex, [{ exercise: ex, reps: 5, restMs: 400 }], { yaw }), (r) => r.valid === 5 && r.rejected === 0)
}
// half depth 0.45; side bend 0.6 (peak 12°: past the end band, range below its personal range —
// at 0.45 its peak of 9° leaves the start band for < 500 ms, a twitch: see the next case)
for (const ex of Object.keys(VIEWS)) {
  const yaw = VIEWS[ex][0]
  const half = ex === 'dumbbell_side_bend' ? 0.6 : 0.45
  sc(`${NAMES[ex]}: 2 full + 3 half reps`, `${ex}, depth 1.0 ×2 then ${half} ×3, ${VNAME[yaw]}`, '2 counted, 3 rejected partial_range', () => run(ex, [{ exercise: ex, reps: 2, restMs: 300 }, { exercise: ex, reps: 3, depth: half, restMs: 400 }], { yaw }), (r) => r.valid === 2 && r.rejected === 3 && r.reasons.partial_range === 3)
}
sc('Side bend: twitch past the start band (< 500 ms) is not logged', 'side bend, 2 full + 3 at depth 0.45 (peak 9°, start band ≤ 8°)', '2 counted, 0 rejected (wobble rule)', () => run('dumbbell_side_bend', [{ exercise: 'dumbbell_side_bend', reps: 2, restMs: 300 }, { exercise: 'dumbbell_side_bend', reps: 3, depth: 0.45, restMs: 400 }], { yaw: 0 }), (r) => r.valid === 2 && r.rejected === 0)
for (const [ex, fault, yaw, reason] of [
  ['squat', 'knee_valgus', 0, 'knee_valgus'],
  ['squat', 'heel_lift', 90, 'heels_lifted'],
  ['squat', 'excess_lean', 90, 'back_moved'],
  ['pushup', 'hip_sag', 90, 'hip_sag'],
  ['pushup', 'hip_pike', 90, 'hip_pike'],
  ['pushup', 'knees_down', 90, 'knees_down'],
  ['pushup', 'elbow_flare', 45, 'elbow_flare'],
  ['dumbbell_bicep_curl', 'body_swing', 90, 'body_swing'],
  ['dumbbell_bicep_curl', 'elbow_drift', 90, 'arm_swing'],
  ['dumbbell_bicep_curl', 'shrug', 90, 'shrug'],
  ['dumbbell_bicep_curl', 'squat_legs', 90, 'different_movement'],
  ['dumbbell_bent_over_row', 'arm_forward', 90, 'different_movement'],
  ['dumbbell_bent_over_row', 'arm_sideways', 90, 'different_movement'],
  ['dumbbell_bent_over_row', 'wrist_forward', 90, 'different_movement'],
  ['dumbbell_bent_over_row', 'stand_up', 90, 'back_moved'],
  ['dumbbell_side_bend', 'forward_lean', 0, 'forward_lean'],
  ['dumbbell_side_bend', 'arm_drift', 0, 'different_movement'],
  ['dumbbell_side_bend', 'elbow_curl', 0, 'different_movement'],
]) {
  sc(`${NAMES[ex]}: fault ${fault} on every rep`, `${ex}, 3 reps, fault ${fault}, ${VNAME[yaw]}`, `0 counted, 3 rejected ${reason}`, () => run(ex, [{ exercise: ex, reps: 3, fault, restMs: 400 }], { yaw }), (r) => r.valid === 0 && r.rejected === 3 && (r.reasons[reason] ?? 0) === 3)
}
sc('Squat: knee valgus not judged from the side (front-view check)', 'squat, 3 reps, knee_valgus, side', '3 counted', () => run('squat', [{ exercise: 'squat', reps: 3, fault: 'knee_valgus', restMs: 400 }], { yaw: 90 }), (r) => r.valid === 3)
sc('Squat: forward lean in front view is advisory (cue, rep still counts)', 'squat, 3 reps, excess_lean, front (trunk incline below the front severe tier 79°)', '3 counted, forward_lean recorded', () => run('squat', [{ exercise: 'squat', reps: 3, fault: 'excess_lean', restMs: 400 }], { yaw: 0 }), (r) => r.valid === 3 && r.events.every((e) => e.errors.includes('forward_lean')))
sc('Curl: brief elbow drift late in rep 2 (advisory)', 'curl, 3 reps, elbow_drift_step on rep 2 from 70 %', '3 counted, error recorded on rep 2 only', () => run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'elbow_drift_step', faultRep: 1, faultStart: 0.7, restMs: 400 }], { yaw: 90 }), (r) => r.valid === 3 && r.events[1].errors.length > 0 && r.events[0].errors.length === 0 && r.events[2].errors.length === 0)
sc('Curl: arm raised past 60° is not an attempt (attempt gate)', 'curl, 3 reps, front_raise_arm', '0 rep events logged', () => run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'front_raise_arm', restMs: 400 }], { yaw: 90 }), (r) => r.events.length === 0)
sc('Row: arm circles are not an attempt', 'row, 3 reps, arm_circle', '0 rep events logged', () => run('dumbbell_bent_over_row', [{ exercise: 'dumbbell_bent_over_row', reps: 3, fault: 'arm_circle', restMs: 400 }], { yaw: 90 }), (r) => r.events.length === 0)
sc('Curl: alternating arms = one rep per arm cycle', 'curl, 6 cycles, arms alternate', '6 counted (3 left, 3 right)', () => run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 6, arms: 'alternate', restMs: 400 }], { yaw: 90 }), (r) => r.valid === 6 && r.events.filter((e) => e.side === 'left').length === 3)
sc('Side bend from the side view is not judged', 'side bend, 3 reps, side view (spec views: front only)', '0 counted', () => run('dumbbell_side_bend', [{ exercise: 'dumbbell_side_bend', reps: 3, restMs: 400 }], { yaw: 90 }), (r) => r.valid === 0)
sc('Walking in front of the camera logs nothing (squat)', 'movement walk, 4 cycles', '0 rep events', () => run('squat', [{ movement: 'walk', reps: 4, repMs: 1200 }], { yaw: 90 }), (r) => r.events.length === 0)
sc('Standing still logs nothing (push-up)', 'movement stand, 6 s', '0 rep events', () => run('pushup', [{ movement: 'stand', reps: 3, repMs: 2000 }], { yaw: 90 }), (r) => r.events.length === 0)
sc('Squat at 15 fps', 'squat, 5 reps, fps 15', '5 counted', () => run('squat', [{ exercise: 'squat', reps: 5, restMs: 400 }], { yaw: 90, fps: 15 }), (r) => r.valid === 5)
sc('Push-up with landmark noise (σ 0.004)', 'pushup, 5 reps, noise 0.004', '5 counted', () => run('pushup', [{ exercise: 'pushup', reps: 5, restMs: 400 }], { yaw: 90, noise: 0.004, seed: 7 }), (r) => r.valid === 5)
sc('Body lost > 500 ms mid-rep: that rep is not counted', 'squat, 3 reps of 2 s, no pose 2 800–3 600 ms (rep 2)', '2 counted, rep 2 not counted', () => run('squat', [{ exercise: 'squat', reps: 3, restMs: 400 }], { yaw: 90, dropFrames: [[2800, 3600]] }), (r) => r.valid === 2)
sc('Body lost 100 ms mid-rep (short gap): rep still counts', 'squat, 3 reps, no pose 2 800–2 900 ms', '3 counted', () => run('squat', [{ exercise: 'squat', reps: 3, restMs: 400 }], { yaw: 90, dropFrames: [[2800, 2900]] }), (r) => r.valid === 3)
sc('Pause at the top and bottom: one rep each', 'push-up, 2 reps, holds 1.5 s', '2 counted', () => run('pushup', [{ exercise: 'pushup', reps: 2, holdBottomMs: 1500, holdTopMs: 1500 }], { yaw: 90 }), (r) => r.valid === 2)
sc('Bounce at the bottom: still one rep', 'squat, 3 reps, bounce, hold 0.7 s', '3 counted', () => run('squat', [{ exercise: 'squat', reps: 3, holdBottomMs: 700, bounce: true, restMs: 400 }], { yaw: 90 }), (r) => r.valid === 3)

// ── rep event content ────────────────────────────────────────────────────────────────────
const RE = qaTable(F, 'UF-rep-event', {
  level: 'unit', unit: 'createMovementValidator (rep events)', file: 'src/utils/movementValidator.js',
  title: 'createMovementValidator() rep event content: accuracy, key metric, errors',
  objective: 'To verify that a clean rep scores 100, a faulted rep scores lower with the error attributed to the rep where it first appeared, and the key metric is the mover value at the turnaround.',
})
RE.case({ name: 'Clean squat rep accuracy', attr: 'squat, 1 clean rep, side', expected: 'accuracy 100, no errors', run: () => run('squat', [{ exercise: 'squat', reps: 1, restMs: 600 }], { yaw: 90 }).events[0], pass: (e) => e.accuracy === 100 && e.errors.length === 0, show: (e) => `accuracy ${e.accuracy}, errors ${fmt(e.errors)}` })
RE.case({ name: 'Key metric = turnaround knee angle', attr: 'squat depth 0.8 (raw min knee 92.9°)', expected: 'peak within 1° of 92.9°', run: () => run('squat', [{ exercise: 'squat', depth: 0.8, ...SEG }], { yaw: 90 }).events[0], pass: (e) => Math.abs(e.peak - 92.9) <= 1, show: (e) => `peak ${e.peak}°` })
RE.case({ name: 'Advisory fault lowers accuracy', attr: 'squat front, excess_lean', expected: 'accuracy < 100', run: () => run('squat', [{ exercise: 'squat', reps: 1, fault: 'excess_lean', restMs: 600 }], { yaw: 0 }).events[0], pass: (e) => e.accuracy < 100, show: (e) => `accuracy ${e.accuracy}` })
RE.case({ name: 'Fault in rep 3 only is attributed to rep 3', attr: 'pushup, 3 reps, hip_sag on rep 3 (faultRep 2)', expected: 'reps 1–2 counted, rep 3 rejected hip_sag', run: () => run('pushup', [{ exercise: 'pushup', reps: 3, fault: 'hip_sag', faultRep: 2, restMs: 400 }], { yaw: 90 }).events, pass: (ev) => ev.length === 3 && ev[0].valid && ev[1].valid && !ev[2].valid && ev[2].reasons.includes('hip_sag'), show: (ev) => ev.map((e, i) => `rep ${i + 1} ${e.valid ? 'counted' : `rejected ${e.reasons.join(',')}`}`).join('; ') })
RE.case({ name: 'Rejected rep carries a reason', attr: 'curl, 1 rep, body_swing', expected: 'valid false, reason body_swing', run: () => run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 1, fault: 'body_swing', restMs: 600 }], { yaw: 90 }).events[0], pass: (e) => e.valid === false && e.reason === 'body_swing', show: (e) => `valid ${e.valid}, reason ${e.reason}` })

// ── wrong-exercise detector ──────────────────────────────────────────────────────────────
const MM = qaTable(F, 'UF-mismatch', {
  level: 'unit', unit: 'createMismatchDetector', file: 'src/utils/movementMismatch.js',
  title: 'createMismatchDetector() wrong-exercise detection gates',
  objective: 'To verify that clean sessions, resting and setting up never raise an alert, that switching to another exercise is flagged within the 4 s window and named, that only selectable exercises are ever named, and that the alert clears after returning to the selected exercise.',
})
function mSession(selected, segs, opts = {}, classifier = null) {
  const v = createMovementValidator(selected)
  const d = createMismatchDetector(selected)
  return simulate(segs, opts).map((f) => {
    const o = f.angles ? v.onFrame(f.angles, f.visibility, f.t) : v.onNoPose(f.t)
    return { t: f.t, label: f.label, m: d.onFrame(f.angles, f.visibility, f.t, o, classifier) }
  })
}
const firstAlert = (fr, label) => { const t0 = fr.find((f) => f.label === label)?.t; const hit = fr.find((f) => f.t >= t0 && f.m.active); return hit ? hit.t - t0 : null }
for (const ex of Object.keys(VIEWS)) {
  MM.case({ name: `${NAMES[ex]}: clean session`, attr: `${ex}, 5 clean reps`, expected: 'no alert', run: () => mSession(ex, [{ exercise: ex, reps: 5 }], { yaw: VIEWS[ex][0] }).some((f) => f.m.active), pass: (v) => v === false, show: (v) => (v ? 'alert raised' : 'no alert') })
  MM.case({ name: `${NAMES[ex]}: resting / fidgeting`, attr: `${ex} selected, rest 7.5 s with noise`, expected: 'no alert', run: () => mSession(ex, [{ movement: 'rest', reps: 3, repMs: 2500 }], { noise: 0.01, yaw: VIEWS[ex][0] }).some((f) => f.m.active), pass: (v) => v === false, show: (v) => (v ? 'alert raised' : 'no alert') })
}
MM.case({ name: 'Curl → squat switch flagged within 4 s', attr: 'curl selected: 3 curls then 4 squats', expected: 'alert ≤ 4 000 ms after the switch', run: () => firstAlert(mSession('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3 }, { exercise: 'squat', reps: 4 }]), 'squat'), pass: (ms) => ms != null && ms <= 4000, show: (ms) => (ms == null ? 'never flagged' : `flagged after ${Math.round(ms)} ms`) })
MM.case({ name: 'Squat → curl switch is named', attr: 'squat selected: 2 squats then 5 curls', expected: "alert names 'dumbbell_bicep_curl'", run: () => mSession('squat', [{ exercise: 'squat', reps: 2 }, { exercise: 'dumbbell_bicep_curl', reps: 5 }]).find((f) => f.m.active && f.m.name)?.m.name ?? null, pass: (v) => v === 'dumbbell_bicep_curl', show: (v) => fmt(v) })
MM.case({ name: 'Alert clears after returning to the exercise', attr: 'squat selected: 2 squats, 4 push-ups, 3 squats', expected: 'alert during push-ups, cleared at the end', run: () => { const fr = mSession('squat', [{ exercise: 'squat', reps: 2 }, { exercise: 'pushup', reps: 4 }, { exercise: 'squat', reps: 3 }]); return [fr.some((f) => f.m.active), fr.at(-1).m.active] }, pass: (v) => v[0] === true && v[1] === false, show: (v) => `raised ${v[0]}, active at end ${v[1]}` })
MM.case({ name: 'Hidden exercise never named (classifier says deadlift)', attr: "squat selected; hinge movement; classifier {label:'deadlift', 0.95}", expected: 'no alert names deadlift / hip_thrust', run: () => mSession('squat', [{ exercise: 'squat', reps: 2 }, { exercise: 'deadlift', reps: 5 }], { yaw: 90 }, { label: 'deadlift', confidence: 0.95 }).filter((f) => f.m.active).map((f) => f.m.name), pass: (names) => names.every((n) => n !== 'deadlift' && n !== 'hip_thrust'), show: (names) => `${names.length} alert frames, names ${fmt([...new Set(names)])}` })
MM.case({ name: 'Walking into place does not arm the detector', attr: 'pushup selected; walk 6 s, then 3 push-ups', expected: 'no alert', run: () => mSession('pushup', [{ movement: 'walk', reps: 5, repMs: 1200 }, { exercise: 'pushup', reps: 3 }], { yaw: 90 }).some((f) => f.m.active), pass: (v) => v === false, show: (v) => (v ? 'alert raised' : 'no alert') })
