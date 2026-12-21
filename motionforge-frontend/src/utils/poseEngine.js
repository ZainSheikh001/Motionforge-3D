/**
 * Generic data-driven pose engine.
 *
 * Works with angle objects from calculateAllAngles() and exercise definitions
 * from exerciseDefinitions.js.  No exercise-specific code lives here.
 */

/**
 * Compare computed angles to one phase definition.
 * Returns a score (0–1 = fraction of joints within tolerance) and per-joint states.
 */
export function scorePhase(angles, phaseDef) {
  const specs = Object.entries(phaseDef)
  if (specs.length === 0) return { score: 0, states: {} }

  let okCount = 0
  const states = {}

  for (const [prop, spec] of specs) {
    const v = angles[prop]
    if (v == null || typeof v !== 'number' || Number.isNaN(v)) {
      states[prop] = 'missing'
    } else if (Math.abs(v - spec.target) <= spec.tolerance) {
      states[prop] = 'ok'
      okCount++
    } else {
      states[prop] = 'off'
    }
  }

  return { score: okCount / specs.length, states }
}

/**
 * Determine which phase (open/closed/partial-*) the current frame is in.
 * Returns { phase, states, score } where:
 *   phase  — 'open' | 'closed' | 'partial-open' | 'partial-closed' | 'none'
 *   states — per-joint 'ok' | 'off' | 'missing'
 *   score  — 0–1 match quality of the returned phase
 */
export function determinePhase(angles, exerciseDef) {
  if (!exerciseDef) return { phase: 'none', states: {}, score: 0 }

  const open   = scorePhase(angles, exerciseDef.phases.open   ?? {})
  const closed = scorePhase(angles, exerciseDef.phases.closed ?? {})

  // Full match: all defined joints within tolerance
  const openFull   = open.score   >= 1.0
  const closedFull = closed.score >= 1.0

  if (closedFull && !openFull) return { phase: 'closed',         ...closed }
  if (openFull   && !closedFull) return { phase: 'open',           ...open   }
  if (closedFull && openFull)   return { phase: 'closed',         ...closed } // both full → prefer closed

  // Neither phase has ANY matching joint — there's no basis to prefer either side.
  // Without this, a 0-vs-0 tie fell through to the ">=" below and was reported as
  // 'partial-closed' purely by default, which a lenient RepCounter would then treat
  // as a real (if weak) 'closed' observation — confirmed via simulation to let
  // completely unrelated motion quietly accumulate toward a false rep.
  if (closed.score === 0 && open.score === 0) return { phase: 'none', states: {}, score: 0 }

  // Partial — choose whichever is closer
  if (closed.score >= open.score)
    return { phase: 'partial-closed', ...closed }
  return { phase: 'partial-open',   ...open }
}

/**
 * Extract coaching errors from off-target joints in a given phase.
 * Only fires cues when in a PARTIAL phase (i.e. the person is trying but off-target).
 * Returns an array compatible with the existing frame-smoothing and session-save code.
 */
export function getErrorsFromPhase(states, phase, exerciseDef) {
  // Only produce cues when the person is mid-movement but off-target
  const basePhase = phase?.replace('partial-', '') ?? 'none'
  if (basePhase === 'none') return []

  const phaseDef = exerciseDef?.phases?.[basePhase]
  if (!phaseDef) return []

  const errors = []
  for (const [prop, state] of Object.entries(states)) {
    if (state === 'off') {
      const spec = phaseDef[prop]
      if (spec?.cue) {
        errors.push({
          key:      `${basePhase}_${prop}`,
          message:  spec.cue,
          severity: 'medium',
          joints:   spec.joints ?? [],
        })
      }
    }
  }
  return errors
}

/**
 * Flat array of landmark indices (numbers) that are currently off-target.
 * Passed directly to drawSkeleton() as errorJoints.
 */
export function getOffJoints(states, phase, exerciseDef) {
  const basePhase = phase?.replace('partial-', '') ?? 'none'
  const phaseDef  = exerciseDef?.phases?.[basePhase]
  if (!phaseDef) return []

  const joints = new Set()
  for (const [prop, state] of Object.entries(states)) {
    if (state === 'off') {
      const jList = phaseDef[prop]?.joints ?? []
      jList.forEach((j) => joints.add(j))
    }
  }
  return [...joints]
}

/**
 * Human-readable labels for joints that are currently on-target.
 * Used to populate the "correct items" ✓ panel.
 */
export function getCorrectLabels(states, phase, exerciseDef) {
  const basePhase = phase?.replace('partial-', '') ?? 'none'
  const phaseDef  = exerciseDef?.phases?.[basePhase]
  if (!phaseDef) return []

  const labels = []
  for (const [prop, state] of Object.entries(states)) {
    if (state === 'ok') {
      const label = phaseDef[prop]?.label
      if (label) labels.push(label)
    }
  }
  return labels
}

