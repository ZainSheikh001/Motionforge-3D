/**
 * Full-movement validator: judges every joint in an exercise's movement spec
 * (movementSpecs.js) on every frame, not only at the top and bottom of the rep.
 *
 *   const v = createMovementValidator('dumbbell_bicep_curl')
 *   const fr = v.onFrame(angles, visibility, tMs)   // per frame
 *   fr.repEvents → reps completed this frame (valid or rejected, with reason + accuracy)
 *
 * Pure: no React, no DOM. Angles come from calculateAllAngles(); `visibility` is the
 * per-landmark visibility array (image landmarks).
 *
 * Per frame
 *   movers       rep state machine per unit (body, or each arm): idle → ready (at start)
 *                → moving → bottom (working end reached) → back at start = rep done
 *   stabilizers  judged against a baseline frozen from the start pose (BASELINE_MS) or an
 *                absolute band; ok / warn / off per joint
 *   forbidden    patterns meaning a different movement
 *   feedback     two layers — joint colours follow the raw per-frame state with hysteresis
 *                (red the frame a limit is crossed); text cues use time-based leaky evidence
 *                (SHOW_MS / CLEAR_MS), so they appear within ~120–180 ms and don't flicker
 *   absolute     every stabilizer has an absolute band judged on every frame (start pose
 *                included); baseline-relative checks are an extra layer, and a start pose
 *                outside the band isn't adopted as the baseline ("Fix your starting position")
 *   visibility   required joints below VIS_MIN → 'missing'; judging and counting pause
 *   view         front / diagonal / side from shoulderFacingRatio; unsupported → paused
 * Per rep (valid only if all hold)
 *   mover reached its end and came back · extra travel requirements met · every
 *   stabilizer held for ≥ STAB_HOLD_FRACTION of judged frames with worst < STAB_WORST_MULT ×
 *   limit · no forbidden pattern fired · tempo within limits
 */
import { MOVEMENT_SPECS, DERIVED_FIELDS } from './movementSpecs'
import { MOVEMENT as M } from './constants'
import { createOneEuroFilter } from './oneEuroFilter'

const MOTION_FIELDS = [
  'leftElbowAngle', 'rightElbowAngle', 'leftKneeAngle', 'rightKneeAngle', 'leftHipAngle', 'rightHipAngle',
  'leftShoulderFlexionDeg', 'rightShoulderFlexionDeg', 'leftShoulderAbductionDeg', 'rightShoulderAbductionDeg',
  'trunkInclineDeg', 'trunkSideBendSignedDeg',
]

const MOVER_JOINTS = {
  avgKneeAngle: [23, 24, 25, 26, 27, 28],
  avgHipAngle: [11, 12, 23, 24, 25, 26],
  avgElbowAngle: [11, 12, 13, 14, 15, 16],
  trunkSideBendDeg: [11, 12, 23, 24],
  leftElbowAngle: [11, 13, 15],
  rightElbowAngle: [12, 14, 16],
}

const AVG_SIDES = {
  avgKneeAngle: ['leftKneeAngle', 'rightKneeAngle', [23, 25, 27], [24, 26, 28]],
  avgHipAngle: ['leftHipAngle', 'rightHipAngle', [11, 23, 25], [12, 24, 26]],
  avgElbowAngle: ['leftElbowAngle', 'rightElbowAngle', [11, 13, 15], [12, 14, 16]],
  avgShoulderAbductionAngle: ['leftShoulderAbductionAngle', 'rightShoulderAbductionAngle', [11, 13, 23], [12, 14, 24]],
}

/** left ↔ right landmark pairs */
const PAIR = Object.fromEntries([[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32], [7, 8]].flatMap(([a, b]) => [[a, b], [b, a]]))

const REGION_OF = (i) => (i <= 10 ? 'head' : i <= 22 ? 'arms' : i <= 24 ? 'hips' : 'legs')

const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)
const isAngleField = (f) => /Deg$|Angle$/.test(f)

export function estimateView(facingRatio, frontMin = M.VIEW_FRONT_MIN) {
  if (!isNum(facingRatio)) return null
  if (facingRatio >= frontMin) return 'front'
  if (facingRatio < M.VIEW_SIDE_MAX) return 'side'
  return 'diagonal'
}

/**
 * @param exerciseType key of MOVEMENT_SPECS
 * @param opts.widenDeg extra tolerance (deg) on angle limits — low-FPS forgiveness
 */
