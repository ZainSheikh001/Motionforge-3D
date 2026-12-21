/**
 * Per-session orchestration for the live workout page: movement validator + continuous
 * wrong-exercise detector + classifier tie-break + one-cue-at-a-time feedback + rep log.
 * LiveWorkoutPage only wires its output to the UI.
 *
 *   const s = createMovementSession('dumbbell_bicep_curl', { classify: classifyExercise })
 *   const fr = s.onFrame(angles, visibility, tMs)   // every frame while the set is running
 *   s.summary(tMs)                                  // at the end of the session
 *
 * Pure: no React / DOM. Nothing here leaves the browser.
 */
import { createMovementValidator } from './movementValidator'
import { createMismatchDetector } from './movementMismatch'
import { sessionInjury } from './injuryRisk'
import { createRepTimer } from './repTiming'
import { MOVEMENT as M, MISMATCH as X, SYNC, REP_REJECT_LABELS, MOVEMENT_STAGE_HINTS } from './constants'
import { MOVEMENT_SPECS } from './movementSpecs'

/** Cue priority: safety > forbidden pattern > stabilizer > range. */
const KIND_RANK = { safety: 0, forbidden: 1, stabilizer: 2, range: 3 }
const STAGE_RANK = { bottom: 3, moving: 2, ready: 1, idle: 0, missing: -1 }
const rank = (e) => KIND_RANK[e.kind] ?? 3
const LATENCY_KEEP = 50
const pct = (xs, p) => { const v = [...xs].sort((a, b) => a - b); return v.length ? Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]) : null }