/** Convert a phase score (0–1) to a 0–100 accuracy number. */
export function computeAccuracy(score) {
  return Math.round((score ?? 0) * 100)
}

/**
 * Per CLAUDE.md's failure-handling spec: "FPS below 15 → widen thresholds by 5°."
 * Returns a copy of an exercise definition with every phase's angle tolerance
 * widened by `extraDeg`, so a device that can't sustain frame rate doesn't end up
 * judging correct reps against tolerance bands tuned for a much higher sample rate.
 * Pure/non-mutating — safe to recompute whenever the fps bucket changes.
 */
export function widenExerciseDef(exerciseDef, extraDeg) {
  if (!exerciseDef || !extraDeg) return exerciseDef
  const widenPhase = (phase) => {
    if (!phase) return phase
    const out = {}
    for (const [prop, spec] of Object.entries(phase)) {
      out[prop] = { ...spec, tolerance: spec.tolerance + extraDeg }
    }
    return out
  }
  return {
    ...exerciseDef,
    phases: {
      open: widenPhase(exerciseDef.phases.open),
      closed: widenPhase(exerciseDef.phases.closed),
    },
  }
}

// ── Rep Counter ───────────────────────────────────────────────────────────────

/**
 * Debounced rep counter.
 *
 * A rep completes when the person visits the "trigger" phase and then
 * transitions back to the "complete" phase:
 *
 *   startPhase = 'open'   → trigger = closed,  complete = open  (squat, pushup, …)
 *   startPhase = 'closed' → trigger = open,    complete = closed (jumping jacks)
 *
 * The sliding window (6 frames, 70 % majority) debounces single-frame noise.
 */
export class RepCounter {
  /**
   * @param options.strictPhaseOnly — if true, only a FULL phase match (determinePhase
   *   returning plain 'open'/'closed', not 'partial-*') counts toward the window. Used
   *   for the cross-exercise mismatch check: a different exercise merely drifting
   *   closer to one of ITS phases on a shared/overlapping angle (without actually
   *   satisfying all of that phase's criteria) must not fake-complete a rep — that was
   *   confirmed as a real bug via scripts/simulate-exercises.mjs (114/156 cross-exercise
   *   pairs misfired before this). The exercise the user actually selected keeps the
   *   lenient default (partials count), since real camera noise means requiring a
   *   literal 100% field match there would undercount genuine reps.
   */
  constructor(startPhase = 'open', windowSize = 6, { strictPhaseOnly = false } = {}) {
    this._triggerPhase  = startPhase === 'open' ? 'closed' : 'open'
    this._completePhase = startPhase
    this._windowSize    = windowSize
    this._window        = []
    this._lastConfirmed = null
    this._sawTrigger    = false
    this._strictPhaseOnly = strictPhaseOnly
    this.count          = 0
    this.repStartTime   = null
    this.lastRepDurationMs = 0
  }

  /**
   * Feed the raw phase label from determinePhase().
   * 'partial-closed' and 'partial-open' are collapsed to their base phase before
   * entering the window (so partial detections contribute to consensus) — unless
   * strictPhaseOnly is set, in which case only a full match counts and anything
   * partial is treated as 'none'.
   */
  update(rawPhase) {
    const simple = this._strictPhaseOnly
      ? (rawPhase === 'open' || rawPhase === 'closed' ? rawPhase : 'none')
      : (typeof rawPhase === 'string' && rawPhase.startsWith('partial-')
          ? rawPhase.slice(8)         // 'partial-closed' → 'closed'
          : (rawPhase ?? 'none'))

    this._window.push(simple)
    if (this._window.length > this._windowSize) this._window.shift()
    if (this._window.length < this._windowSize) return  // window not yet full

    // Dominant phase in window
    const counts = {}
    for (const p of this._window) counts[p] = (counts[p] || 0) + 1
    const [dominant, domCount] = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])[0]

    if (domCount / this._windowSize < 0.7) return  // no clear consensus

    if (dominant === this._lastConfirmed) return    // phase unchanged

    const prev             = this._lastConfirmed
    this._lastConfirmed    = dominant

    if (dominant === this._triggerPhase) {
      this._sawTrigger = true
      this.repStartTime = Date.now()
    } else if (dominant === this._completePhase && this._sawTrigger) {
      this.count++
      this.lastRepDurationMs = this.repStartTime
        ? Date.now() - this.repStartTime
        : 0
      this._sawTrigger = false
    }

    return prev  // returns previous phase (useful for rep-completion detection)
  }

  get confirmedPhase() {
    return this._lastConfirmed || 'none'
  }

  reset() {
    this._window        = []
    this._lastConfirmed = null
    this._sawTrigger    = false
    this.count          = 0
    this.repStartTime   = null
    this.lastRepDurationMs = 0
  }
}
