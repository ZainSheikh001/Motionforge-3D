import { THRESHOLDS, EXERCISES } from './constants'

const STATE = {
  STANDING:    'STANDING',
  GOING_DOWN:  'GOING_DOWN',
  BOTTOM:      'BOTTOM',
  COMING_UP:   'COMING_UP',
  EXTENDED:    'EXTENDED',
  DESCENDING:  'DESCENDING',
  ASCENDING:   'ASCENDING',
  HINGING:     'HINGING',
  STEPPING:    'STEPPING',
  SP_IDLE:     'SP_IDLE',
  SP_RACK:     'SP_RACK',
  SP_PRESSING: 'SP_PRESSING',
  SP_LOCKOUT:  'SP_LOCKOUT',
  SP_LOWERING: 'SP_LOWERING',
  BC_HANGING:  'BC_HANGING',
  BC_CURLING:  'BC_CURLING',
  BC_PEAK:     'BC_PEAK',
  BC_LOWERING: 'BC_LOWERING',
  LR_NEUTRAL:  'LR_NEUTRAL',
  LR_RAISING:  'LR_RAISING',
  LR_PEAK:     'LR_PEAK',
  LR_LOWERING: 'LR_LOWERING',
  JJ_CLOSED:   'JJ_CLOSED',
  JJ_JUMPING:  'JJ_JUMPING',
  JJ_OPEN:     'JJ_OPEN',
  JJ_CLOSING:  'JJ_CLOSING',
  HK_STANDING:        'HK_STANDING',
  HK_LEFT_DRIVING:    'HK_LEFT_DRIVING',
  HK_LEFT_PEAK:       'HK_LEFT_PEAK',
  HK_LEFT_LOWERING:   'HK_LEFT_LOWERING',
  HK_RIGHT_DRIVING:   'HK_RIGHT_DRIVING',
  HK_RIGHT_PEAK:      'HK_RIGHT_PEAK',
  HK_RIGHT_LOWERING:  'HK_RIGHT_LOWERING',
}

const THRESHOLD_BY_EXERCISE = {
  [EXERCISES.SQUAT]:                 THRESHOLDS.SQUAT,
  [EXERCISES.PUSHUP]:                THRESHOLDS.PUSHUP,
  [EXERCISES.LUNGE]:                 THRESHOLDS.LUNGE,
  [EXERCISES.DEADLIFT]:              THRESHOLDS.DEADLIFT,
  [EXERCISES.DUMBBELL_SHOULDER_PRESS]: THRESHOLDS.DUMBBELL_SHOULDER_PRESS,
  [EXERCISES.DUMBBELL_BICEP_CURL]:     THRESHOLDS.DUMBBELL_BICEP_CURL,
  [EXERCISES.DUMBBELL_HAMMER_CURL]:    THRESHOLDS.DUMBBELL_HAMMER_CURL,
  [EXERCISES.DUMBBELL_LATERAL_RAISE]:  THRESHOLDS.DUMBBELL_LATERAL_RAISE,
  [EXERCISES.JUMPING_JACKS]:           THRESHOLDS.JUMPING_JACKS,
  [EXERCISES.HIGH_KNEES]:              THRESHOLDS.HIGH_KNEES,
}

export class ExerciseRecognizer {
  /** @param exerciseThresholds Same shape as THRESHOLDS entry for exerciseType. */
  constructor(exerciseType, exerciseThresholds = null) {
    this.exerciseType = exerciseType
    this.T =
      exerciseThresholds ??
      THRESHOLD_BY_EXERCISE[exerciseType] ??
      THRESHOLDS.SQUAT
    this.reset()
  }

  _initialState() {
    if (this.exerciseType === EXERCISES.DUMBBELL_SHOULDER_PRESS) return STATE.SP_IDLE
    if (
      this.exerciseType === EXERCISES.DUMBBELL_BICEP_CURL ||
      this.exerciseType === EXERCISES.DUMBBELL_HAMMER_CURL
    ) {
      return STATE.BC_HANGING
    }
    if (this.exerciseType === EXERCISES.DUMBBELL_LATERAL_RAISE) return STATE.LR_NEUTRAL
    if (this.exerciseType === EXERCISES.JUMPING_JACKS) return STATE.JJ_CLOSED
    if (this.exerciseType === EXERCISES.HIGH_KNEES) return STATE.HK_STANDING
    return STATE.STANDING
  }