export function createMovementSession(exerciseType, opts = {}) {
  // spec.rangeHintGuard (shoulder press): no "Full range reached" while an arm's "go further" cue is up
  const guardHint = !!MOVEMENT_SPECS[exerciseType]?.rangeHintGuard
  const hintStage = (stage, errors) => (guardHint && stage === 'bottom' && errors.some((e) => e.kind === 'range') ? 'moving' : stage)
  const classify = opts.classify ?? null
  let validator, mismatch, reps, validCount, rejectedCount, banner, cue, lastT, episodes, latencies
  let errorCounts, shownPrev, viewFrames, frameStats, injury, injuryKey
  // real per-rep time (utils/repTiming.js): a measurement on the validator's output, never an input to it
  let timer, untimed

  function reset() {
    validator = createMovementValidator(exerciseType, { widenDeg: opts.widenDeg ?? 0 })
    timer = createRepTimer(exerciseType); untimed = new Map()
    mismatch = createMismatchDetector(exerciseType)
    reps = []; validCount = 0; rejectedCount = 0; banner = null; cue = null; lastT = 0
    episodes = {}; latencies = []
    errorCounts = {}; shownPrev = new Set(); viewFrames = {}
    injury = sessionInjury({ exercise: exerciseType }); injuryKey = ''
    frameStats = { total: 0, out: 0, moving: 0 }   // session outcome: still / out of frame
  }

  /** Live-feedback latency per error episode, from the raw threshold crossing to: a joint of
   *  that check turning red, the error being shown, the error being THE cue. Debug overlay only. */
  function trackLatency(raw, jointStates, shownKeys, cueKey, t) {
    const live = new Set()
    for (const r of raw ?? []) {
      live.add(r.key)
      const ep = (episodes[r.key] ??= { crossT: r.crossT, joint: null, shown: null, cue: null })
      if (ep.joint == null && r.joints.some((j) => jointStates[j] === 'off')) ep.joint = t - ep.crossT
      if (ep.shown == null && shownKeys.has(r.key)) ep.shown = t - ep.crossT
      if (ep.cue == null && cueKey === r.key) ep.cue = t - ep.crossT
    }
    for (const [key, ep] of Object.entries(episodes)) {
      if (live.has(key) || shownKeys.has(key)) continue
      if (ep.shown != null) { latencies.push(ep); if (latencies.length > LATENCY_KEEP) latencies.shift() }
      delete episodes[key]
    }
  }
  function latencyStats() {
    const of = (k) => latencies.map((e) => e[k]).filter((x) => x != null)
    return { n: latencies.length, joint: [pct(of('joint'), 0.5), pct(of('joint'), 0.95)],
      shown: [pct(of('shown'), 0.5), pct(of('shown'), 0.95)], cue: [pct(of('cue'), 0.5), pct(of('cue'), 0.95)] }
  }
  reset()

  /** Turns validator rep events into stored reps; anything during a mismatch is rejected. */
  function logReps(events, mm, t) {
    const added = []
    for (const e of events) {
      // a "different movement" attempt while the user isn't exercising at all (setting up,
      // fidgeting before the first rep) is not an attempt — it would only drag the score down
      if (!e.valid && e.reasons?.includes('different_movement') && !mm.active && mm.engaged === false) continue
      const counted = e.valid && !mm.active && !mm.recoveredNow
      const reason = counted ? null : mm.active || mm.recoveredNow ? 'different_movement' : e.reason
      const rep = {
        rep_number: counted ? ++validCount : null,
        valid: counted,
        rejected_reason: reason,
        accuracy_score: counted ? e.accuracy : Math.min(e.accuracy, mm.active || mm.recoveredNow ? M.FORBIDDEN_PENALTY : e.accuracy),
        duration_ms: Math.round(e.durationMs ?? 0),
        end_t: e.endT ?? t,
        depth_degrees: e.rom ?? 0,
        // the mover's value at the turnaround (min knee for a squat, max hip for a hip thrust…)
        key_metric: e.peak ?? null,
        extra: exerciseType === 'squat' && e.minHip != null ? { min_hip_angle: e.minHip } : null,
        errors_detected: e.errors ?? [],
        // when each error first appeared in the rep (ms from rep start) and how far past its
        // limit it went (1.0 = at the limit) — scores only, no angles or landmarks
        errors_detail: (e.errorsDetail ?? []).map((d) => ({ key: d.key, first_seen_ms: d.firstSeenMs, peak: d.peak, duration_ms: d.durationMs ?? null })),
        side: e.side,
        t,
      }
      if (!counted) {
        rejectedCount++
        banner = { text: `Rep not counted: ${REP_REJECT_LABELS[reason] ?? reason}`, until: t + M.REJECT_BANNER_MS }
      }
      // only counted reps get a time; it lands in rep.extra once the rest after the rep is known
      if (counted) untimed.set(rep, timer.segmentsFor(e))
      reps.push(rep)
      added.push(rep)
    }
    return added
  }

  /** Reps whose time became known: extra.time_ms / up_ms / down_ms / step_ms (the summary and History read these). */
  function applyTimes() {
    const timed = []
    for (const [rep, segs] of untimed) {
      if (!segs.length) { untimed.delete(rep); continue }
      const tm = timer.timeOf(segs)
      if (!tm) continue
      rep.extra = { ...(rep.extra ?? {}), ...tm }
      untimed.delete(rep)
      timed.push(rep)
    }
    return timed
  }

  /** A mismatch just started: reps that ended while its evidence was building up belonged to
   *  the other movement — they no longer count. Returns the revoked reps. */
  function revoke(fromT, t) {
    const out = []
    for (const r of reps) {
      if (!r.valid || r.end_t < fromT) continue
      r.valid = false; r.rep_number = null; r.rejected_reason = 'different_movement'
      r.accuracy_score = Math.min(r.accuracy_score, M.FORBIDDEN_PENALTY)
      validCount--; rejectedCount++
      out.push(r)
    }
    if (out.length) banner = { text: `Rep not counted: ${REP_REJECT_LABELS.different_movement}`, until: t + M.REJECT_BANNER_MS }
    return out
  }

  /** One cue at a time, by priority; a shown cue holds for CUE_ROTATE_MS unless it clears
   *  or something more important appears, then rotates among equally important cues. */
  function pickCue(errors, t) {
    if (!errors.length) { cue = null; return null }
    const sorted = [...errors].sort((a, b) => rank(a) - rank(b))
    const top = sorted[0]
    const current = cue && errors.find((e) => e.key === cue.key)
    if (!current || rank(top) < rank(current)) { cue = { key: top.key, since: t }; return top }
    if (t - cue.since < M.CUE_ROTATE_MS) return current
    const peers = sorted.filter((e) => rank(e) === rank(current))
    const next = peers[(peers.findIndex((e) => e.key === current.key) + 1) % peers.length]
    cue = { key: next.key, since: t }
    return next
  }

  function onFrame(angles, visibility, t) {
    lastT = t
    const o = validator.onFrame(angles, visibility, t)
    timer.onFrame(o.units, t, angles)
    const cls = classify && angles ? classify(angles) : null
    const mm = mismatch.onFrame(angles, visibility, t, o, cls)
    const newReps = logReps(o.repEvents, mm, t)
    const revokedReps = mm.activatedNow ? revoke(mm.evidenceStartT, t) : []
    const timedReps = applyTimes()

    const errors = mm.active
      ? [{ key: 'exercise_mismatch', message: mm.message, severity: 'high', kind: 'forbidden', joints: mm.deviatingJoints }]
      : o.errors
    const jointStates = { ...o.jointStates }
    if (mm.active) for (const j of mm.deviatingJoints) jointStates[j] = 'off'

    const stage = Object.values(o.units).map((u) => u.stage)
      .sort((a, b) => (STAGE_RANK[b] ?? 0) - (STAGE_RANK[a] ?? 0))[0] ?? 'idle'
    const scored = reps.length ? Math.round(reps.reduce((s, r) => s + r.accuracy_score, 0) / reps.length) : null
    const picked = pickCue(errors, t)
    // session-level error counts: rising edges of shown errors (a fault held for 3 s counts once)
    const shownNow = new Set(o.errors.map((e) => e.key))
    for (const k of shownNow) if (!shownPrev.has(k) && !mm.active) errorCounts[k] = (errorCounts[k] ?? 0) + 1
    shownPrev = shownNow
    // running session injury risk — recomputed only when an error or a rep was added
    const ik = `${JSON.stringify(errorCounts)}|${reps.length}`
    if (ik !== injuryKey) { injuryKey = ik; injury = sessionInjury({ exercise: exerciseType, errorCounts, reps }) }
    if (o.view) viewFrames[o.view] = (viewFrames[o.view] ?? 0) + 1
    frameStats.total++
    if (o.status === 'missing') frameStats.out++
    else if ((o.motion ?? 0) >= X.MOTION_MIN) frameStats.moving++
    trackLatency(o.rawErrors, o.jointStates, new Set(o.errors.map((e) => e.key)), picked?.key ?? null, t)

    return {
      status: o.status,
      message: o.message,
      viewNotes: o.viewNotes ?? [],
      stageHint: o.status === 'ok' || o.status === 'idle' ? MOVEMENT_STAGE_HINTS[hintStage(stage, errors)] ?? null : null,
      jointStates,
      errors,
      cue: picked,
      correctItems: mm.active || o.status !== 'ok' ? [] : o.correctItems,
      repCount: validCount,
      rejectedCount,
      newReps,
      revokedReps,
      timedReps,               // reps whose real time just became known (extra.time_ms)
      banner: banner && t < banner.until ? banner.text : null,
      accuracy: scored,               // running mean over ALL rep attempts (rejected pull it down)
      injury,                         // { score, level, regions, flags } — the session so far
      mismatch: mm,
      debug: {
        status: o.status, view: o.view, stage, units: o.units, motion: Math.round(o.motion),
        moverShare: +(o.moverShare ?? 0).toFixed(2), progressing: o.progressing, structural: o.structural,
        mismatch: mm.evidence, active: mm.active, name: mm.name, valid: validCount, rejected: rejectedCount,
        lastRep: reps.at(-1) ?? null, jointStates: o.jointStates, errors: o.errors.map((e) => e.key),
        latency: latencyStats(),
      },
    }
  }

  function onNoPose(t) {
    lastT = t
    frameStats.total++; frameStats.out++
    const o = validator.onNoPose(t)
    const mm = mismatch.onFrame(null, null, t, o, null)
    const newReps = logReps(o.repEvents, mm, t)
    return { status: 'missing', message: o.message, newReps, timedReps: applyTimes(), repCount: validCount, rejectedCount }
  }

  function summary(t = lastT) {
    timer.finish(t)
    const flushed = logReps(validator.flush(t), { active: false }, t)
    applyTimes()
    // movement in the last END_GRACE_MS before End (reaching for the button, stepping out of
    // frame) never leaves a REJECTED attempt behind; valid reps always stay
    for (let i = reps.length - 1; i >= 0; i--) {
      const r = reps[i]
      if (r.valid || (r.end_t ?? r.t) < t - SYNC.END_GRACE_MS) continue
      reps.splice(i, 1)
      rejectedCount--
    }
    const byReason = {}
    for (const r of reps) if (!r.valid) byReason[r.rejected_reason] = (byReason[r.rejected_reason] ?? 0) + 1
    const tm = mismatch.telemetry(t)
    const dominantView = Object.entries(viewFrames).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    return {
      errorCounts: { ...errorCounts },
      injury: sessionInjury({ exercise: exerciseType, errorCounts, reps }),
      // share of in-view frames with real movement, and of all frames with the body out of view
      movingShare: frameStats.total > frameStats.out ? frameStats.moving / (frameStats.total - frameStats.out) : 0,
      outOfFrameShare: frameStats.total ? frameStats.out / frameStats.total : 0,
      dominantView,
      // wrong-exercise episodes with times in the session clock (performance.now ms)
      mismatchEpisodes: tm.episodes.map((e) => ({ detected_as: e.name ?? null, start: e.start, duration_ms: Math.round(e.durationMs) })),
      validReps: validCount,
      rejectedReps: rejectedCount,
      rejectedByReason: byReason,
      topRejectReasons: Object.entries(byReason).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([reason, count]) => ({ reason, label: REP_REJECT_LABELS[reason] ?? reason, count })),
      mismatch: { episodes: tm.count, totalMs: tm.totalMs, detected: tm.episodes.map((e) => e.label ?? 'a different movement') },
      reps,
      flushed,
    }
  }

  /** Wrong-exercise time so far (ms) — the live score applies the same cap as the summary. */
  const mismatchMs = (t = lastT) => mismatch.telemetry(t).totalMs

  return { onFrame, onNoPose, summary, reset, mismatchMs, setWiden: (deg) => validator.setWiden(deg) }
}
