/**
 * Continuous wrong-exercise / "movement changed" detection. Runs for the whole session —
 * a correct first rep never switches it off — using a sliding window of recent evidence.
 *
 *   const d = createMismatchDetector('dumbbell_bicep_curl')
 *   const m = d.onFrame(angles, visibility, tMs, selectedFrameResult, classifierPrediction)
 *   m.active, m.name, m.message, m.deviatingJoints
 *
 * Evidence (MISMATCH constants):
 *   1. the selected exercise's validator (strongest): significant motion that doesn't fit
 *      its spec (movers not progressing, or a forbidden pattern) for MISFIT_MS within the
 *      window, or STRUCTURAL_REPS consecutive structurally invalid rep attempts
 *   2. every other selectable exercise's validator, run in the background on the same
 *      angles: a valid rep there while the selected one has none names the candidate
 *   3. the classifier (one model, video-trained for squat / curl / push-up / side bend / row):
 *      breaks ties between candidates at ≥ CLASSIFIER_NAME_MIN, and — while moving with no
 *      valid selected rep in the window — confidently naming another exercise (≥
 *      CLASSIFIER_EVIDENCE_MIN) on frames that don't fit the selected spec or that the selected
 *      validator counts as inside a rep, for CLASSIFIER_MS of the window, is a trigger —
 *      in squat / curl sessions only (CLASSIFIER_TRIGGER; deadlift / hip thrust are trained
 *      on Kaggle frame sequences, not the video dataset). Never evidence during rest.
 * Names are only ever selectable exercises; anything else becomes a generic message.
 *   4. the selected exercise's signature (movementSpecs `signature`): moving for
 *      SIGNATURE_MS without its defining joints travelling minRange is misfit — in any view
 * Motion gate: no mismatch while resting / setting up (motion energy < MOTION_MIN), and
 * none at all before the detector is ARMED — the user attempted a rep, or held the start
 * pose still for ARM_STILL_MS (walking into place / adjusting the camera isn't a mismatch).
 * Orientation gate: an exercise is only named while the torso fits it — a horizontal exercise
 * (push-up, hip thrust) never while the body is upright.
 * Mismatch time = time a mismatch is ACTIVE; one that ends by resting ends when the rest began.
 * ENGAGED gate: evidence and triggers only while the user is exercising — a selected-exercise
 * rep attempt within ENGAGE_MS, ≥ OTHER_REPS_TO_ENGAGE valid reps of another exercise within
 * the double window, or SUSTAINED_MOVE_MS of continuous movement. Standing, walking,
 * fidgeting, getting into position and resting between sets are never evidence.
 * Recovery: one valid rep of the selected exercise that mostly fit its spec (misfit share <
 * RECOVER_MAX_MISFIT), or RECOVER_FIT_MS of fitting motion.
 * On activation it reports evidenceStartT: no rep that ended after it may count. A rep that
 * completes on the frame it ends (recoveredNow) was performed during it and doesn't count.
 *
 * Pure: no React. Angles and landmarks never leave the browser.
 */
import { createMovementValidator } from './movementValidator'
import { MOVEMENT_SPECS, SELECTABLE_EXERCISES } from './movementSpecs'
import { MISMATCH as X } from './constants'
import { isVisibleExercise } from './exerciseCatalog'

const MOVER_JOINTS_BY_TYPE = {
  squat: [23, 24, 25, 26, 27, 28],
  deadlift: [11, 12, 23, 24, 25, 26],
  dumbbell_bicep_curl: [11, 12, 13, 14, 15, 16],
  hip_thrust: [23, 24, 25, 26],
  pushup: [11, 12, 13, 14, 15, 16],
  dumbbell_side_bend: [11, 12, 23, 24],
  dumbbell_bent_over_row: [11, 12, 13, 14, 15, 16],
  dumbbell_shoulder_press: [11, 12, 13, 14, 15, 16],   // added 2026-12-05
}

const SQUAT_KNEE_MAX = 95
const HORIZONTAL = new Set(['pushup', 'hip_thrust'])
// the more bent elbow this frame (nameGate.maxElbow), null if neither is seen
const minElbow = (a) => { const v = [a?.leftElbowAngle, a?.rightElbowAngle].filter((x) => typeof x === 'number' && !Number.isNaN(x)); return v.length ? Math.min(...v) : null }
const median = (xs) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null }