  reset() {
    this.state = this._initialState()
    this.repCount = 0
    this.minAngleThisRep = 180
    this.repStartTime = null
    this.lastRepDuration = 0
    this.repHistory = []
    this._reachedBottom = false
    this._spReachedLockout = false
    this._spMaxElbow = 0
    this._bcReachedPeak = false
    this._lrReachedPeak = false
    this._lrMaxAbduction = 0

    this._jjPeakSa = 0
    this._jjPeakHa = 0
    this._jjSawOpen = false
    this._jjArmTs = null
    this._jjLegTs = null
    this._jjSyncDone = false
    this._jjSyncViolation = false
    this._jjStiffRep = false
    this._jjStiffSamples = 0
    this._jjClosingStart = null
    this._jjMeta = {
      phase: 'CLOSED',
      inJump: false,
      atOpenWide: false,
      openReached: false,
      stiffKneeLanding: false,
      armLegSyncViolation: false,
    }

    this._hkBaselineHipX = null
    this._hkPrevPeakTs = null
    this._hkSide = null
    this._hkMinKneeHipGap = Infinity
    this._hkElbowMin = 180
    this._hkElbowMax = 0
    this._hkPrevDriveAnkleY = null
    this._hkMaxLandingSpike = 0
    this._hkCadenceSlowRep = false
    this._hkDriveEnteredAt = null
    this._hkAccumStiff = false
    this._hkAccumForward = false
    this._hkAccumLateral = false
    this._hkAccumHeel = false
    this._hkMaxLateralShiftAbs = 0
    this._hkPulse = null
    this._hkMinDriveHipFlex = 180
    this._hkMeta = {
      inCycle: false,
      phase: 'STANDING',
      side: null,
      supportStiff: false,
      lateralBad: false,
      lowDrivePulse: false,
      noArmPulse: false,
      cadencePulse: false,
      heelPulse: false,
      trunkForwardPulse: false,
      lateralPulse: false,
      stiffPulse: false,
    }
  }

  update(angles) {
    switch (this.exerciseType) {
      case EXERCISES.SQUAT:
        return this._updateSquat(angles)
      case EXERCISES.PUSHUP:
        return this._updatePushup(angles)
      case EXERCISES.LUNGE:
        return this._updateLunge(angles)
      case EXERCISES.DEADLIFT:
        return this._updateDeadlift(angles)
      case EXERCISES.DUMBBELL_SHOULDER_PRESS:
        return this._updateShoulderPress(angles)
      case EXERCISES.DUMBBELL_BICEP_CURL:
      case EXERCISES.DUMBBELL_HAMMER_CURL:
        return this._updateHangPeakLowerCurl(angles)
      case EXERCISES.DUMBBELL_LATERAL_RAISE:
        return this._updateLateralRaise(angles)
      case EXERCISES.JUMPING_JACKS:
        return this._updateJumpingJacks(angles)
      case EXERCISES.HIGH_KNEES:
        return this._updateHighKnees(angles)
      default:
        return {
          repCompleted: false,
          state: this.state,
          repCount: this.repCount,
          minAngleThisRep: this.minAngleThisRep,
          lastRepDuration: this.lastRepDuration,
        }
    }
  }