export function createMovementValidator(exerciseType, opts = {}) {
  const spec = MOVEMENT_SPECS[exerciseType]
  if (!spec) throw new Error(`No movement spec for ${exerciseType}`)
  let widen = opts.widenDeg ?? 0
  const sides = spec.sides === 'per_arm' ? ['left', 'right'] : ['body']
  const dir = spec.mover.direction === 'decrease' ? -1 : 1
  // progress axis: larger = further into the rep
  const P = (v) => (v == null ? null : dir * v)
  let moverWiden, endT, hyst
  const startT = P(spec.mover.start)
  const applyWiden = () => {
    moverWiden = isAngleField(spec.mover.field) ? widen : 0
    endT = P(spec.mover.end) - moverWiden
    hyst = Math.min(M.START_HYSTERESIS, Math.max(0.5, 0.25 * (endT - startT)))
  }
  applyWiden()

  // angle-speed fields that make up the mover (for the motion-share check)
  const MOVER_MOTION = {
    avgKneeAngle: ['leftKneeAngle', 'rightKneeAngle'], avgHipAngle: ['leftHipAngle', 'rightHipAngle'],
    avgElbowAngle: ['leftElbowAngle', 'rightElbowAngle'], '{s}ElbowAngle': ['leftElbowAngle', 'rightElbowAngle'],
    trunkSideBendDeg: ['trunkSideBendSignedDeg', 'trunkInclineDeg'],
  }[spec.mover.field] ?? []
  const fieldFor = (field, side) => field.replace('{s}', side === 'body' ? 'left' : side)
  // Two-sided averages use only the visible side when the other is hidden (side-on, the
  // far arm/leg is occluded and its angle is a guess).
  let visNow = null
  const sideOk = (joints) => joints.every((i) => (visNow?.[i] ?? 1) >= M.VIS_MIN)
  const readRaw = (a, field, side) => {
    const f = fieldFor(field, side)
    if (DERIVED_FIELDS[f]) return DERIVED_FIELDS[f](a)
    const pair = AVG_SIDES[f]
    if (pair) {
      const [lf, rf, lj, rj] = pair
      const lOk = sideOk(lj) && isNum(a[lf]), rOk = sideOk(rj) && isNum(a[rf])
      if (lOk && !rOk) return a[lf]
      if (rOk && !lOk) return a[rf]
    }
    const v = a[f]
    return isNum(v) ? v : null
  }
  // Judged values go through a One Euro filter (low lag on fast motion, smooth when still),
  // once per field per frame; forbidden-pattern tests and the motion gate read raw angles.
  let filters = {}, filtered = {}, smoothT = null
  const read = (a, field, side) => {
    const key = `${field}|${side}`
    if (filtered[key] && filtered[key].t === smoothT) return filtered[key].v
    const raw = readRaw(a, field, side)
    if (raw == null) { delete filters[key]; return null }
    const f = (filters[key] ??= createOneEuroFilter({
      ...M.ONE_EURO, scale: isAngleField(fieldFor(field, side)) ? 1 : M.ONE_EURO.NON_ANGLE_SCALE }))
    const v = f(raw, smoothT)
    filtered[key] = { v, t: smoothT }
    return v
  }
  let curView = null                 // camera view this frame (per-view limits: spec limitByView)
  const limitOf = (s) => {
    const lim = s.limitByView?.[curView] ?? s.limit
    if (!widen || !isAngleField(s.field)) return lim
    return s.mode === 'min' ? lim - widen : lim + widen
  }
  const jointsOf = (j, side) => (typeof j === 'function' ? j(side === 'body' ? 'left' : side) : j) ?? []
  const keyOf = (id, side) => (side === 'body' ? id : `${id}_${side}`)

  let units, persist, hystState, motion, lastFrame, facingEma, pending, totals, lastT, roms, speeds, motionSmooth, motionHist
  const frameKMotion = (t) => (lastT != null && t > lastT ? 1 - Math.exp(-(t - lastT) / M.MOTION_SMOOTH_MS) : 1)

  function newUnit(side) {
    return {
      side, stage: 'idle', buf: [], base: null, repStartT: 0, extreme: null, reachedEnd: false,
      startP: null, bounces: 0, stab: {}, forbiddenFired: new Set(), evidenceFired: new Set(), errorsSeen: new Set(),
      missingSince: null, lastProgressT: 0, minByField: {}, maxByField: {},
      goodBase: null, baseRejects: 0, errInfo: {}, rangeUntil: 0, turnFired: false,
    }
  }

  function reset() {
    units = sides.map(newUnit)
    filters = {}; filtered = {}; smoothT = null
    hystState = {}       // per check+unit: raw 'off' with hysteresis (drives joint colours)
    roms = {}            // per unit: a noisy far arm mustn't set the near arm's "usual range"
    persist = {}          // key → { ev, lastTrue, shown, crossT, error }  (text-cue evidence)
    motion = 0; lastFrame = null; facingEma = null; pending = []; lastT = null; speeds = {}; motionSmooth = {}; motionHist = []
    totals = { valid: 0, rejected: 0, byReason: {} }
  }
  reset()

  const watched = () => {
    const f = new Set([spec.mover.field])
    for (const s of spec.stabilizers ?? []) f.add(s.field)
    for (const t of spec.travel ?? []) f.add(t.field)
    return [...f]
  }
  const WATCHED = watched()

  function snapshot(a, side) {
    const o = {}
    for (const f of WATCHED) o[f] = read(a, f, side)
    return o
  }

  /** Text-cue evidence, time-based: grows by dt while on, decays EVIDENCE_DECAY× while off;
   *  shown at SHOW_MS (by severity), hidden once absent for CLEAR_MS. Applied once per key
   *  per frame (body-level checks may be raised by both arm units). */
  let frameDt = 33
  const frameEvidence = new Map()
  /** `rate` (0–1]: how fast evidence builds this frame — full speed when clearly past the limit. */
  function track(key, isOn, t, error, rate = 1) {
    const cur = frameEvidence.get(key)
    if (!cur) frameEvidence.set(key, { on: isOn, error, rate })
    else if (isOn && (!cur.on || rate > cur.rate)) frameEvidence.set(key, { on: true, error, rate })
    return persist[key]?.shown ?? false
  }
  function applyEvidence(t) {
    for (const [key, { on, error, rate }] of frameEvidence) {
      let p = persist[key]
      if (!p) { if (!on) continue; p = persist[key] = { ev: 0, heldSince: null, held: false, lastTrue: t, shown: false, crossT: t, error } }
      if (on) {
        if (p.ev === 0 && !p.shown) p.crossT = t
        if (p.heldSince == null || p.lastTrue < t - M.HELD_RELEASE_MS) p.heldSince = t
        p.ev += frameDt * rate; p.lastTrue = t; p.error = error
        if (p.ev >= (M.SHOW_MS[error.severity] ?? M.SHOW_MS.medium)) p.shown = true
        if (t - p.heldSince >= M.HELD_MS) p.held = true
      } else {
        p.ev = Math.max(0, p.ev - M.EVIDENCE_DECAY * frameDt)
        if (p.shown && t - p.lastTrue >= M.CLEAR_MS) p.shown = false
        if (t - p.lastTrue >= M.HELD_RELEASE_MS) { p.held = false; p.heldSince = null }
        if (!p.shown && !p.held && p.ev === 0) delete persist[key]
      }
    }
    frameEvidence.clear()
  }

  /** Exceedance of one check (1.0 = at its limit) = the worse of its baseline-relative part
   *  (only inside a rep, with an accepted baseline) and its absolute part (every frame). Also
   *  returns the hysteresis margin in exceedance units for the dominant part. */
  function stabState(s, v, base, relOk, withAbs = true) {
    if (!isNum(v)) return null
    const angle = isAngleField(s.field)
    // hysteresis margin in exceedance units: HYST_DEG for angles; for other fields a share of
    // the limit — HYST_FRACTION of a change limit, HYST_ABS_FRACTION of an absolute value
    const marginFor = (L, abs = true) => (angle ? Math.min(0.25, M.HYST_DEG / Math.max(1, Math.abs(L)))
      : abs ? M.HYST_ABS_FRACTION : M.HYST_FRACTION)
    const parts = []
    const L = limitOf(s)
    if (s.mode === 'delta' || s.mode === 'rise' || s.mode === 'drop') {
      if (relOk && isNum(base)) {
        const dev = s.mode === 'delta' ? Math.abs(v - base) : s.mode === 'rise' ? v - base : base - v
        parts.push({ e: dev / L, m: marginFor(L, false) })
      }
      if (withAbs && s.absMax != null) { const A = widenAbs(s.absMax, s, 1); parts.push({ e: 1 + (v - A) / (Math.abs(A) || 1), m: marginFor(A) }) }
      if (withAbs && s.absMin != null) { const A = widenAbs(s.absMin, s, -1); parts.push({ e: 1 + (A - v) / (Math.abs(A) || 1), m: marginFor(A) }) }
    } else if (s.mode === 'max') {
      parts.push({ e: 1 + (v - L) / (Math.abs(L) || 1), m: marginFor(L) })
    } else {
      parts.push({ e: 1 + (L - v) / (Math.abs(L) || 1), m: marginFor(L) })
    }
    if (!parts.length) return null
    const top = parts.reduce((a, b) => (b.e > a.e ? b : a))
    return { e: top.e, margin: top.m, absOk: parts.slice(relOk && isNum(base) && ['delta', 'rise', 'drop'].includes(s.mode) ? 1 : 0).every((q) => q.e <= 1) }
  }
  const REL_MODES = ['delta', 'rise', 'drop']
  const widenAbs = (A, s, sign) => (widen && isAngleField(s.field) ? A + sign * widen : A)
  /** Raw state with hysteresis: enter 'off' past the limit, leave only once back inside by the margin. */
  /** Joint state: red after `minFrames` frames past the limit when clearly past it, after
   *  `marginalMs` when only just over (amber meanwhile); back to green only once inside by
   *  the margin. */
  function hysteresis(key, e, margin, t, minFrames = 1, marginalMs = 0) {
    const h = (hystState[key] ??= { off: false, n: 0, since: t })
    const past = h.off ? e > 1 - margin : e > 1
    if (!past) { h.off = false; h.n = 0; h.since = t }
    else {
      if (h.n === 0) h.since = t
      h.n++
      if (h.n >= minFrames && (e >= 1 + M.EVIDENCE_FULL_EXCESS || t - h.since >= marginalMs)) h.off = true
    }
    return h.off ? 'off' : e > M.WARN_FRACTION ? 'warn' : 'ok'
  }
  /** The baseline fields of `cand` that are inside every relative check's absolute band. */
  const pickInBand = (cand) => Object.fromEntries(Object.entries(cand).filter(([f, v]) =>
    (spec.stabilizers ?? []).every((s) => s.field !== f || baseInBand(s, v))))
  /** Past the check's severe threshold (severe.byView[view], else severe.value): same units as
   *  the check — the value for max/min, the change from the rep's start pose for delta/rise/drop. */
  function severePast(s, v, base, view) {
    const L = s.severe.byView?.[view] ?? s.severe.value
    if (!isNum(v) || !isNum(L)) return false
    if (s.mode === 'max') return v > L
    if (s.mode === 'min') return v < L
    if (!isNum(base)) return false
    const dev = s.mode === 'delta' ? Math.abs(v - base) : s.mode === 'rise' ? v - base : base - v
    return dev > L
  }
  /** Is a start-pose baseline value inside the check's absolute band? */
  const baseInBand = (s, v) => !isNum(v) ||
    ((s.absMax == null || v <= widenAbs(s.absMax, s, 1)) && (s.absMin == null || v >= widenAbs(s.absMin, s, -1)))

  const minErrMs = (severity) => M.SHOW_MS[severity] ?? M.SHOW_MS.medium
  const STAB_IDS = new Set((spec.stabilizers ?? []).map((s) => s.id))   // form checks (not range / patterns)
  /** End an open off-run: it counts toward the score only if it lasted ≥ SHOW_MS. */
  function closeRun(s, st) {
    if (st.runMs >= minErrMs(s.safety ? 'high' : 'medium')) st.offLong += st.runFrames
    st.runMs = 0; st.runFrames = 0
  }

  // personal range: a rep must also cover this share of the user's usual range (their full reps
  // this session). spec.personalRange (curl, side bend, row): its own fraction, and the dataset
  // median full-rep range until PERSONAL_RANGE_MIN_FULL full reps exist
  const pr = spec.personalRange
  const personalFraction = pr?.fraction ?? M.PERSONAL_PARTIAL_FRACTION
  // (defaultRom per camera view: the measured range of a full rep depends on the view)
  const typicalRom = (myRoms, view) => (pr
    ? (myRoms.length >= M.PERSONAL_RANGE_MIN_FULL ? median(myRoms)
      : typeof pr.defaultRom === 'number' ? pr.defaultRom : pr.defaultRom[view] ?? Math.min(...Object.values(pr.defaultRom)))
    : (myRoms.length >= M.PERSONAL_ROM_MIN_REPS ? median(myRoms) : null))

  function finishRep(u, t, aborted) {
    // rep-attempt gate (spec.attemptGate): the exercise's own movement never really happened —
    // standing up, walking, getting into position, arm-only movement: not an attempt at all
    const gate = spec.attemptGate
    if (gate && !aborted && (gate.all ? u.gateFail > 0 || u.gateSeen === 0 : u.gatePass < (gate.frames ?? 3))) return null
    const durationMs = t - u.repStartT
    const rom = u.startP != null && u.extreme != null ? u.extreme - u.startP : 0
    const reasons = []
    let accuracy = 100
    const myRoms = roms[u.side] ?? []
    const typical = typicalRom(myRoms, u.lastView)
    const personalShort = typical != null && rom < personalFraction * typical
    if (!u.reachedEnd || rom < spec.mover.minRom - moverWiden || personalShort) {
      const frac = Math.min((u.extreme - startT) / Math.max(1e-6, endT - startT), typical ? rom / typical : Infinity)
      // a wobble, not an attempt: the mover travelled less than WOBBLE_ROM_FRACTION of the
      // minimum range from the rep's OWN start pose, or a quick flick that never got there.
      // (Travel used to be measured from the start BAND — curl 140°, not the ~165° start pose —
      // so a curl 165° → 125° was dropped silently instead of rejected: a partial rep must
      // always be "partial range". Real good-form footage: twitches of 0.5–0.75× the minimum
      // range — mostly the resting arm in rows — stay wobbles.)
      const travelled = u.extreme - (u.startTop ?? u.startP)
      const wobble = travelled < M.WOBBLE_ROM_FRACTION * spec.mover.minRom ||
        (durationMs < Math.max(spec.tempo?.minRepMs ?? 0, M.PARTIAL_MIN_MS) && !u.reachedEnd)
      if (wobble && !aborted) return null
      reasons.push('partial_range')
      // TODO(range-penalty): too small — a rejected shallow squat keeps ~92 accuracy. Scale the
      // penalty with the shortfall (README → Known issues); sessionScoring caps rejected reps at 50.
      accuracy -= M.RANGE_PENALTY * Math.max(0, Math.min(1, 1 - frac))
    }
    const travelFails = []
    for (const tr of spec.travel ?? []) {
      if (tr.views && u.lastView && !tr.views.includes(u.lastView)) continue
      const f = tr.field
      const base = u.base?.[f]
      if (tr.mode === 'reach_below') {
        // absolute depth: the rep must get at least this low (value per camera view; unknown
        // view → the most lenient)
        const lim = tr.byView?.[u.lastView] ?? Math.max(tr.value, ...Object.values(tr.byView ?? {}))
        const low = u.minByField[f]
        if (isNum(low) && low > lim) {
          travelFails.push(`${f}:${low.toFixed(1)}>${lim}`)
          reasons.push(tr.reason)
          accuracy -= M.RANGE_PENALTY * Math.max(0, Math.min(1, (low - lim) / 20)) * 0.5
          u.errorsSeen.add(`travel_${f}`)
        }
        continue
      }
      const got = tr.mode === 'decrease' ? base - (u.minByField[f] ?? base) : (u.maxByField[f] ?? base) - base
      if (!isNum(got) || got < tr.value) {
        travelFails.push(`${f.replace('{s}', '')}:${isNum(got) ? got.toFixed(2) : 'n/a'}`)
        reasons.push(tr.reason)
        accuracy -= M.RANGE_PENALTY * Math.max(0, Math.min(1, 1 - (got ?? 0) / tr.value)) * 0.5
        u.errorsSeen.add(`travel_${tr.field.replace('{s}', '')}`)
      }
    }
    const stabFails = []
    for (const s of spec.stabilizers ?? []) {
      const st = u.stab[s.id]
      if (!st || !st.judged) continue
      const offShare = st.off / st.judged
      // the score only counts off-runs lasting ≥ the cue's SHOW_MS — a blip (86 ms at 1.1× the
      // limit) isn't a form error. Accept / reject below is unchanged (raw off share).
      closeRun(s, st)
      // advisoryViews (row elbow_wide / forearm_path front-on): a cue and a SMALL score cost
      // (half weight), never a rejection
      const viewAdvisory = !!(s.advisoryViews && u.lastView && s.advisoryViews.includes(u.lastView))
      accuracy -= (st.offLong / st.judged) * (s.weight ?? 10) * (viewAdvisory ? M.VIEW_ADVISORY_WEIGHT : 1)
      if (viewAdvisory) continue
      const advisory = s.advisory
      // advisory checks (don't separate good from bad form in the data) cue and cost accuracy;
      // they reject only when most of the rep is outside the band — then it isn't this
      // exercise (a row with squat selected leans for the whole rep), not a form slip
      // severe tier: beyond the check's severe threshold (good-rep p99, per view) for at least
      // severe.share of the rep rejects it, advisory or not
      if (s.severe && st.severe / st.judged >= s.severe.share) { stabFails.push({ r: s.reason ?? s.id, offShare: 1 + st.severe / st.judged }); continue }
      if (advisory) {
        // advisoryNeverRejects (shoulder press elbows_in): only its severe tier rejects
        if (!s.advisoryNeverRejects && offShare >= M.ADVISORY_REJECT_SHARE) stabFails.push({ r: s.reason ?? s.id, offShare })
        continue
      }
      if (offShare > 1 - M.STAB_HOLD_FRACTION || st.worst > M.STAB_WORST_MULT) stabFails.push({ r: s.reason ?? s.id, offShare })
    }
    stabFails.sort((x, y) => y.offShare - x.offShare)
    reasons.push(...stabFails.map((x) => x.r))
    if (u.forbiddenFired.size) { reasons.unshift('different_movement'); accuracy -= M.FORBIDDEN_PENALTY }
    const tempo = spec.tempo ?? {}
    if ((tempo.minRepMs && durationMs < tempo.minRepMs) || (tempo.maxRepMs && durationMs > tempo.maxRepMs)) {
      reasons.push(durationMs < (tempo.minRepMs ?? 0) ? 'too_fast' : 'too_slow'); accuracy -= M.TEMPO_PENALTY
    }
    const order = ['different_movement', 'partial_range']
    reasons.sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9))
    if (reasons.length === 0) { const r = (roms[u.side] ??= []); r.push(rom); if (r.length > 5) r.shift() }
    // every error seen during this rep, attributed when it first appeared (not when the rep ended)
    // recorded only when past the limit continuously for ≥ the cue's SHOW_MS (all checks) AND,
    // except safety checks, clearly past it at some point (≥ EVIDENCE_FULL_EXCESS over — the
    // same "clearly past" as a red joint): landmark noise just over a limit on good form
    // (shrug 1.06×, elbow drift 1.13× on the user's correct curls) isn't a form error
    const errorsDetail = Object.entries(u.errInfo)
      .filter(([, x]) => x.maxRunMs >= minErrMs(x.severity) || (x.shown && x.onMs >= minErrMs(x.severity)))
      .filter(([key, x]) => !STAB_IDS.has(key) || x.severity === 'high' || x.peak >= 1 + M.EVIDENCE_FULL_EXCESS)
      .map(([key, x]) => ({ key, firstSeenMs: Math.round(x.first - u.repStartT), peak: +x.peak.toFixed(2),
        durationMs: Math.round(Math.min(x.onMs, durationMs)) }))
    for (const d of errorsDetail) u.errorsSeen.add(d.key)
    return {
      side: u.side, view: u.lastView, valid: reasons.length === 0, reason: reasons[0] ?? null, reasons: [...new Set(reasons)],
      accuracy: Math.max(0, Math.round(accuracy)), durationMs, rom: Math.round(rom),
      errors: [...u.errorsSeen], errorsDetail, evidence: [...u.evidenceFired], startT: u.repStartT, endT: t, bounces: u.bounces,
      // lowest hip angle in the rep (squat's second depth measure, stored with the rep)
      minHip: isNum(u.minByField.avgHipAngle) ? +u.minByField.avgHipAngle.toFixed(1) : null,
      reachedEnd: u.reachedEnd, peak: +(dir * u.extreme).toFixed(1), startValue: +(dir * (u.startP ?? 0)).toFixed(1), travelFails,
      stab: Object.fromEntries(Object.entries(u.stab).map(([k, v]) => [k, { e: +v.worst.toFixed(3), off: v.judged ? +(v.off / v.judged).toFixed(3) : 0 }])),
    }
  }

  function emit(rep, out) {
    if (rep.valid) totals.valid++
    else { totals.rejected++; totals.byReason[rep.reason] = (totals.byReason[rep.reason] ?? 0) + 1 }
    out.push(rep)
  }

  /** Two-arm reps: arm completions overlapping within MERGE_WINDOW_MS count once. */
  function flushPending(t, out, force = false) {
    if (spec.sides !== 'per_arm') { for (const r of pending) emit(r, out); pending = []; return }
    const keep = []
    const used = new Set()
    for (let i = 0; i < pending.length; i++) {
      if (used.has(i)) continue
      const r = pending[i]
      if (!force && t - r.endT < M.MERGE_WINDOW_MS) { keep.push(r); continue }
      const j = pending.findIndex((o, k) => k !== i && !used.has(k) && o.side !== r.side &&
        Math.abs(o.endT - r.endT) <= M.MERGE_WINDOW_MS && Math.abs(o.startT - r.startT) <= M.MERGE_WINDOW_MS)
      if (j >= 0) {
        const o = pending[j]; used.add(j)
        // two-arm rep: range needs only one arm to complete a full cycle (side-on, the far
        // arm is occluded and its angle is a guess); any form fault on either arm counts
        const formFault = (x) => !x.valid && x.reasons.some((q) => q !== 'partial_range')
        const fullCycle = [r, o].some((x) => !x.reasons.includes('partial_range'))
        const bad = [r, o].find(formFault) ?? (fullCycle ? null : r)
        emit({ ...r, side: 'both', valid: !bad, reason: bad?.reasons.find((q) => q !== 'partial_range') ?? bad?.reason ?? null,
          reasons: [...new Set([...r.reasons, ...o.reasons])], accuracy: Math.min(r.accuracy, o.accuracy),
          errors: [...new Set([...r.errors, ...o.errors])], errorsDetail: [...(r.errorsDetail ?? []), ...(o.errorsDetail ?? [])],
          startT: Math.min(r.startT, o.startT) }, out)
      } else emit(r, out)
      used.add(i)
    }
    pending = keep.filter((r) => !used.has(pending.indexOf(r)))
  }

  function onFrame(a, visibility, t) {
    const out = { status: 'ok', message: null, view: null, units: {}, jointStates: {}, errors: [], correctItems: [],
      repEvents: [], motion: 0, moverShare: 0, progressing: false, atStart: false, structural: false, viewNotes: [], hiddenChecks: [] }
    if (!a) return onNoPose(t)

    // motion energy (deg/s), smoothed, plus each joint's share of it
    if (lastFrame && lastT != null && t > lastT) {
      const k = 1 - Math.exp(-(t - lastT) / M.MOTION_TAU_MS)
      let sum = 0
      motionHist.push({ t, v: {} })
      while (motionHist.length > 2 && motionHist[1].t <= t - M.MOTION_SPAN_MS) motionHist.shift()
      const old = motionHist[0]
      const span = (t - old.t) / 1000
      for (const f of MOTION_FIELDS) {
        // speed = displacement of the smoothed angle over MOTION_SPAN_MS: random landmark
        // jitter averages out over the span, real movement doesn't
        const prevS = motionSmooth[f]
        const curS = isNum(a[f]) ? (isNum(prevS) ? prevS + frameKMotion(t) * (a[f] - prevS) : a[f]) : null
        motionSmooth[f] = curS
        motionHist.at(-1).v[f] = curS
        const raw = span > 0.05 && isNum(curS) && isNum(old.v[f]) ? Math.abs(curS - old.v[f]) / span : 0
        const sp = Math.max(0, raw - M.MOTION_DEADBAND)
        speeds[f] = (speeds[f] ?? 0) + k * (sp - (speeds[f] ?? 0))
        sum += sp
      }
      motion += k * (sum - motion)
    }
    const moverSpeed = MOVER_MOTION.reduce((s2, f) => s2 + (speeds[f] ?? 0), 0)
    const moverShare = motion > 1e-6 ? moverSpeed / motion : 0
    out.moverShare = moverShare
    frameDt = lastT != null && t > lastT ? Math.min(100, t - lastT) : 33
    // "doing the selected exercise" (for the mismatch detector): the mover is moving and
    // accounts for a real share of all joint motion — judged on speed, whatever the rep stage
    out.progressing = moverSpeed >= M.MOVER_SPEED_MIN && moverShare >= (spec.moverShareMin ?? M.MOVER_SHARE_MIN)
    smoothT = t
    lastFrame = a; lastT = t
    out.motion = motion

    if (isNum(a.shoulderFacingRatio)) facingEma = facingEma == null ? a.shoulderFacingRatio : facingEma + 0.2 * (a.shoulderFacingRatio - facingEma)
    const view = estimateView(facingEma, spec.viewFrontMin)
    out.view = view
    curView = view
    out.motionEvidenceOk = !spec.mismatchViews || !view || spec.mismatchViews.includes(view)
    if (!out.motionEvidenceOk && spec.viewTip) out.viewNotes.push(spec.viewTip)
    if (view && !spec.views.includes(view)) {
      out.status = 'wrong_view'
      out.message = spec.viewHint ?? `Turn to a ${spec.views.join(' or ')} view for this exercise`
      for (const u of units) u.stage = 'idle'
      flushPending(t, out.repEvents, true)
      return out
    }

    visNow = visibility
    const vis = (i) => (visibility?.[i] ?? 1) >= M.VIS_MIN
    // required.body joints that come in left/right pairs only need one side visible
    const missingOf = (list) => list.filter((i) => !vis(i) && !(PAIR[i] != null && list.includes(PAIR[i]) && vis(PAIR[i])))
    const missingBody = missingOf(spec.required.body ?? [])
    // a check is only judged when the joints it reads are visible (pairs: one side is enough)
    const visibleEnough = (c, side) => {
      const js = [...jointsOf(c.joints, side), ...(c.needs ?? [])]
      return missingOf(js).length === 0
    }
    const activeForbidden = new Map()
    const offLabels = new Set()

    for (const u of units) {
      const missing = [...missingOf(spec.required.body ?? []), ...(u.side !== 'body' ? (spec.required[u.side] ?? []).filter((i) => !vis(i)) : [])]
      if (missing.length) {
        for (const i of missing) out.jointStates[i] = 'missing'
        u.missingSince ??= t
        if (t - u.missingSince >= M.MISSING_RESET_MS) { u.stage = 'idle'; u.buf = [] }
        out.units[u.side] = { stage: 'missing' }
        continue
      }
      u.missingSince = null
      u.lastView = view
      const v = read(a, spec.mover.field, u.side)
      const p = P(v)
      if (p == null) { out.units[u.side] = { stage: 'missing' }; continue }

      // ── rep state machine ─────────────────────────────────────────────────────
      if (u.stage === 'idle' && p <= startT) { u.stage = 'ready'; u.readySince = t; u.readyTop = null }
      if (u.stage === 'ready') {
        u.readyTop = u.readyTop == null ? p : Math.min(u.readyTop, p)   // real start pose (wobble / gate)
        u.buf.push({ t, s: snapshot(a, u.side) })
        while (u.buf.length && u.buf[0].t < t - M.BASELINE_MS) u.buf.shift()
        if (p > startT + hyst) {
          // baseline from the start pose — but a value already outside its check's absolute
          // band isn't adopted (that would make a bad start read as "no change"): fall back
          // to the last good baseline, else judge that check on its absolute band only
          const cand = {}
          for (const f of WATCHED) cand[f] = median(u.buf.map((b) => b.s[f]))
          u.base = { ...cand }
          u.repBase = { ...cand }   // the rep's own start pose — what accept/reject is judged against
          let clean = true
          // …nor one that has moved past the check's own limit from the last good start pose
          // (the fault began before the rep did). A stance change that persists for
          // BASE_REJECT_REPS reps is accepted as the new start pose.
          const forced = (u.baseRejects ?? 0) >= M.BASE_REJECT_REPS
          for (const s of spec.stabilizers ?? []) {
            if (!['delta', 'rise', 'drop'].includes(s.mode)) continue
            const g = u.goodBase?.[s.field]
            const drifted = !forced && isNum(g) && isNum(cand[s.field]) && (stabState(s, cand[s.field], g, true)?.e ?? 0) > 1
            if (baseInBand(s, cand[s.field]) && !drifted) continue
            clean = false
            u.base[s.field] = g ?? null
          }
          u.baseRejects = clean ? 0 : (u.baseRejects ?? 0) + 1
          if (clean) u.goodBase = { ...cand }
          else if (forced) u.goodBase = { ...(u.goodBase ?? {}), ...pickInBand(cand) }
          u.errInfo = {}; u.rangeUntil = 0; u.turnFired = false
          u.stage = 'moving'; u.repStartT = t; u.extreme = p; u.startP = P(u.base[spec.mover.field]) ?? p
          // the most start-ward mover value while at the start = the real start pose (the median
          // baseline already includes the start of the descent: a squat from 175° reads ~151°)
          u.startTop = Math.min(u.startP, u.readyTop ?? u.startP)
          u.reachedEnd = false; u.bounces = 0; u.turn = p; u.turnedBack = false
          u.stab = {}; u.forbiddenFired = new Set(); u.evidenceFired = new Set(); u.errorsSeen = new Set()
          u.minByField = {}; u.maxByField = {}; u.lastProgressT = t; u.gatePass = 0; u.gateFail = 0; u.gateSeen = 0
        }
      } else if (u.stage === 'moving' || u.stage === 'bottom') {
        if (p > u.extreme + 0.5) { u.extreme = p; u.lastProgressT = t }
        if (!u.reachedEnd && p >= endT) {
          u.reachedEnd = true; u.stage = 'bottom'
          // carried on to the full range after all → withdraw an early "go further"
          if (u.rangeUntil > t) { u.rangeUntil = 0; delete u.errInfo.range }
        }
        // bounce = turning back by more than the hysteresis and then going deeper again;
        // tracked separately so it never shrinks the deepest point reached (u.extreme)
        u.turn ??= u.extreme
        if (p > u.turn) u.turn = p
        else if (u.turn - p > M.BOUNCE_HYSTERESIS) { u.turnedBack = true }
        if (u.turnedBack && p > u.turn - 0.5 * M.BOUNCE_HYSTERESIS && p >= u.extreme - 1) { u.bounces++; u.turnedBack = false }
        // turnaround without reaching the range (absolute end band, or the user's own usual
        // range) → "go further" now, not when the rep completes
        // (a decisive reversal — a hitch mid-rep that then carries on isn't a turnaround)
        const turnBack = Math.max(M.TURNAROUND_DEG, M.TURNAROUND_FRACTION * (u.extreme - (u.startP ?? startT)))
        if (!u.turnFired && p < u.extreme - turnBack && u.extreme - startT >= 0.5 * spec.mover.minRom) {
          const myRoms = roms[u.side] ?? []
          const typical = typicalRom(myRoms, u.lastView)
          const romNow = u.extreme - (u.startP ?? startT)
          if (!u.reachedEnd || (typical != null && romNow < personalFraction * typical)) {
            u.rangeUntil = t + M.RANGE_CUE_MS
          }
          u.turnFired = true
        }
        if (p <= startT) {
          const rep = finishRep(u, t, false)
          if (rep) pending.push(rep)
          u.stage = 'ready'; u.readySince = t; u.readyTop = null; u.buf = []
          // back at the start pose: the rep's "go further" cue is resolved (it used to stay up to
          // RANGE_CUE_MS after the turnaround, still showing once the user was back at the start)
          u.rangeUntil = 0
        } else if (t - u.repStartT > (spec.tempo?.maxRepMs ?? 10000) * 2) {
          u.stage = 'idle'; u.buf = []
        }
      }
      u.lastP = p
      const inRep = u.stage === 'moving' || u.stage === 'bottom'
      if (inRep) {
        for (const f of WATCHED) {
          const x = read(a, f, u.side)
          if (!isNum(x)) continue
          u.minByField[f] = Math.min(u.minByField[f] ?? x, x)
          u.maxByField[f] = Math.max(u.maxByField[f] ?? x, x)
        }
        // attempt gate, judged over the second half of the rep (mover past half its range)
        const gate = spec.attemptGate
        if (gate && u.startP != null && Math.abs(p - (u.startTop ?? u.startP)) >= 0.5 * Math.abs(endT - startT)) {
          const ok = gate.when.every((c) => {
            const x = read(a, c.field, u.side)
            if (!isNum(x)) return true                     // not visible → don't block
            const b = u.base?.[c.field.replace('{s}', u.side)] ?? u.base?.[c.field]
            const val = c.rel === 'decrease' ? (isNum(b) ? b - x : null) : c.rel === 'delta' ? (isNum(b) ? Math.abs(x - b) : null) : x
            if (val == null) return true
            return (c.min == null || val >= c.min) && (c.max == null || val <= c.max)
          })
          u.gateSeen++
          if (ok) u.gatePass++
          else u.gateFail++
        }
      }
      const progress = u.startP != null ? (p - startT) / Math.max(1e-6, endT - startT) : 0
      out.units[u.side] = { stage: u.stage, value: v, progress: Math.max(0, Math.min(1.5, progress)) }
      if (u.stage === 'ready') out.atStart = true


      // mover joints are judged by the state machine: green while in the exercise
      const mj = MOVER_JOINTS[fieldFor(spec.mover.field, u.side)] ?? []
      if (u.stage !== 'idle') for (const j of mj) out.jointStates[j] ??= 'ok'

      if (u.stage === 'idle') continue

      // ── stabilizers ──────────────────────────────────────────────────────────
      for (const s of spec.stabilizers ?? []) {
        // every check runs on every frame in the exercise (start pose included); 'bottom'
        // checks are biomechanically specific to the working half of the rep
        const when = s.when ?? 'rep'
        if (when === 'bottom' && !(inRep && progress >= 0.5)) continue
        // rep checks in the start pose only once it's held (START_HOLD_MS): passing through it
        // between reps or while setting up isn't a start position to correct
        if (when === 'rep' && !inRep && !(u.stage === 'ready' && t - (u.readySince ?? t) >= M.START_HOLD_MS)) continue
        if (s.views && view && !s.views.includes(view)) { out.viewNotes.push(s.label); continue }
        // judged only inside a rep in these views (squat knee valgus front-on: not in the standing
        // start pose between reps — no cue, no record, no joint colour there)
        if (s.repOnlyViews && view && s.repOnlyViews.includes(view) && !inRep) continue
        if (s.skipIf && s.skipIf(a)) continue
        // untilProgress (shoulder press elbows_in): judged only inside a rep, up to this share of the range
        if (s.untilProgress != null && !(inRep && progress <= s.untilProgress)) continue
        if (!visibleEnough(s, u.side)) { out.hiddenChecks.push(s.label); continue }
        const val = read(a, s.field, u.side)
        // in the start pose only the absolute band applies (people re-set between reps) — except
        // safety checks, which also compare with the last good start pose. Any other drifted
        // start pose is caught when the rep begins, since it isn't adopted as the baseline.
        const base = inRep ? u.base?.[s.field] : s.safety ? u.goodBase?.[s.field] : null
        const r = stabState(s, val, base, true)
        if (!r) continue
        // accept/reject keeps its per-rep meaning: change from this rep's own start pose (plus
        // max/min limits), in the phase the check is calibrated for — the live layers above
        // and below are stricter on purpose (absolute bands, every frame)
        const st = (u.stab[s.id] ??= { judged: 0, off: 0, worst: 0, severe: 0, offLong: 0, runFrames: 0, runMs: 0 })
        if (inRep && (when !== 'bottom' && s.rejectWhen !== 'bottom' || progress >= 0.5)) {
          const rj = REL_MODES.includes(s.mode) ? stabState(s, val, u.repBase?.[s.field], true, false) : r
          if (rj) {
            st.judged++
            if (rj.e > 1) { st.off++; st.runFrames++; st.runMs += frameDt } else closeRun(s, st)
            st.worst = Math.max(st.worst, rj.e)
          }
          if (rj && s.severe && severePast(s, val, u.repBase?.[s.field], view)) st.severe++
        }
        const joints = jointsOf(s.joints, u.side)
        const key = keyOf(s.id, s.field.includes('{s}') ? u.side : 'body')
        // layer A: joint colour from the unfiltered value with hysteresis — no filter lag;
        // layer B (text) judges the One-Euro-filtered value
        const rawR = stabState(s, readRaw(a, s.field, u.side), base, true) ?? r
        const state = hysteresis(`${key}|${u.side}`, rawR.e, rawR.margin, t, M.JOINT_MIN_FRAMES, s.safety ? 0 : M.JOINT_MARGINAL_MS)
        const textOff = r.e > 1   // (the leaky evidence is the text layer's debounce)
        const severity = s.safety ? 'high' : 'medium'
        const atStart = u.stage === 'ready'
        // layer B: text cue via time-based evidence
        // evidence builds at full speed only when clearly past the limit — a value hovering
        // just over it (landmark noise on good form) takes up to 1 / EVIDENCE_MIN_RATE longer.
        // Safety cues always build at full speed.
        const rate = s.safety ? 1 : Math.min(1, Math.max(M.EVIDENCE_MIN_RATE, (r.e - 1) / M.EVIDENCE_FULL_EXCESS))
        const shown = track(key, textOff, t, {
          key, joints, severity, kind: s.safety ? 'safety' : 'stabilizer', side: u.side,
          message: atStart ? `Fix your starting position: ${s.cue.charAt(0).toLowerCase()}${s.cue.slice(1)}` : s.cue,
        }, rate)
        if (inRep && (state === 'off' || textOff)) {
          const info = (u.errInfo[s.id] ??= { first: t, onMs: 0, runMs: 0, maxRunMs: 0, peak: 0, shown: false, severity })
          if (textOff) { info.onMs += frameDt; info.runMs += frameDt; info.maxRunMs = Math.max(info.maxRunMs, info.runMs) } else info.runMs = 0
          info.peak = Math.max(info.peak, r.e); if (shown) info.shown = true
        } else if (inRep && u.errInfo[s.id]) u.errInfo[s.id].runMs = 0     // the continuous run ended
        for (const j of joints) {
          const cur = out.jointStates[j]
          if (cur === 'off' || cur === 'missing' || (cur === 'warn' && state === 'ok')) continue
          out.jointStates[j] = state
        }
        if (shown || state === 'off') offLabels.add(s.label)
        else out.correctItems.push(s.label)
      }

      // ── forbidden patterns ───────────────────────────────────────────────────
      for (const f of spec.forbidden ?? []) {
        if (f.views && view && !f.views.includes(view)) continue
        if (!visibleEnough(f, u.side)) continue
        const ctx = { side: u.side === 'body' ? 'left' : u.side, inRep, progress, base: u.repBase ?? u.base, view }
        let hit
        try { hit = !!f.test(a, ctx) } catch { hit = false }
        // evidence-only patterns are judged per rep: any hit inside the rep marks it
        if (f.evidenceOnly && hit && inRep) u.evidenceFired.add(f.id)
        const perSide = typeof f.joints === 'function'
        const key = keyOf(f.id, perSide ? u.side : 'body')
        track(key, hit, t, { key, message: f.cue, joints: jointsOf(f.joints, u.side), severity: 'high', kind: 'forbidden', side: u.side })
        // a forbidden pattern says "different movement", not "fix this joint": on raw angles it
        // blips during set-up and transitions, so cue and red joints wait until it's held
        const shown = !!persist[key]?.held
        if (shown) for (const j of jointsOf(f.joints, u.side)) out.jointStates[j] = 'off'
        if (inRep && hit) {
          const info = (u.errInfo[f.id] ??= { first: t, onMs: 0, peak: 1, shown: false, severity: 'high' })
          info.onMs += frameDt; if (shown) info.shown = true
        }
        // evidence of a *different movement* (wrong-exercise detector, rep rejection) needs the
        // pattern held continuously for HELD_MS — the cue above is fast, the verdict is not
        if (shown) {
          activeForbidden.set(key, f)
          if (inRep && !f.evidenceOnly) u.forbiddenFired.add(f.id)
        }
      }
    }

    if (missingBody.length && units.every((u) => out.units[u.side]?.stage === 'missing')) {
      out.status = 'missing'
      const regions = [...new Set(missingBody.map(REGION_OF))]
      out.message = `Move so your ${regions.join(' and ')} ${regions.length > 1 ? 'are' : 'is'} visible`
    } else if (units.every((u) => out.units[u.side]?.stage === 'missing')) {
      out.status = 'missing'
      const req = sides.flatMap((s) => spec.required[s] ?? [])
      const regions = [...new Set(req.filter((i) => !vis(i)).map(REGION_OF))]
      out.message = `Move so your ${regions.join(' and ') || 'body'} ${regions.length > 1 ? 'are' : 'is'} visible`
    } else if (units.every((u) => u.stage === 'idle')) {
      out.status = 'idle'
    }

    // "go further" at the turnaround: an event cue, shown at once for RANGE_CUE_MS
    for (const u of units) {
      if (u.rangeUntil > t) {
        const joints = spec.rangeJoints ? spec.rangeJoints(u.side) : MOVER_JOINTS[fieldFor(spec.mover.field, u.side)] ?? []
        persist[`range_${u.side}`] = { ev: 1e9, lastTrue: t, shown: true, crossT: persist[`range_${u.side}`]?.crossT ?? t,
          error: { key: `range_${u.side}`, message: spec.rangeCue ?? 'Go further — use the full range of motion', joints, severity: 'medium', kind: 'range', side: u.side } }
        for (const j of joints) if (out.jointStates[j] !== 'missing') out.jointStates[j] = 'off'
        ;(u.errInfo.range ??= { first: t, onMs: 1e9, peak: 1, shown: true, severity: 'medium' })
      } else if (persist[`range_${u.side}`] && u.rangeUntil <= t) delete persist[`range_${u.side}`]
    }
    applyEvidence(t)
    // raw state of every check this frame, with the time its current episode began
    out.rawErrors = Object.entries(persist).filter(([, p]) => p.lastTrue === t)
      .map(([key, p]) => ({ key, crossT: p.crossT, joints: p.error.joints ?? [], shown: p.error.kind === 'forbidden' ? p.held : p.shown }))

    // dedupe shown errors (body-level checks may be raised by both arm units)
    const seen = new Set()
    for (const p of Object.values(persist)) {
      if (!(p.error.kind === 'forbidden' ? p.held : p.shown) || seen.has(p.error.key)) continue
      seen.add(p.error.key)
      out.errors.push(p.error)
    }
    out.structural = activeForbidden.size > 0
    // ✓ only for checks actually judged this frame and ok on every unit
    out.correctItems = [...new Set(out.correctItems)].filter((l) => !offLabels.has(l))
    flushPending(t, out.repEvents)
    out.viewNotes = [...new Set(out.viewNotes)]
    out.hiddenChecks = [...new Set(out.hiddenChecks)]
    if (out.status === 'ok' && out.hiddenChecks.length) {
      out.message = `Can't check ${out.hiddenChecks.slice(0, 2).join(' / ').toLowerCase()} — move so your whole body is visible`
    }
    return out
  }

  /** No body in frame: pause everything; the next appearance starts from a fresh baseline. */
  function onNoPose(t) {
    const out = { status: 'missing', message: 'Step into the camera view', view: null, units: {}, jointStates: {}, errors: [],
      correctItems: [], repEvents: [], motion: 0, progressing: false, atStart: false, structural: false, viewNotes: [], hiddenChecks: [] }
    for (const u of units) {
      u.missingSince ??= t
      if (t - u.missingSince >= M.MISSING_RESET_MS) { u.stage = 'idle'; u.buf = [] }
    }
    lastFrame = null; lastT = t; motion = 0; speeds = {}; motionSmooth = {}; motionHist = []
    flushPending(t, out.repEvents)
    return out
  }

  /** Emit any rep still waiting for a possible second-arm merge (end of set / session). */
  function flush(t) {
    const out = []
    flushPending(t ?? Infinity, out, true)
    return out
  }

  /** Low-FPS forgiveness (CLAUDE.md: FPS < 15 → widen thresholds by 5°) without resetting the set. */
  function setWiden(deg) { widen = deg ?? 0; applyWiden() }

  return { onFrame, onNoPose, flush, reset, setWiden, stats: () => ({ ...totals, byReason: { ...totals.byReason } }), spec }
}