export function createMismatchDetector(selectedType, opts = {}) {
  const others = (opts.others ?? SELECTABLE_EXERCISES).filter((t) => t !== selectedType && MOVEMENT_SPECS[t])
  const label = (t) => MOVEMENT_SPECS[t]?.label ?? t
  let activeSince = 0, clsSeen = false
  // signature: the selected exercise's defining joints must travel while the user moves
  const signature = MOVEMENT_SPECS[selectedType]?.signature ?? []
  let sigHist = []
  let bg, frames, selReps, otherReps, active, name, episodes, consecutiveStructural, lowMotionSince, seenStartPose, armed, stillStartSince
  let lastSelAttemptT, movingSince, lastStructT, structBouts, lastStructFrameT

  function reset() {
    bg = Object.fromEntries(others.map((t) => [t, createMovementValidator(t, opts.validatorOpts)]))
    frames = []                 // { t, dt, misfit, fit }
    selReps = []                // { t, valid, structural }
    otherReps = {}              // type → [t of valid reps]
    active = false; name = null; episodes = []; consecutiveStructural = 0; lowMotionSince = null; seenStartPose = false
    armed = false; stillStartSince = null
    lastSelAttemptT = null; movingSince = null; lastStructT = null; structBouts = []; lastStructFrameT = null
    sigHist = []
  }
  reset()

  const windowSum = (key, t, span = X.WINDOW_MS) => frames.reduce((s, f) => (f.t > t - span && f[key] ? s + f.dt : s), 0)

  function candidates(t) {
    const c = []
    for (const [type, ts] of Object.entries(otherReps)) {
      const n = ts.filter((x) => x > t - X.WINDOW_MS).length
      if (n) c.push({ type, n, last: Math.max(...ts) })
    }
    return c.sort((a, b) => b.n - a.n || b.last - a.last)
  }

  /** Orientation gate: does the torso over the recent window fit exercise `type`? A horizontal
   *  exercise needs a mostly horizontal torso; others must sit in their posture envelope. */
  function postureFits(type, t) {
    // posture gate (spec nameGate): a row is only named with standing support, a push-up only
    // prone — never "row" while in a plank. Legs not seen: a row is named only while the torso
    // is clearly not horizontal
    const gate = MOVEMENT_SPECS[type]?.nameGate?.legIncline
    if (gate) {
      const leg = median(frames.filter((f) => f.t > t - X.NAME_POSTURE_MS && typeof f.leg === 'number').map((f) => f.leg))
      if (leg != null && ((gate[0] != null && leg < gate[0]) || (gate[1] != null && leg > gate[1]))) return false
      if (leg == null && gate[1] != null) {
        const incNow = median(frames.filter((f) => f.t > t - X.NAME_POSTURE_MS && typeof f.inc === 'number').map((f) => f.inc))
        if (incNow == null || incNow >= X.HORIZONTAL_MIN_INCLINE) return false
      }
    }
    // elbow gate (spec nameGate.maxElbow — the shoulder press, 2026-12-05): named only if an elbow was bent to at least
    // this angle in the window. Arms raised straight overhead (jumping jacks, raises) aren't a press
    const maxElbow = MOVEMENT_SPECS[type]?.nameGate?.maxElbow
    if (maxElbow != null && !frames.some((f) => f.t > t - X.WINDOW_MS && f.elbow != null && f.elbow <= maxElbow)) return false
    const inc = median(frames.filter((f) => f.t > t - X.NAME_POSTURE_MS && typeof f.inc === 'number').map((f) => f.inc))
    if (inc == null) return !HORIZONTAL.has(type) && isVisibleExercise(type)
    if (!isVisibleExercise(type)) return false        // hidden exercises are detected, never named
    if (HORIZONTAL.has(type)) return inc >= X.HORIZONTAL_MIN_INCLINE
    const env = MOVEMENT_SPECS[type]?.postureEnvelope?.incline
    return !env || (inc >= env[0] - X.NAME_POSTURE_MARGIN && inc <= env[1] + X.NAME_POSTURE_MARGIN)
  }

  /** Most frequent confident classifier label in the window (≥ half the CLASSIFIER_MS). */
  function classifierName(t) {
    const n = {}
    for (const f of frames) if (f.t > t - X.WINDOW_MS && f.clsOther && postureFits(f.clsOther, t)) n[f.clsOther] = (n[f.clsOther] ?? 0) + f.dt
    const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]
    return best && best[1] >= 0.5 * X.CLASSIFIER_MS ? best[0] : null
  }

  function pickName(t, classifier) {
    let c = candidates(t).filter((x) => postureFits(x.type, t))
    if (!c.length) return classifierName(t)
    // Squat and deadlift specs overlap (floor deadlifts bend the knees a lot), so when both
    // accept the movement the deepest knee bend in the window decides: < 95° → squat.
    const types = c.map((x) => x.type)
    if (types.includes('squat') && types.includes('deadlift')) {
      const minKnee = Math.min(...frames.filter((f) => f.knee != null).map((f) => f.knee))
      c = c.filter((x) => x.type !== (minKnee < SQUAT_KNEE_MAX ? 'deadlift' : 'squat'))
    }
    if (c.length > 1 && classifier && classifier.confidence >= X.CLASSIFIER_NAME_MIN) {
      const hit = c.find((x) => x.type === classifier.label)
      if (hit) return hit.type
    }
    return c[0].type
  }

  function signatureMiss(angles, t, moving) {
    if (!signature.length) return false
    sigHist.push({ t, a: angles, moving })
    while (sigHist.length && sigHist[0].t < t - X.SIGNATURE_MS) sigHist.shift()
    if (!sigHist.length || t - sigHist[0].t < X.SIGNATURE_MS * 0.9) return false
    if (sigHist.filter((h) => h.moving).length < 0.8 * sigHist.length) return false
    const range = (field) => {
      const fields = field.includes('{s}') ? ['left', 'right'].map((s) => field.replace('{s}', s)) : [field]
      let best = 0
      for (const f of fields) {
        const v = sigHist.map((h) => h.a?.[f]).filter((x) => typeof x === 'number' && !Number.isNaN(x))
        if (v.length >= 0.5 * sigHist.length) best = Math.max(best, Math.max(...v) - Math.min(...v))
        else return Infinity     // not enough data → no evidence
      }
      return best
    }
    return signature.some((g) => range(g.field) < g.minRange)
  }

  function onFrame(angles, visibility, t, sel, classifier = null) {
    let activatedNow = false, evidenceStartT = null, recoveredNow = false
    const prev = frames.at(-1)
    const dt = prev ? Math.min(200, t - prev.t) : 33
    const paused = !sel || sel.status === 'missing' || sel.status === 'wrong_view'

    // background validators (cheap — the angles are already computed)
    for (const [type, v] of Object.entries(bg)) {
      const o = angles ? v.onFrame(angles, visibility, t) : v.onNoPose(t)
      for (const r of o.repEvents) if (r.valid) (otherReps[type] ??= []).push(r.endT ?? t)
    }

    for (const r of sel?.repEvents ?? []) {
      // structurally a different movement: rejected as such, or (valid or not) marked by an
      // evidence-only pattern, e.g. a squat-shaped bottom during a deadlift
      const forb = MOVEMENT_SPECS[selectedType]?.forbidden ?? []
      // corroboration: the classifier names that exercise on ≥ CORROBORATE_SHARE of the rep's
      // frames (before the model has loaded: that exercise's spec accepted a rep in the window)
      const corroborated = (id) => {
        const need = forb.find((f) => f.id === id)?.corroborate
        if (!need) return true
        if (!clsSeen) return (otherReps[need] ?? []).some((x) => x > t - X.WINDOW_MS)
        const span = frames.filter((f) => f.t >= (r.startT ?? t) && f.t <= (r.endT ?? t) && f.clsSeen)
        return span.length > 0 && span.filter((f) => f.cls === need).length / span.length >= X.CORROBORATE_SHARE
      }
      const evidence = (r.evidence ?? []).filter(corroborated)
      const structural = (!r.valid && r.reasons?.includes('different_movement')) || evidence.length > 0
      selReps.push({ t, startT: r.startT ?? t, endT: r.endT ?? t, valid: r.valid && !evidence.length, structural, evidence: evidence.length > 0 })
      // only a real attempt at the selected exercise engages the detector — one that is itself
      // a different movement (a hand raised to the face read as an arm-raise "curl") doesn't
      if (!structural) { lastSelAttemptT = t; movingSince = null }
      consecutiveStructural = structural ? consecutiveStructural + 1 : 0
    }

    const moving = (sel?.motion ?? 0) >= X.MOTION_MIN
    // ── engaged? (setup, walking, rest and fidgeting between sets are never evidence) ──
    // continuous movement WITHOUT a real selected attempt (a set is continuous movement too —
    // the clock restarts at every real rep, so walking off after a set doesn't inherit it)
    movingSince = moving ? (movingSince ?? t) : null
    const otherRecent = Object.values(otherReps).reduce((n, ts) => n + ts.filter((x) => x > t - X.WINDOW_MS * 2).length, 0)
    // right after real attempts (a mid-set switch) one other-exercise rep engages; from cold
    // (setup, between sets) it takes OTHER_REPS_TO_ENGAGE
    const recentlyExercising = lastSelAttemptT != null && t - lastSelAttemptT <= X.RECENT_EXERCISE_MS
    // …and a different movement that KEEPS hitting a forbidden pattern stays engaged (front raises
    // after curls); one brief hit — standing up out of a plank — doesn't chain on
    const engaged = (lastSelAttemptT != null && t - lastSelAttemptT <= X.ENGAGE_MS) ||
      (lastStructT != null && t - lastStructT <= X.ENGAGE_MS) ||
      otherRecent >= (recentlyExercising ? 1 : X.OTHER_REPS_TO_ENGAGE) ||
      (movingSince != null && t - movingSince >= X.SUSTAINED_MOVE_MS)
    // posture envelope: torso orientation far outside the selected exercise's range (e.g.
    // lying horizontal with a curl selected). Works even while the validator is paused —
    // a hidden-legs push-up with squat selected otherwise left detection blind.
    const envSpec = MOVEMENT_SPECS[selectedType]?.postureEnvelope
    const torsoSeen = [11, 12, 23, 24].every((i) => (visibility?.[i] ?? 0) >= 0.5)
    const inc = angles?.trunkInclineDeg, chest = angles?.chestUpDeg, leg = angles?.legInclineDeg
    const outside = (v, r) => typeof v === 'number' && r && (v < r[0] || v > r[1])
    // armed only once the user has been seen in this exercise's start pose: getting into
    // position (standing → plank) passes through other postures and isn't a mismatch
    if (sel?.atStart) seenStartPose = true
    const outsidePosture = !!envSpec && torsoSeen &&
      (outside(inc, envSpec.incline) || outside(chest, envSpec.chestUp) || outside(leg, envSpec.legIncline))
    const offEnvelope = engaged && seenStartPose && moving && outsidePosture

    // motion-pattern evidence only in views where it's reliable for this exercise
    const motionOk = sel?.motionEvidenceOk !== false
    const sigMiss = signatureMiss(angles, t, moving)
    const misfit = engaged && !paused && moving && ((motionOk && !sel.progressing) || sel.structural || sigMiss)
    // only on frames that don't fit the selected spec, or that the selected validator counts
    // as inside a rep (the classifier was trained on in-rep frames — between reps, standing
    // or setting up, it isn't evidence)
    const selInRep = Object.values(sel?.units ?? {}).some((u) => u.stage === 'moving' || u.stage === 'bottom')
    // with a movement signature (squat), the classifier only counts when the signature is missed
    // too — a goblet squat (elbows bent at the chest) isn't read as a curl while the knees travel
    const clsOther = engaged && !paused && moving && (misfit || selInRep) && (!signature.length || sigMiss) && X.CLASSIFIER_TRIGGER.includes(selectedType) && classifier &&
      classifier.label !== selectedType && classifier.confidence >= X.CLASSIFIER_EVIDENCE_MIN &&
      MOVEMENT_SPECS[classifier.label] ? classifier.label : null
    const fit = !paused && moving && sel.progressing && !sel.structural
    const structural = engaged && !paused && moving && sel.structural
    // REPEATED hits — separate bouts, ≥ 2 within the window — keep the detector engaged
    // a new bout only after a real gap (landmark noise flickering one hit on / off isn't two)
    if (structural && (lastStructFrameT == null || t - lastStructFrameT > X.BOUT_GAP_MS)) structBouts.push(t)
    if (structural) lastStructFrameT = t
    structBouts = structBouts.filter((x) => x > t - X.WINDOW_MS)
    if (structural && structBouts.length >= X.REPEAT_BOUTS) lastStructT = t
    if (classifier) clsSeen = true
    const cls = classifier && classifier.confidence >= X.CLASSIFIER_EVIDENCE_MIN ? classifier.label : null
    frames.push({ t, dt, misfit, fit, structural, offEnvelope, clsOther, sigMiss: engaged && !paused && sigMiss, cls, clsSeen: !!classifier,
      knee: typeof angles?.avgKneeAngle === 'number' ? angles.avgKneeAngle : null, elbow: minElbow(angles), inc: typeof inc === 'number' ? inc : null,
      leg: typeof leg === 'number' && !Number.isNaN(leg) ? leg : null, outsidePosture })
    while (frames.length && frames[0].t < t - X.WINDOW_MS) frames.shift()
    while (selReps.length && selReps[0].t < t - X.WINDOW_MS * 2) selReps.shift()
    for (const k of Object.keys(otherReps)) otherReps[k] = otherReps[k].filter((x) => x > t - X.WINDOW_MS * 2)

    lowMotionSince = moving ? null : (lowMotionSince ?? t)
    // armed once the user attempted a rep or held the start pose still — setup isn't evidence
    if ((sel?.repEvents ?? []).length) armed = true
    stillStartSince = sel?.atStart && !moving ? (stillStartSince ?? t) : null
    if (stillStartSince != null && t - stillStartSince >= X.ARM_STILL_MS) armed = true
    const selValidInWindow = selReps.some((r) => r.valid && r.t > t - X.WINDOW_MS)
    const firstMisfit = frames.find((f) => f.t > t - X.WINDOW_MS && f.misfit)
    // only where misfit is backed by a movement signature (squat, deadlift, row); elsewhere a
    // valid rep anywhere in the window still blocks
    const selValidSinceMisfit = signature.length ? selReps.some((r) => r.valid && r.t >= (firstMisfit?.t ?? t)) : selValidInWindow
    const misfitMs = windowSum('misfit', t)

    if (!active) {
      const cand = candidates(t)
      // right after exercising, a GENERIC trigger (misfit, posture, signature, forbidden pattern)
      // also needs positive evidence of a REPEATED other movement — a completed valid rep of
      // another exercise, or forbidden hits in ≥ REPEAT_BOUTS separate bouts. Getting up out of a
      // plank / a hinge, walking off and reaching for End are one-offs (they can look like half
      // a squat or one arm reach) — never enough on their own.
      const otherSignal = cand.length > 0 || structBouts.length >= X.REPEAT_BOUTS
      const genericOk = !recentlyExercising || otherSignal
      // just LEFT the exercise's posture (stood up out of the plank): plain misfit needs the same
      // repeated evidence; still in posture (or an upright exercise, walking off stays inside
      // its range), misfit triggers as before
      const leftPosture = frames.filter((f) => f.t > t - X.NAME_POSTURE_MS).filter((f) => f.outsidePosture).length >
        0.5 * frames.filter((f) => f.t > t - X.NAME_POSTURE_MS).length
      const trigger =
        // (not right after a valid rep: standing up / walking off after a good set isn't a switch)
        windowSum('offEnvelope', t) >= X.ENVELOPE_MS && !selValidInWindow && genericOk ? 'posture_envelope'
          : consecutiveStructural >= X.STRUCTURAL_REPS ? 'structural_reps'
          // (right after exercising, ONE forbidden hit — getting up out of a plank / a hinge,
          // reaching for End — is leaving the exercise; repeated bouts or another exercise's rep
          // make it a different movement)
          : windowSum('structural', t) >= X.STRUCTURAL_MS && genericOk ? 'forbidden_pattern'
            : misfitMs >= X.MISFIT_MS && (genericOk || !leftPosture) ? 'motion_misfit'
              // (blocked only by a valid selected rep that ended after the misfit began — a valid
              // rep just before switching doesn't hold the alert back for the whole window)
              : cand.length > 0 && !selValidSinceMisfit && misfitMs >= X.MISFIT_WITH_CANDIDATE_MS ? 'other_exercise'
                : !selValidInWindow && windowSum('clsOther', t) >= X.CLASSIFIER_MS ? 'classifier'
                  // the movement signature missed (rare on the real exercise: ~0.5% of windows)
                  : MOVEMENT_SPECS[selectedType]?.signatureTrigger && !selValidSinceMisfit && genericOk && windowSum('sigMiss', t) >= X.SIGNATURE_TRIGGER_MS ? 'signature'
                  : null
      if (trigger && armed && engaged && (!paused || trigger === 'posture_envelope')) {
        active = true; activeSince = t; name = pickName(t, classifier)
        // the evidence that triggered it started at the first flagged frame in the window —
        // reps that ended since then belong to the other movement (the session revokes them)
        const ev = frames.find((f) => f.t > t - X.WINDOW_MS && (f.misfit || f.structural || f.offEnvelope || f.clsOther || f.sigMiss))
        evidenceStartT = ev ? ev.t : t
        if (trigger === 'structural_reps') {
          const run = selReps.slice(-consecutiveStructural)
          if (run.length) evidenceStartT = Math.min(evidenceStartT, run[0].startT)
        }
        activatedNow = true
        episodes.push({ start: t, end: null, name, trigger, evidenceStart: evidenceStartT })
      }
    } else {
      // a valid selected rep ends it only if the rep mostly fit the selected spec — a movement
      // that merely passes once in a while (an arm wave read as one curl) doesn't
      const fitRep = (r) => {
        const fs = frames.filter((f) => f.t >= (r.startT ?? t) && f.t <= (r.endT ?? t) && f.dt)
        const moving = fs.filter((f) => f.misfit || f.fit)
        return !moving.length || moving.filter((f) => f.misfit).length / moving.length < X.RECOVER_MAX_MISFIT
      }
      // fitting motion counts only after the mismatch started (frames before it are the evidence)
      const fitSince = frames.reduce((a, f) => (f.t > activeSince && f.fit ? a + f.dt : a), 0)
      // …and not while the other movement is still being confirmed (another exercise's valid
      // rep, or a structurally different selected rep, within RECOVER_FIT_MS)
      const otherStill = Object.values(otherReps).some((ts) => ts.some((x) => x > t - X.RECOVER_FIT_MS)) ||
        selReps.some((r) => r.structural && r.t > t - X.RECOVER_FIT_MS)
      const recovered = selReps.some((r) => r.t === t && r.valid && fitRep(r)) || (fitSince >= X.RECOVER_FIT_MS * 0.9 && !otherStill)
      const rested = lowMotionSince != null && t - lowMotionSince >= X.MISFIT_MS
      if (recovered || rested) {
        active = false; name = null; consecutiveStructural = 0; recoveredNow = true
        // resting isn't mismatch time: it ended when the rest began
        const ep = episodes.at(-1); if (ep) ep.end = rested && !recovered ? lowMotionSince : t
        frames = frames.map((f) => ({ ...f, misfit: false, structural: false, offEnvelope: false, clsOther: null, sigMiss: false }))
      } else {
        const n = pickName(t, classifier)
        if (n) { name = n; const ep = episodes.at(-1); if (ep && !ep.name) ep.name = n }
      }
    }

    const selLabel = label(selectedType)
    const message = !active ? null
      : name ? `This looks like ${label(name)}, not ${selLabel}`
        : `This doesn't match a ${selLabel}. Check your form or switch exercise.`
    const off = Object.entries(sel?.jointStates ?? {}).filter(([, s]) => s === 'off').map(([j]) => +j)
    const deviatingJoints = active ? [...new Set([...off, ...(name ? MOVER_JOINTS_BY_TYPE[name] ?? [] : [])])] : []

    return {
      active, name, message, deviatingJoints,
      // on the frame a mismatch starts: when its evidence began (reps ending after it are revoked)
      activatedNow, evidenceStartT,
      // on the frame it ends: reps completed on this frame were performed during it (not counted)
      recoveredNow,
      engaged,
      evidence: {
        trigger: active ? episodes.at(-1)?.trigger ?? null : null, bouts: structBouts.length,
        armed, engaged,
        misfitMs: Math.round(misfitMs), structuralMs: Math.round(windowSum('structural', t)), consecutiveStructural, selValidInWindow,
        candidates: candidates(t).map((c) => `${c.type}×${c.n}`), motion: Math.round(sel?.motion ?? 0),
        classifier: classifier ? `${classifier.label} ${classifier.confidence.toFixed(2)}` : null,
      },
    }
  }

  function telemetry(t) {
    const eps = episodes.map((e) => ({ ...e, end: e.end ?? t, durationMs: (e.end ?? t) - e.start, label: e.name ? label(e.name) : null }))
    return { count: eps.length, totalMs: eps.reduce((s, e) => s + e.durationMs, 0), episodes: eps }
  }

  return { onFrame, reset, telemetry }
}