  /** Rack → press → lockout (>160°) → rack (<100°) completes rep; tracks peak elbow extension. */
  _updateShoulderPress(angles) {
    const elbow = angles.avgElbowAngle
    const elev = angles.avgShoulderElevationAngle ?? 0
    const T = this.T
    let repCompleted = false
    let peakSnap

    const inRackBand =
      elbow >= T.RACK_ELBOW_LOW && elbow <= T.RACK_ELBOW_HIGH
    const hasAbduction = elev >= T.SHOULDER_ABDUCTION_MIN

    switch (this.state) {
      case STATE.SP_IDLE:
        if (inRackBand && hasAbduction) this.state = STATE.SP_RACK
        break

      case STATE.SP_RACK:
        if (elbow > T.PRESS_THRESHOLD && hasAbduction) {
          this.state = STATE.SP_PRESSING
          this.repStartTime = Date.now()
          this._spMaxElbow = elbow
          this._spReachedLockout = false
        }
        break

      case STATE.SP_PRESSING:
        this._spMaxElbow = Math.max(this._spMaxElbow, elbow)
        if (elbow >= T.LOCKOUT_ANGLE) {
          this.state = STATE.SP_LOCKOUT
          this._spReachedLockout = true
        } else if (elbow < T.RACK_ELBOW_LOW && !this._spReachedLockout) {
          this.state = STATE.SP_RACK
        }
        break

      case STATE.SP_LOCKOUT:
        this._spMaxElbow = Math.max(this._spMaxElbow, elbow)
        if (elbow < T.LOCKOUT_RELEASE) this.state = STATE.SP_LOWERING
        break

      case STATE.SP_LOWERING:
        if (elbow <= T.REP_COMPLETE_ELBOW && this._spReachedLockout) {
          peakSnap = this._spMaxElbow
          repCompleted = true
          this.repCount++
          this.lastRepDuration = Date.now() - this.repStartTime
          this.repHistory.push({
            minAngle: peakSnap,
            duration: this.lastRepDuration,
          })
          this.state = STATE.SP_RACK
          this._spReachedLockout = false
          this._spMaxElbow = 0
        }
        break
      default:
        break
    }

    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
      ...(typeof peakSnap === 'number' ? { peakExtensionAngle: peakSnap } : {}),
    }
  }

  /** Standing curl variants (biceps + hammer): hang → curl → peak → lower → hang; thresholds live in `this.T`. */
  _updateHangPeakLowerCurl(angles) {
    const elbow = angles.avgElbowAngle
    const T = this.T
    let repCompleted = false
    if (elbow < this.minAngleThisRep) this.minAngleThisRep = elbow

    switch (this.state) {
      case STATE.BC_HANGING:
        if (elbow < T.CURL_START) {
          this.state = STATE.BC_CURLING
          this.repStartTime = Date.now()
          this.minAngleThisRep = elbow
          this._bcReachedPeak = false
        }
        break
      case STATE.BC_CURLING:
        if (elbow < T.PEAK_MAX) {
          this.state = STATE.BC_PEAK
          this._bcReachedPeak = true
        } else if (elbow > T.HANGING_MIN) {
          // Arm returned to hang — use the tracked minimum to decide if rep counts.
          // This catches reps where the peak frame was missed between samples (low FPS)
          // or where the curl depth was sufficient but not captured in a single frame.
          if (this.minAngleThisRep < T.PEAK_MAX) {
            this.repCount++
            repCompleted = true
            this.lastRepDuration = Date.now() - this.repStartTime
            this.repHistory.push({ minAngle: this.minAngleThisRep, duration: this.lastRepDuration })
          }
          this.state = STATE.BC_HANGING
          this.minAngleThisRep = 180
          this._bcReachedPeak = false
        }
        break
      case STATE.BC_PEAK:
        if (elbow > T.PEAK_RELEASE) this.state = STATE.BC_LOWERING
        break
      case STATE.BC_LOWERING:
        if (elbow > T.HANGING_MIN && this._bcReachedPeak) {
          this.state = STATE.BC_HANGING
          this.repCount++
          this.lastRepDuration = Date.now() - this.repStartTime
          repCompleted = true
          this.repHistory.push({
            minAngle: this.minAngleThisRep,
            duration: this.lastRepDuration,
          })
          this.minAngleThisRep = 180
          this._bcReachedPeak = false
        }
        break
      default:
        break
    }

    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
    }
  }

  /** Abduction FSM: neutral <20° → raise >30° → peak ≥80° → lower → neutral completes rep. */
  _updateLateralRaise(angles) {
    const abd = angles.avgShoulderAbductionAngle
    if (abd == null || Number.isNaN(abd)) {
      return {
        repCompleted: false,
        state: this.state,
        repCount: this.repCount,
        minAngleThisRep: this.minAngleThisRep,
        lastRepDuration: this.lastRepDuration,
      }
    }
    const T = this.T
    let repCompleted = false
    let peakSnap

    switch (this.state) {
      case STATE.LR_NEUTRAL:
        if (abd > T.RAISE_ABOVE) {
          this.state = STATE.LR_RAISING
          this.repStartTime = Date.now()
          this._lrMaxAbduction = abd
          this._lrReachedPeak = false
        }
        break
      case STATE.LR_RAISING:
        this._lrMaxAbduction = Math.max(this._lrMaxAbduction, abd)
        if (abd >= T.PEAK_MIN) {
          this.state = STATE.LR_PEAK
          this._lrReachedPeak = true
        } else if (abd < T.NEUTRAL_BELOW) {
          this.state = STATE.LR_NEUTRAL
          this._lrMaxAbduction = 0
        }
        break
      case STATE.LR_PEAK:
        this._lrMaxAbduction = Math.max(this._lrMaxAbduction, abd)
        if (abd < T.PEAK_RELEASE) this.state = STATE.LR_LOWERING
        break
      case STATE.LR_LOWERING:
        this._lrMaxAbduction = Math.max(this._lrMaxAbduction, abd)
        if (abd < T.NEUTRAL_BELOW && this._lrReachedPeak) {
          peakSnap = this._lrMaxAbduction
          repCompleted = true
          this.repCount++
          this.lastRepDuration = Date.now() - this.repStartTime
          this.repHistory.push({
            minAngle: peakSnap,
            duration: this.lastRepDuration,
          })
          this.state = STATE.LR_NEUTRAL
          this._lrReachedPeak = false
          this._lrMaxAbduction = 0
        }
        break
      default:
        break
    }

    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
      ...(typeof peakSnap === 'number' ? { peakAbductionAngle: peakSnap } : {}),
    }
  }

  _jumpJackPhaseLabel() {
    switch (this.state) {
      case STATE.JJ_CLOSED:
        return 'CLOSED'
      case STATE.JJ_JUMPING:
        return 'JUMPING'
      case STATE.JJ_OPEN:
        return 'OPEN'
      case STATE.JJ_CLOSING:
        return 'CLOSING'
      default:
        return 'CLOSED'
    }
  }

  /** CLOSED → JUMPING → OPEN (gates) → CLOSING → CLOSED; rep only after validated OPEN then full close. */
  _updateJumpingJacks(angles) {
    const sa = angles.avgShoulderAbductionAngle
    const hip = angles.avgHipAbductionApprox
    const T = this.T
    const now = Date.now()
    let repCompleted = false
    let jumpJackRep
    /** One frame: preserved sync/stiff for error detection after `resetCycle` on rep complete. */
    let jjPulse = null

    const publishMeta = () => {
      this._jjMeta = {
        phase: this._jumpJackPhaseLabel(),
        inJump:
          this.state === STATE.JJ_JUMPING ||
          this.state === STATE.JJ_OPEN ||
          this.state === STATE.JJ_CLOSING,
        atOpenWide: this.state === STATE.JJ_OPEN && this._jjSawOpen,
        openReached: this._jjSawOpen,
        stiffKneeLanding:
          jjPulse != null ? jjPulse.stiffKneeLanding : this._jjStiffRep,
        armLegSyncViolation:
          jjPulse != null ? jjPulse.armLegSyncViolation : this._jjSyncViolation,
      }
      jjPulse = null
    }

    if (sa == null || Number.isNaN(sa) || hip == null || Number.isNaN(hip)) {
      publishMeta()
      return {
        repCompleted: false,
        state: this.state,
        repCount: this.repCount,
        minAngleThisRep: this.minAngleThisRep,
        lastRepDuration: this.lastRepDuration,
        jumpJackMeta: this._jjMeta,
      }
    }

    const hy = T.CLOSED_HYSTERESIS_PLUS ?? 0
    const closed =
      sa <= T.CLOSED_SHOULDER_MAX + hy && hip <= T.CLOSED_LEG_MAX + hy
    const exitClosedGate =
      sa >= T.EXIT_SHOULDER_MIN || hip >= T.EXIT_LEG_MIN

    const lm = angles.landmarks
    const wristOk = () => {
      if (
        !lm?.leftShoulder ||
        !lm?.rightShoulder ||
        !lm?.leftWrist ||
        !lm?.rightWrist
      ) {
        return false
      }
      const eps = T.WRIST_ABOVE_SHOULDER_Y
      return (
        lm.leftWrist.y <= lm.leftShoulder.y + eps &&
        lm.rightWrist.y <= lm.rightShoulder.y + eps
      )
    }

    const avgKnee = angles.avgKneeAngle ?? 180

    const trackSyncPartial = () => {
      if (this.state === STATE.JJ_CLOSED) return
      if (this._jjArmTs == null && sa >= T.SYNC_ARM_PARTIAL) {
        this._jjArmTs = now
      }
      if (this._jjLegTs == null && hip >= T.SYNC_LEG_PARTIAL) {
        this._jjLegTs = now
      }
      if (
        !this._jjSyncDone &&
        this._jjArmTs != null &&
        this._jjLegTs != null
      ) {
        this._jjSyncDone = true
        const dt = Math.abs(this._jjArmTs - this._jjLegTs)
        if (dt > T.SYNC_MS_WINDOW) this._jjSyncViolation = true
      }
    }

    const bumpPeaks = () => {
      this._jjPeakSa = Math.max(this._jjPeakSa, sa)
      this._jjPeakHa = Math.max(this._jjPeakHa, hip)
    }

    const resetCycle = () => {
      this._jjPeakSa = 0
      this._jjPeakHa = 0
      this._jjSawOpen = false
      this._jjArmTs = null
      this._jjLegTs = null
      this._jjSyncDone = false
      this._jjSyncViolation = false
      this._jjStiffRep = false
      this._jjStiffSamples = 0
      this._jjClosingStart = null
    }

    switch (this.state) {
      case STATE.JJ_CLOSED:
        if (!closed && exitClosedGate) {
          this.state = STATE.JJ_JUMPING
          this.repStartTime = now
          resetCycle()
          this._jjPeakSa = sa
          this._jjPeakHa = hip
          trackSyncPartial()
        }
        break

      case STATE.JJ_JUMPING:
        bumpPeaks()
        trackSyncPartial()
        if (closed && !this._jjSawOpen) {
          this.state = STATE.JJ_CLOSED
          resetCycle()
          break
        }
        if (
          sa >= T.OPEN_SHOULDER_MIN &&
          hip >= T.OPEN_LEG_MIN &&
          wristOk()
        ) {
          this.state = STATE.JJ_OPEN
          this._jjSawOpen = true
        }
        break

      case STATE.JJ_OPEN:
        bumpPeaks()
        trackSyncPartial()
        if (sa < T.OPEN_LEAVE_SHOULDER || hip < T.OPEN_LEAVE_LEG) {
          this.state = STATE.JJ_CLOSING
          this._jjClosingStart = now
          this._jjStiffSamples = 0
        }
        break

      case STATE.JJ_CLOSING:
        bumpPeaks()
        trackSyncPartial()
        if (
          this._jjClosingStart != null &&
          now - this._jjClosingStart < T.STIFF_LANDING_CAPTURE_MS
        ) {
          if (avgKnee > T.STIFF_KNEE_LANDING_ANGLE) {
            this._jjStiffSamples++
            if (this._jjStiffSamples >= (T.STIFF_SAMPLES_MIN ?? 2)) {
              this._jjStiffRep = true
            }
          }
        }
        if (closed) {
          if (this._jjSawOpen) {
            jjPulse = {
              armLegSyncViolation: this._jjSyncViolation,
              stiffKneeLanding: this._jjStiffRep,
            }
            repCompleted = true
            this.repCount++
            this.lastRepDuration =
              this.repStartTime != null ? now - this.repStartTime : 0
            jumpJackRep = {
              peakShoulderAbduction: this._jjPeakSa,
              peakHipAbductionApprox: this._jjPeakHa,
              stiffKneeLanding: jjPulse.stiffKneeLanding,
              armLegSyncBad: jjPulse.armLegSyncViolation,
            }
            this.repHistory.push({
              minAngle: this._jjPeakSa,
              duration: this.lastRepDuration,
            })
          }
          this.state = STATE.JJ_CLOSED
          resetCycle()
        }
        break
      default:
        break
    }

    publishMeta()

    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
      ...(repCompleted ? { jumpJackRep } : {}),
      jumpJackMeta: this._jjMeta,
    }
  }

  _hkLeadingSideIsLeft() {
    return (
      this.state === STATE.HK_LEFT_DRIVING ||
      this.state === STATE.HK_LEFT_PEAK ||
      this.state === STATE.HK_LEFT_LOWERING
    )
  }

  /** Alternating knee drives; PEAK = ipsilateral knee.y ≤ hip.y + eps; each completed leg = one rep. */
  _updateHighKnees(angles) {
    const T = this.T
    const now = Date.now()
    const lm = angles.landmarks
    let repCompleted = false
    let highKneeRep

    const lh = lm?.leftHip
    const rh = lm?.rightHip
    const lk = lm?.leftKnee
    const rk = lm?.rightKnee
    const la = lm?.leftAnkle
    const ra = lm?.rightAnkle
    const hipMid = lm?.hipMid

    const lFlex = angles.leftHipAngle
    const rFlex = angles.rightHipAngle
    const avgElbow = angles.avgElbowAngle ?? 180

    const publishMeta = () => {
      const pulse = this._hkPulse
      this._hkPulse = null
      const inCycle = this.state !== STATE.HK_STANDING
      let phase = 'STANDING'
      let side = null
      if (this.state === STATE.HK_LEFT_DRIVING) {
        phase = 'DRIVING'
        side = 'left'
      } else if (this.state === STATE.HK_LEFT_PEAK) {
        phase = 'PEAK'
        side = 'left'
      } else if (this.state === STATE.HK_LEFT_LOWERING) {
        phase = 'LOWERING'
        side = 'left'
      } else if (this.state === STATE.HK_RIGHT_DRIVING) {
        phase = 'DRIVING'
        side = 'right'
      } else if (this.state === STATE.HK_RIGHT_PEAK) {
        phase = 'PEAK'
        side = 'right'
      } else if (this.state === STATE.HK_RIGHT_LOWERING) {
        phase = 'LOWERING'
        side = 'right'
      }

      let supportStiff = false
      if (inCycle) {
        const supportAng = this._hkLeadingSideIsLeft()
          ? angles.rightKneeAngle
          : angles.leftKneeAngle
        supportStiff =
          typeof supportAng === 'number' &&
          supportAng > T.SUPPORT_KNEE_STIFF_MIN
      }

      let lateralBad = false
      if (
        inCycle &&
        hipMid &&
        typeof this._hkBaselineHipX === 'number' &&
        Math.abs(hipMid.x - this._hkBaselineHipX) > T.LATERAL_HIP_SHIFT_MAX
      ) {
        lateralBad = true
      }

      this._hkMeta = {
        inCycle,
        phase,
        side,
        supportStiff,
        lateralBad,
        lowDrivePulse: Boolean(pulse?.lowDrive),
        noArmPulse: Boolean(pulse?.noArmSwing),
        cadencePulse: Boolean(pulse?.cadenceSlow),
        heelPulse: Boolean(pulse?.heelLanding),
        trunkForwardPulse: Boolean(pulse?.trunkForward),
        lateralPulse: Boolean(pulse?.lateralSway),
        stiffPulse: Boolean(pulse?.stiffStance),
      }
    }

    if (
      !lh ||
      !rh ||
      !lk ||
      !rk ||
      lFlex == null ||
      rFlex == null ||
      Number.isNaN(lFlex) ||
      Number.isNaN(rFlex)
    ) {
      publishMeta()
      return {
        repCompleted: false,
        state: this.state,
        repCount: this.repCount,
        minAngleThisRep: this.minAngleThisRep,
        lastRepDuration: this.lastRepDuration,
        highKneeMeta: this._hkMeta,
      }
    }

    const kneeBelowHipStand = (k, h, g = 0.012) => k.y >= h.y + g

    const standingBoth =
      lFlex >= T.STANDING_HIP_FLEX_MIN &&
      rFlex >= T.STANDING_HIP_FLEX_MIN &&
      kneeBelowHipStand(lk, lh) &&
      kneeBelowHipStand(rk, rh)

    if (standingBoth && hipMid && this.state === STATE.HK_STANDING) {
      const a = T.BASELINE_HIP_X_ALPHA
      this._hkBaselineHipX =
        this._hkBaselineHipX == null
          ? hipMid.x
          : this._hkBaselineHipX * a + hipMid.x * (1 - a)
    }

    const tickCycle = (driveKnee, driveHip, driveHipFlex, driveAnkle) => {
      const supportAng = this._hkLeadingSideIsLeft()
        ? angles.rightKneeAngle
        : angles.leftKneeAngle
      if (
        typeof supportAng === 'number' &&
        supportAng > T.SUPPORT_KNEE_STIFF_MIN
      ) {
        this._hkAccumStiff = true
      }
      const trunk = angles.trunkForwardLeanDeg ?? 0
      if (trunk > T.TRUNK_FORWARD_LEAN_MAX_DEG) this._hkAccumForward = true
      if (hipMid && typeof this._hkBaselineHipX === 'number') {
        const shiftAbs = Math.abs(hipMid.x - this._hkBaselineHipX)
        this._hkMaxLateralShiftAbs = Math.max(
          this._hkMaxLateralShiftAbs,
          shiftAbs,
        )
        if (shiftAbs > T.LATERAL_HIP_SHIFT_MAX) this._hkAccumLateral = true
      }

      const gap = driveKnee.y - driveHip.y
      if (gap < this._hkMinKneeHipGap) this._hkMinKneeHipGap = gap

      if (typeof driveHipFlex === 'number' && !Number.isNaN(driveHipFlex)) {
        this._hkMinDriveHipFlex = Math.min(this._hkMinDriveHipFlex, driveHipFlex)
      }

      this._hkElbowMin = Math.min(this._hkElbowMin, avgElbow)
      this._hkElbowMax = Math.max(this._hkElbowMax, avgElbow)

      const lowering =
        this.state === STATE.HK_LEFT_LOWERING ||
        this.state === STATE.HK_RIGHT_LOWERING
      if (
        driveAnkle &&
        this._hkPrevDriveAnkleY != null &&
        lowering
      ) {
        const dy = driveAnkle.y - this._hkPrevDriveAnkleY
        if (dy > T.HEEL_ANKLE_Y_SPIKE_MIN) this._hkAccumHeel = true
        this._hkMaxLandingSpike = Math.max(this._hkMaxLandingSpike, dy)
      }
      if (driveAnkle) this._hkPrevDriveAnkleY = driveAnkle.y
    }

    const abortByTimeout = () => {
      if (
        this._hkDriveEnteredAt != null &&
        now - this._hkDriveEnteredAt > T.PHASE_ABORT_MS
      ) {
        this.state = STATE.HK_STANDING
        this._hkSide = null
        this._hkDriveEnteredAt = null
        this._hkMinKneeHipGap = Infinity
        this._hkPrevDriveAnkleY = null
        return true
      }
      return false
    }

    const startDrive = (side) => {
      this.repStartTime = now
      this._hkDriveEnteredAt = now
      this._hkSide = side
      this._hkMinKneeHipGap = Infinity
      this._hkMinDriveHipFlex = side === 'left' ? lFlex : rFlex
      this._hkElbowMin = avgElbow
      this._hkElbowMax = avgElbow
      this._hkPrevDriveAnkleY =
        (side === 'left' ? la?.y : ra?.y) ?? null
      this._hkCadenceSlowRep = false
      this._hkAccumStiff = false
      this._hkAccumForward = false
      this._hkAccumLateral = false
      this._hkAccumHeel = false
      this._hkMaxLandingSpike = 0
      this._hkMaxLateralShiftAbs = 0
    }

    const finishRep = (sideTag) => {
      const dur = this.repStartTime != null ? now - this.repStartTime : 0
      if (dur < T.MIN_REP_DURATION_MS) {
        this.state = STATE.HK_STANDING
        this._hkSide = null
        this._hkDriveEnteredAt = null
        this._hkMinKneeHipGap = Infinity
        return false
      }

      const lowDrive = !(this._hkMinKneeHipGap <= T.KNEE_PEAK_Y_EPS)
      const elbowRange = this._hkElbowMax - this._hkElbowMin
      const noArmSwing = elbowRange < T.ARM_ELBOW_SWING_RANGE_MIN

      this._hkPulse = {
        lowDrive,
        noArmSwing,
        cadenceSlow: this._hkCadenceSlowRep,
        heelLanding: this._hkAccumHeel,
        trunkForward: this._hkAccumForward,
        lateralSway: this._hkAccumLateral,
        stiffStance: this._hkAccumStiff,
      }

      highKneeRep = {
        side: sideTag,
        lowDrive,
        noArmSwing,
        cadenceSlow: this._hkCadenceSlowRep,
        heelLanding: this._hkAccumHeel,
        stiffSupport: this._hkAccumStiff,
        trunkForward: this._hkAccumForward,
        lateralSway: this._hkAccumLateral,
        minKneeHipGap: this._hkMinKneeHipGap,
        minDriveHipFlexAngle: this._hkMinDriveHipFlex,
        maxLateralShiftAbs: this._hkMaxLateralShiftAbs,
      }

      repCompleted = true
      this.repCount++
      this.lastRepDuration = dur
      this.minAngleThisRep = this._hkMinDriveHipFlex
      this.repHistory.push({
        minAngle: this._hkMinDriveHipFlex,
        duration: this.lastRepDuration,
      })

      this.state = STATE.HK_STANDING
      this._hkSide = null
      this._hkDriveEnteredAt = null
      this._hkMinKneeHipGap = Infinity
      this._hkPrevDriveAnkleY = null
      this._hkCadenceSlowRep = false
      this._hkAccumStiff = false
      this._hkAccumForward = false
      this._hkAccumLateral = false
      this._hkAccumHeel = false
      this._hkMaxLateralShiftAbs = 0
      return true
    }

    switch (this.state) {
      case STATE.HK_STANDING: {
        const leftCand =
          lFlex < T.DRIVE_HIP_FLEX_MAX && lk.y <= lh.y + 0.052
        const rightCand =
          rFlex < T.DRIVE_HIP_FLEX_MAX && rk.y <= rh.y + 0.052
        if (!leftCand && !rightCand) break

        if (leftCand && (!rightCand || lFlex < rFlex - 3)) {
          this.state = STATE.HK_LEFT_DRIVING
          startDrive('left')
        } else if (rightCand) {
          this.state = STATE.HK_RIGHT_DRIVING
          startDrive('right')
        }
        break
      }
      case STATE.HK_LEFT_DRIVING:
        if (abortByTimeout()) break
        tickCycle(lk, lh, lFlex, la)
        if (this.state !== STATE.HK_LEFT_DRIVING) break
        if (lk.y <= lh.y + T.KNEE_PEAK_Y_EPS) {
          if (
            this._hkPrevPeakTs != null &&
            now - this._hkPrevPeakTs > T.CADENCE_MAX_MS
          ) {
            this._hkCadenceSlowRep = true
          }
          this._hkPrevPeakTs = now
          this.state = STATE.HK_LEFT_PEAK
        } else if (
          standingBoth &&
          lk.y > lh.y + T.RETURN_STANCE_Y_GAP * 0.6
        ) {
          this.state = STATE.HK_STANDING
          this._hkSide = null
          this._hkDriveEnteredAt = null
          this._hkMinKneeHipGap = Infinity
          this._hkPrevDriveAnkleY = null
        }
        break
      case STATE.HK_LEFT_PEAK:
        if (abortByTimeout()) break
        tickCycle(lk, lh, lFlex, la)
        if (this.state !== STATE.HK_LEFT_PEAK) break
        if (lk.y > lh.y + T.LEAVE_PEAK_Y_GAP) {
          this.state = STATE.HK_LEFT_LOWERING
          this._hkPrevDriveAnkleY = la?.y ?? null
        }
        break
      case STATE.HK_LEFT_LOWERING:
        if (abortByTimeout()) break
        tickCycle(lk, lh, lFlex, la)
        if (this.state !== STATE.HK_LEFT_LOWERING) break
        if (
          lk.y >= lh.y + T.RETURN_STANCE_Y_GAP &&
          rk.y >= rh.y + 0.01
        ) {
          finishRep('left')
        }
        break
      case STATE.HK_RIGHT_DRIVING:
        if (abortByTimeout()) break
        tickCycle(rk, rh, rFlex, ra)
        if (this.state !== STATE.HK_RIGHT_DRIVING) break
        if (rk.y <= rh.y + T.KNEE_PEAK_Y_EPS) {
          if (
            this._hkPrevPeakTs != null &&
            now - this._hkPrevPeakTs > T.CADENCE_MAX_MS
          ) {
            this._hkCadenceSlowRep = true
          }
          this._hkPrevPeakTs = now
          this.state = STATE.HK_RIGHT_PEAK
        } else if (
          standingBoth &&
          rk.y > rh.y + T.RETURN_STANCE_Y_GAP * 0.6
        ) {
          this.state = STATE.HK_STANDING
          this._hkSide = null
          this._hkDriveEnteredAt = null
          this._hkMinKneeHipGap = Infinity
          this._hkPrevDriveAnkleY = null
        }
        break
      case STATE.HK_RIGHT_PEAK:
        if (abortByTimeout()) break
        tickCycle(rk, rh, rFlex, ra)
        if (this.state !== STATE.HK_RIGHT_PEAK) break
        if (rk.y > rh.y + T.LEAVE_PEAK_Y_GAP) {
          this.state = STATE.HK_RIGHT_LOWERING
          this._hkPrevDriveAnkleY = ra?.y ?? null
        }
        break
      case STATE.HK_RIGHT_LOWERING:
        if (abortByTimeout()) break
        tickCycle(rk, rh, rFlex, ra)
        if (this.state !== STATE.HK_RIGHT_LOWERING) break
        if (
          rk.y >= rh.y + T.RETURN_STANCE_Y_GAP &&
          lk.y >= lh.y + 0.01
        ) {
          finishRep('right')
        }
        break
      default:
        break
    }

    publishMeta()

    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
      ...(repCompleted ? { highKneeRep } : {}),
      highKneeMeta: this._hkMeta,
    }
  }

  _updateSquat(angles) {
    const knee = angles.avgKneeAngle
    const T = this.T
    let repCompleted = false
    if (knee < this.minAngleThisRep) this.minAngleThisRep = knee

    switch (this.state) {
      case STATE.STANDING:
        if (knee < T.DESCENDING_ANGLE) {
          this.state = STATE.GOING_DOWN
          this.repStartTime = Date.now()
          this.minAngleThisRep = knee
          this._reachedBottom = false
        }
        break
      case STATE.GOING_DOWN:
        if (knee < T.BOTTOM_ANGLE) {
          this.state = STATE.BOTTOM
          this._reachedBottom = true
        } else if (knee > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          this.minAngleThisRep = 180
        }
        break
      case STATE.BOTTOM:
        if (knee > T.ASCENDING_ANGLE) this.state = STATE.COMING_UP
        break
      case STATE.COMING_UP:
        if (knee > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          if (this._reachedBottom) {
            this.repCount++
            this.lastRepDuration = Date.now() - this.repStartTime
            repCompleted = true
            this.repHistory.push({
              minAngle: this.minAngleThisRep,
              duration: this.lastRepDuration,
            })
          }
          this.minAngleThisRep = 180
          this._reachedBottom = false
        }
        break
    }
    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
    }
  }

  _updatePushup(angles) {
    const elbow = angles.avgElbowAngle
    const T = this.T
    let repCompleted = false
    if (elbow < this.minAngleThisRep) this.minAngleThisRep = elbow

    switch (this.state) {
      case STATE.STANDING:
      case STATE.EXTENDED:
        if (elbow < T.DESCENDING_ANGLE) {
          this.state = STATE.DESCENDING
          this.repStartTime = Date.now()
          this.minAngleThisRep = elbow
          this._reachedBottom = false
        }
        break
      case STATE.DESCENDING:
        if (elbow < T.BOTTOM_ANGLE) {
          this.state = STATE.BOTTOM
          this._reachedBottom = true
        } else if (elbow > T.EXTENDED_ANGLE) {
          this.state = STATE.EXTENDED
          this.minAngleThisRep = 180
        }
        break
      case STATE.BOTTOM:
        if (elbow > T.ASCENDING_ANGLE) this.state = STATE.ASCENDING
        break
      case STATE.ASCENDING:
        if (elbow > T.EXTENDED_ANGLE) {
          this.state = STATE.EXTENDED
          if (this._reachedBottom) {
            this.repCount++
            this.lastRepDuration = Date.now() - this.repStartTime
            repCompleted = true
            this.repHistory.push({
              minAngle: this.minAngleThisRep,
              duration: this.lastRepDuration,
            })
          }
          this.minAngleThisRep = 180
          this._reachedBottom = false
        }
        break
    }
    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
    }
  }

  _updateLunge(angles) {
    const frontKnee = Math.min(angles.leftKneeAngle, angles.rightKneeAngle)
    const T = this.T
    let repCompleted = false
    if (frontKnee < this.minAngleThisRep) this.minAngleThisRep = frontKnee

    switch (this.state) {
      case STATE.STANDING:
        if (frontKnee < T.STEPPING_ANGLE) {
          this.state = STATE.STEPPING
          this.repStartTime = Date.now()
          this.minAngleThisRep = frontKnee
          this._reachedBottom = false
        }
        break
      case STATE.STEPPING:
        if (frontKnee < T.BOTTOM_ANGLE) {
          this.state = STATE.BOTTOM
          this._reachedBottom = true
        } else if (frontKnee > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          this.minAngleThisRep = 180
        }
        break
      case STATE.BOTTOM:
        if (frontKnee > T.ASCENDING_ANGLE) this.state = STATE.COMING_UP
        break
      case STATE.COMING_UP:
        if (frontKnee > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          if (this._reachedBottom) {
            this.repCount++
            this.lastRepDuration = Date.now() - this.repStartTime
            repCompleted = true
            this.repHistory.push({
              minAngle: this.minAngleThisRep,
              duration: this.lastRepDuration,
            })
          }
          this.minAngleThisRep = 180
          this._reachedBottom = false
        }
        break
    }
    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
    }
  }

  _updateDeadlift(angles) {
    const hip = angles.avgHipAngle
    const T = this.T
    let repCompleted = false
    if (hip < this.minAngleThisRep) this.minAngleThisRep = hip

    switch (this.state) {
      case STATE.STANDING:
        if (hip < T.HINGING_ANGLE) {
          this.state = STATE.HINGING
          this.repStartTime = Date.now()
          this.minAngleThisRep = hip
          this._reachedBottom = false
        }
        break
      case STATE.HINGING:
        if (hip < T.BOTTOM_ANGLE) {
          this.state = STATE.BOTTOM
          this._reachedBottom = true
        } else if (hip > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          this.minAngleThisRep = 180
        }
        break
      case STATE.BOTTOM:
        if (hip > T.ASCENDING_ANGLE) this.state = STATE.ASCENDING
        break
      case STATE.ASCENDING:
        if (hip > T.STANDING_ANGLE) {
          this.state = STATE.STANDING
          if (this._reachedBottom) {
            this.repCount++
            this.lastRepDuration = Date.now() - this.repStartTime
            repCompleted = true
            this.repHistory.push({
              minAngle: this.minAngleThisRep,
              duration: this.lastRepDuration,
            })
          }
          this.minAngleThisRep = 180
          this._reachedBottom = false
        }
        break
    }
    return {
      repCompleted,
      state: this.state,
      repCount: this.repCount,
      minAngleThisRep: this.minAngleThisRep,
      lastRepDuration: this.lastRepDuration,
    }
  }

  getRepHistory() {
    return this.repHistory
  }
}
