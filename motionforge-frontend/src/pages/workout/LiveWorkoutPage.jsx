import { useState, useEffect, useRef, useCallback } from 'react'
import { isEnabled } from '../../utils/features'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Play, Pause, Square,
  AlertTriangle, CheckCircle, Camera, Wifi, Upload,
} from 'lucide-react'
import usePoseDetection from '../../hooks/usePoseDetection'
import { tone } from '../../theme/tone'
import { describeStage } from '../../hooks/poseInit'
import { calculateAllAngles } from '../../utils/angleCalculator3D'
import { calculateInjuryRisk, getRiskLevel, getScoreLabel } from '../../utils/accuracyScorer'
import { scoreSession, scoreLabel as sessionScoreLabel } from '../../utils/sessionScoring'
import { drawSkeleton, getErrorJoints, mapLandmarksToCoverBox } from '../../utils/skeletonRenderer'
import { detectErrors } from '../../utils/errorDetection3D'
import { Skeleton3DRenderer } from '../../utils/skeleton3D'
import { classifyExercise, isClassifierModelLoaded } from '../../utils/exerciseClassifier'
import { createMovementSession } from '../../utils/movementSession'
import { MOVEMENT_SPECS } from '../../utils/movementSpecs'
import { MOVEMENT, PERFORMANCE, LANDMARK_STABILITY } from '../../utils/constants'
import { createLandmarkStabilizer } from '../../utils/landmarkStabilizer'
import useSessionStore from '../../store/sessionStore'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { createSetTracker, readSessionSpec, setRecordFields } from '../../utils/setTracker'
import { computeAthleteMetrics, challengeResult, getCachedPersonalBest, challengeRemaining, ATHLETE_METRICS } from '../../utils/athleteMetrics'
import { liveSpeed } from '../../utils/repSpeed'   // display only: the finished reps' times (not engine logic)
import { buildSessionRecord, injuryForRecord, newClientSessionId, recordToPlanInput } from '../../utils/sessionRecord'
import LiveFlagBanner from '../../components/injury/LiveFlagBanner'
import { saveSession, setLastRecord } from '../../services/sessionService'
import {
  getLocalWorkoutPrefs, getTodayScheduleFromLocalPlan, deriveCompletionEntry,
  getDateForWeekdayIdx, getSimulatedDay, getPlanWeek,
} from '../../utils/workoutPlanGenerator'
import { EXERCISE_DISPLAY } from '../../utils/exerciseCatalog'

/** Posture-mode state hints (the movement exercises use MOVEMENT_STAGE_HINTS). */
const PHASE_HINTS = {
  PERFECT_POSTURE:  'Perfect posture — excellent alignment, keep it up',
  SLIGHT_SLOUCH:    'Slight issue — small adjustment needed',
  MODERATE_SLOUCH:  'Moderate slouch — correct your posture now',
  CRITICAL_SLOUCH:  'Critical alert — take action immediately, spine at risk',
}

/** Temporary diagnostics overlay — only with ?debug=1 in the URL. */
const DEBUG_OVERLAY = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1'

const StatBox = ({ label, value, valueClass = 'text-white', children }) => (
  <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-4">
    <p className="text-mf-muted text-[10px] font-semibold uppercase tracking-[0.16em] mb-2">{label}</p>
    {children ?? (
      <p className={['mf-display text-3xl leading-none', valueClass].join(' ')}>{value}</p>
    )}
  </div>
)

/** Form accuracy as a lime ring (display only — the value comes from the engine as before). */
const AccuracyRing = ({ value }) => {
  const r = 26, c = 2 * Math.PI * r
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" className="shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
      <circle cx="32" cy="32" r={r} fill="none" stroke="#C8FF1A" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} style={{ transition: 'stroke-dashoffset 0.5s cubic-bezier(0.22,1,0.36,1)' }} />
    </svg>
  )
}

const LiveWorkoutPage = () => {
  const navigate = useNavigate()
  const { exerciseType: storeExercise } = useSessionStore()
  const exerciseType =
    storeExercise || localStorage.getItem('mf_exercise') || 'squat'

  const isMovementExercise = Boolean(MOVEMENT_SPECS[exerciseType])

  const [isStarted,       setIsStarted]       = useState(false)
  const [isPaused,        setIsPaused]        = useState(false)
  const [repCount,        setRepCount]        = useState(0)
  // null until there's something to score — never a default 100 (utils/sessionScoring.js)
  const [currentAccuracy, setCurrentAccuracy] = useState(null)
  const [injuryRisk,      setInjuryRisk]      = useState(0)
  const [correctItems,    setCorrectItems]    = useState([])
  /** Debounced copy for AI tips panel — avoids layout shake from per-frame pose jitter. */
  const [tipsErrors, setTipsErrors] = useState([])
  const [tipsCorrectItems, setTipsCorrectItems] = useState([])
  const [bodyDetected,    setBodyDetected]    = useState(false)
  /** Start pressed, waiting for the model (+ clip playing) — the session clock isn't running yet. */
  const [isStarting,      setIsStarting]      = useState(false)
  // the session's mode (selected on Workout Setup / profile) and the Athlete 60-s challenge
  const [sessionMode] = useState(() => {
    const m = localStorage.getItem('mf_session_mode') || useProfileStore.getState().profile?.preferred_mode
    return m || 'gym'
  })
  // what this session runs (Workout Setup / "Start Set N"): ONE set of a plan / custom target, or
  // the Athlete "Max reps in 60 s" challenge (Gym never has it — a stored flag is ignored)
  const [spec] = useState(() => readSessionSpec(localStorage))
  const [challengeOn] = useState(() => sessionMode === 'athlete' && spec?.source === 'challenge')
  const [challengeLeft, setChallengeLeft] = useState(ATHLETE_METRICS.CHALLENGE_SECONDS)
  const [setSpec] = useState(() => (!challengeOn && spec?.target ? spec : null))
  const setTrackerRef = useRef(createSetTracker(null))
  const restingRef = useRef(false)          // set complete: the engine isn't fed any more
  const validCountRef = useRef(0)
  const endedRef = useRef(false)            // End runs once (button, set reached, challenge timer)
  const [setView, setSetView] = useState(null)
  const [setBanner, setSetBanner] = useState(null)
  /** Video file: model ready + clip playing, but no person for NO_PERSON_MS. */
  const [noPerson,        setNoPerson]        = useState(false)
  const lastBodyAtRef = useRef(0)
  const [sessionReps,     setSessionReps]     = useState([])
  const [currentFsmState, setCurrentFsmState] = useState(null)
  /** Movement-validator status for the UI: status message, stage hint, view tips, banners. */
  const [liveStatus, setLiveStatus] = useState(null)
  const [rejectedCount, setRejectedCount] = useState(0)
  const [debugInfo, setDebugInfo] = useState(null)
  const debugFrameCounterRef = useRef(0)

  /** `camera` = webcam; `file` = local MP4/WebM for offline exercise testing */
  const [inputSource, setInputSource] = useState('camera')
  const [videoFileName, setVideoFileName] = useState('')
  /** Mirrors `<video>.paused` for file mode controls */
  const [clipPlaybackPaused, setClipPlaybackPaused] = useState(true)

  const canvasRef       = useRef(null)
  const canvas3DRef     = useRef(null)
  const skeleton3DRef   = useRef(null)
  /** Movement exercises: validator + wrong-exercise detector + rep log (utils/movementSession.js). */
  const movementSessionRef = useRef(null)
  const consecutiveRef     = useRef(0)
  const lastErrorKeyRef    = useRef(null)
  const liveStatusSigRef   = useRef('')
  const correctItemsRef    = useRef([])
  const isStartedRef       = useRef(false)
  const isPausedRef     = useRef(false)
  const sessionRepsRef  = useRef([])
  const poseFrameHandlerRef = useRef(null)
  const landmarkStabilizerRef = useRef(createLandmarkStabilizer())
  // Tips panel: leading-edge throttle — a new cue shows at once; further changes within
  // TIPS_THROTTLE_MS are applied once at the end of that window (never postponed again)
  const tipsLastRef = useRef(0)
  const tipsTimerRef = useRef(null)
  const injuryRiskRef = useRef(0)
  // ?debug=1: per-frame processing time, real fps, cue render lag
  const perfRef = useRef({ proc: [], frameT: [], cueAt: null, renderLag: null })
  // Frame-smoothing: an error must persist this many frames before being shown to the user,
  // and must be absent this many frames before being cleared. Eliminates landmark-noise flicker.
  const errorFrameCountRef = useRef({})  // key → { streak, clearCount, shown }
  const latestErrorMapRef  = useRef({})  // key → error object (for message/severity)
  // Guards pushTips so React only re-renders when the shown error set actually
  // changes, instead of every processed frame (smoothedErrors is a fresh array each
  // frame even when its contents are identical) — frees up main-thread time that was
  // competing with pose inference for the same per-frame budget.
  const lastErrorsSignatureRef = useRef('')
  // Posture velocity filter — ignores transient movement frames (spec: > 0.3 units/sec = TRANSIENT)
  const postureVelocityRef = useRef(null)  // { x, y, time } of previous shoulder-mid position
  // Sustained bad posture tracker — escalates injury risk after 60 s of score < 65 (spec alert)
  const postureBadStartRef = useRef(null)  // performance.now() timestamp when score first dropped
  const videoBlobUrlRef    = useRef(null)
  const videoFileInputRef  = useRef(null)
  const sessionStartTimeRef = useRef(null)   // set when user hits Start
  // session record: idempotency key, start (wall clock + performance clock), active time
  const clientSessionIdRef = useRef(null)
  const sessionStartPerfRef = useRef(0)
  const activeMsRef = useRef(0)               // body detected and not paused
  const lastTrackedFrameRef = useRef(null)
  const liveScoreRef = useRef(null)            // last live score set (change-only updates)
  const postureScoreRef = useRef({ sum: 0, n: 0 })   // posture: mean over analysed frames
  const frameCountRef = useRef({ total: 0, body: 0 }) // outcome: share of the session out of frame

  useEffect(() => { isStartedRef.current = isStarted }, [isStarted])
  useEffect(() => { isPausedRef.current  = isPaused  }, [isPaused])

  // One movement session per selected exercise; recreated on Start (handleStart).
  useEffect(() => {
    movementSessionRef.current = isMovementExercise
      ? createMovementSession(exerciseType, { classify: classifyExercise })
      : null
  }, [exerciseType, isMovementExercise])

  useEffect(() => {
    if (canvas3DRef.current && !skeleton3DRef.current) {
      skeleton3DRef.current = new Skeleton3DRenderer(canvas3DRef.current)
    }
    return () => {
      if (skeleton3DRef.current) {
        skeleton3DRef.current.dispose()
        skeleton3DRef.current = null
      }
    }
  }, [])

  const poseFrameBridge = useCallback((results) => {
    poseFrameHandlerRef.current?.(results)
  }, [])

  const {
    videoRef,
    isReady,
    isLoading,
    stage: poseStage,
    fps,
    modelComplexity,
    error: cameraError,
    initPose,
    stopCamera,
  } = usePoseDetection(poseFrameBridge)

  // CLAUDE.md failure-handling spec: FPS below 20 → warn; below 15 → widen thresholds
  // by 5°. `fps` is 0 until the first ~1s measurement window completes, so only trust
  // it once it's a real positive reading — otherwise every session would start "low fps".
  const fpsKnown  = fps > 0
  const lowFps    = fpsKnown && fps < 20
  const veryLowFps = fpsKnown && fps < 15
  useEffect(() => {
    movementSessionRef.current?.setWiden(veryLowFps ? 5 : 0)
  }, [veryLowFps])

  useEffect(() => () => {
    if (videoBlobUrlRef.current) {
      URL.revokeObjectURL(videoBlobUrlRef.current)
      videoBlobUrlRef.current = null
    }
  }, [])

  const handleInputSourceChange = useCallback((next) => {
    if (next === inputSource) return
    stopCamera()
    setIsStarting(false)
    const v = videoRef.current
    if (v?.srcObject) {
      const stream = v.srcObject
      stream.getTracks?.().forEach((t) => t.stop())
      v.srcObject = null
    }
    if (next === 'camera') {
      if (videoBlobUrlRef.current) {
        URL.revokeObjectURL(videoBlobUrlRef.current)
        videoBlobUrlRef.current = null
      }
      if (v) {
        v.pause()
        v.removeAttribute('src')
        v.loop = false
        v.load()
      }
      setVideoFileName('')
    }
    setInputSource(next)
  }, [inputSource, stopCamera, videoRef])

  const handleVideoFileChange = useCallback((e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !videoRef.current) return
    stopCamera()
    setIsStarting(false)
    const v = videoRef.current
    if (v.srcObject) {
      v.srcObject.getTracks?.().forEach((t) => t.stop())
      v.srcObject = null
    }
    if (videoBlobUrlRef.current) {
      URL.revokeObjectURL(videoBlobUrlRef.current)
      videoBlobUrlRef.current = null
    }
    const url = URL.createObjectURL(file)
    videoBlobUrlRef.current = url
    v.src = url
    v.loop = true
    v.muted = true
    v.playsInline = true

    const holdPreviewPaused = () => {
      try {
        v.pause()
        v.currentTime = 0
      } catch {
        /* seek may race before decoder ready */
      }
    }
    v.addEventListener('loadeddata', holdPreviewPaused, { once: true })
    if (v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      holdPreviewPaused()
    }

    setVideoFileName(file.name)
    setInputSource('file')
  }, [stopCamera, videoRef])

  const pushTips = useCallback((errors) => {
    const apply = () => {
      tipsTimerRef.current = null
      tipsLastRef.current = performance.now()
      // most severe first
      setTipsErrors([...errors].sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1)))
      setTipsCorrectItems(correctItemsRef.current)
      if (DEBUG_OVERLAY) perfRef.current.cueAt = performance.now()
    }
    window.clearTimeout(tipsTimerRef.current)
    const wait = MOVEMENT.TIPS_THROTTLE_MS - (performance.now() - tipsLastRef.current)
    if (wait <= 0) apply()
    else tipsTimerRef.current = window.setTimeout(apply, wait)
  }, [])

  const setInjuryRiskIfChanged = useCallback((v) => {
    if (v === injuryRiskRef.current) return
    injuryRiskRef.current = v
    setInjuryRisk(v)
  }, [])

  const onResults = useCallback((results) => {
    // per-joint robustness first: jumps / low-visibility joints hold their last good position
    // ≤ 200 ms, then count as missing; smoothed more below 20 fps (utils/landmarkStabilizer)
    const stable = landmarkStabilizerRef.current.process(results.poseLandmarks, results.poseWorldLandmarks ?? null, performance.now(), fps)
    const landmarks      = stable.image
    const worldLandmarks = stable.world ?? null
    setBodyDetected(!!landmarks)
    if (landmarks) { lastBodyAtRef.current = performance.now(); setNoPerson(false) }
    const trackReps = isStartedRef.current && !isPausedRef.current && !restingRef.current
    const nowMs = performance.now()
    // active time: frames with a body while the set runs (gaps capped so a stall isn't counted)
    if (trackReps && landmarks && lastTrackedFrameRef.current != null) activeMsRef.current += Math.min(250, nowMs - lastTrackedFrameRef.current)
    lastTrackedFrameRef.current = trackReps && landmarks ? nowMs : null
    if (trackReps) { frameCountRef.current.total++; if (landmarks) frameCountRef.current.body++ }
    if (DEBUG_OVERLAY) {
      const pf = perfRef.current
      pf.frameT.push(nowMs); if (pf.frameT.length > 60) pf.frameT.shift()
    }

    if (!landmarks) {
      if (canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d')
        ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
      }
      // person left the frame: pause; the validator re-establishes its baseline on return
      if (trackReps && movementSessionRef.current) movementSessionRef.current.onNoPose(nowMs)
      return
    }

    // Pass world landmarks for accurate metric-space angle math;
    // image landmarks are kept internally for normalised spatial comparisons.
    const angles = calculateAllAngles(landmarks, worldLandmarks)

    const drawJoints = (errJoints, jointStates = null) => {
      if (canvasRef.current) {
        const vw = videoRef.current?.videoWidth || 640
        const vh = videoRef.current?.videoHeight || 480
        // The <video> is displayed with object-fit: cover (cropped to fill its box);
        // remap landmarks into that same cropped space before drawing at the box's
        // actual on-screen size, so the overlay can't drift from the visible video.
        const boxW = canvasRef.current.clientWidth || vw
        const boxH = canvasRef.current.clientHeight || vh
        const mappedLandmarks = mapLandmarksToCoverBox(landmarks, vw, vh, boxW, boxH)
        drawSkeleton(canvasRef.current, mappedLandmarks, errJoints, boxW, boxH, jointStates)
      }
      // World landmarks (metric, hip-centered, stable depth) — same data the angle engine uses.
      if (skeleton3DRef.current && worldLandmarks) skeleton3DRef.current.update(worldLandmarks, errJoints, jointStates)
    }

    // posture analysis only (movement exercises use the session's running score below)
    const updateInjury = (errors) => {
      const primaryKey = errors[0]?.key || null
      // an error-free stretch is not "the same error" — it used to add +20 on its own
      if (primaryKey && primaryKey === lastErrorKeyRef.current) consecutiveRef.current++
      else { consecutiveRef.current = 0; lastErrorKeyRef.current = primaryKey }
      return calculateInjuryRisk(errors, consecutiveRef.current)
    }

    // ── Movement exercises: full-movement validator + wrong-exercise detector ────────
    if (isMovementExercise) {
      const session = movementSessionRef.current
      if (!trackReps || !session) {
        drawJoints([], {})            // before Start: nothing is judged, so nothing is green
        return
      }
      const fr = session.onFrame(angles, landmarks.map((l) => l?.visibility ?? 0), nowMs)
      drawJoints([], fr.jointStates)

      const errorsSignature = fr.errors.map((e) => e.key).sort().join(',') + '|' + (fr.cue?.key ?? '')
      if (errorsSignature !== lastErrorsSignatureRef.current) {
        lastErrorsSignatureRef.current = errorsSignature
        pushTips(fr.cue ? [fr.cue] : [])
      }
      correctItemsRef.current = fr.correctItems

      // required joints unreliable for > 1 s: counting is paused (they read as missing) — say why
      const req = MOVEMENT_SPECS[exerciseType]?.required ?? {}
      const lost = landmarkStabilizerRef.current.unreliableMs([...(req.body ?? []), ...(req.left ?? []), ...(req.right ?? [])], nowMs) > LANDMARK_STABILITY.KEY_UNRELIABLE_MS
      const status = {
        status: lost ? 'missing' : fr.status, message: lost ? 'Move so your full body is visible' : fr.message, stageHint: fr.stageHint,
        viewNotes: fr.viewNotes, banner: fr.banner,
        mismatch: fr.mismatch.active ? fr.mismatch.message : null,
      }
      const sig = JSON.stringify(status)
      if (sig !== liveStatusSigRef.current) { liveStatusSigRef.current = sig; setLiveStatus(status) }

      // revoked = reps that ended while a wrong-exercise mismatch was building up (the session
      // has already marked them not counted; a new array so React re-renders)
      if (fr.newReps.length || fr.revokedReps?.length) {
        sessionRepsRef.current = [...sessionRepsRef.current, ...fr.newReps]
        setSessionReps(sessionRepsRef.current)
        setRepCount(fr.repCount)
        validCountRef.current = fr.repCount
        setRejectedCount(fr.rejectedCount)
      } else if (fr.timedReps?.length) {
        // display only: a counted rep's real time just became known (rep.extra.time_ms) → re-render the speed cue
        sessionRepsRef.current = [...sessionRepsRef.current]
        setSessionReps(sessionRepsRef.current)
      }
      // live Overall Form Score — the same function and inputs the summary uses
      const live = scoreSession({
        reps: sessionRepsRef.current, activeSeconds: activeMsRef.current / 1000,
        mismatchSeconds: session.mismatchMs(nowMs) / 1000,
      }).score
      if (live !== liveScoreRef.current) { liveScoreRef.current = live; setCurrentAccuracy(live) }
      setInjuryRiskIfChanged(fr.injury.score)        // running session score (utils/injuryRisk)

      if (DEBUG_OVERLAY) {
        const pf = perfRef.current
        pf.proc.push(performance.now() - nowMs); if (pf.proc.length > 60) pf.proc.shift()
        debugFrameCounterRef.current++
        if (debugFrameCounterRef.current % 15 === 0) {
          const span = pf.frameT.length > 1 ? pf.frameT.at(-1) - pf.frameT[0] : 0
          const sortedProc = [...pf.proc].sort((a, b) => a - b)
          setDebugInfo({
            ...fr.debug, fps, classifierLoaded: isClassifierModelLoaded(),
            realFps: span ? Math.round(((pf.frameT.length - 1) * 1000) / span) : null,
            procP50: sortedProc[Math.floor(0.5 * (sortedProc.length - 1))]?.toFixed(1),
            procP95: sortedProc[Math.floor(0.95 * (sortedProc.length - 1))]?.toFixed(1),
            renderLag: pf.renderLag,
          })
        }
      }
      return
    }

    // ── Posture analysis (unchanged path) ─────────────────────────────────────────────
    // ── Posture velocity filter — ignore transient movement frames ───────────────
    let isTransientMove = false
    if (exerciseType === 'posture_analysis') {
      const sm  = angles.landmarks?.shoulderMid
      const now = performance.now()
      if (sm && postureVelocityRef.current) {
        const dt = (now - postureVelocityRef.current.time) / 1000
        if (dt > 0) {
          const dx = sm.x - postureVelocityRef.current.x
          const dy = sm.y - postureVelocityRef.current.y
          const vel = Math.sqrt(dx * dx + dy * dy) / dt
          if (vel > 0.3) isTransientMove = true
        }
      }
      if (sm) postureVelocityRef.current = { x: sm.x, y: sm.y, time: now }
    }

    const rawErrors = isTransientMove ? [] : detectErrors(angles, exerciseType, null)

    // ── Frame-smoothing: debounce noisy single-frame error spikes ────────────────
    // An error must appear in SHOW_FRAMES consecutive frames before displayed,
    // and absent CLEAR_FRAMES frames before hidden (~270 ms / ~133 ms at 30 FPS).
    const SHOW_FRAMES  = 8
    const CLEAR_FRAMES = 4

    rawErrors.forEach(e => { latestErrorMapRef.current[e.key] = e })
    const counts      = errorFrameCountRef.current
    const currentKeys = new Set(rawErrors.map(e => e.key))
    const allTracked  = new Set([...Object.keys(counts), ...currentKeys])

    allTracked.forEach(key => {
      if (!counts[key]) counts[key] = { streak: 0, clearCount: 0, shown: false }
      if (currentKeys.has(key)) {
        counts[key].streak++
        counts[key].clearCount = 0
        if (counts[key].streak >= SHOW_FRAMES) counts[key].shown = true
      } else {
        counts[key].clearCount++
        counts[key].streak = 0
        if (counts[key].clearCount >= CLEAR_FRAMES) {
          counts[key].shown = false
          delete counts[key]
          delete latestErrorMapRef.current[key]
        }
      }
    })

    let smoothedErrors = Object.entries(counts)
      .filter(([, c]) => c.shown)
      .map(([key]) => latestErrorMapRef.current[key])
      .filter(Boolean)

    drawJoints(getErrorJoints(smoothedErrors))
    correctItemsRef.current = []

    const errorsSignature = smoothedErrors.map(e => e.key).sort().join(',')
    if (errorsSignature !== lastErrorsSignatureRef.current) {
      lastErrorsSignatureRef.current = errorsSignature
      pushTips(smoothedErrors)
    }

    // ── Posture: derive state + live score from smoothed errors ──────────────────
    {
      const POSTURE_DEDUCTIONS = {
        posture_fhp_warning:            15,
        posture_fhp_critical:           30,
        posture_spine_warning:          15,
        posture_spine_critical:         30,
        posture_shoulder_tilt_warning:  10,
        posture_shoulder_tilt_critical: 20,
        posture_neck_tilt_warning:      10,
        posture_neck_tilt_critical:     15,
        posture_rounded_shoulders:      20,
        posture_lateral_tilt:           10,
      }
      const postureScore = Math.max(
        0,
        smoothedErrors.reduce((s, e) => s - (POSTURE_DEDUCTIONS[e.key] ?? 10), 100),
      )
      setCurrentAccuracy(postureScore)
      if (trackReps) { postureScoreRef.current.sum += postureScore; postureScoreRef.current.n++ }

      const criticalCount = smoothedErrors.filter(e => e.severity === 'high').length
      const warningCount  = smoothedErrors.filter(e => e.severity !== 'high').length
      let postureState
      if      (criticalCount > 0)                    postureState = 'CRITICAL_SLOUCH'
      else if (warningCount >= 2 || postureScore < 70) postureState = 'MODERATE_SLOUCH'
      else if (warningCount === 1)                   postureState = 'SLIGHT_SLOUCH'
      else                                           postureState = 'PERFECT_POSTURE'
      setCurrentFsmState(postureState)

      // Sustained bad posture alert — escalate injury risk after 60 s below 65 points
      const now = performance.now()
      if (postureScore < 65) {
        if (!postureBadStartRef.current) postureBadStartRef.current = now
      } else if (postureScore > 75) {
        postureBadStartRef.current = null
      }
    }

    if (!trackReps) return
    let injury = updateInjury(smoothedErrors)
    if (postureBadStartRef.current != null) {
      const badDuration = performance.now() - postureBadStartRef.current
      if (badDuration > 60000) injury = Math.min(100, injury + 40)
    }
    setInjuryRiskIfChanged(injury)
  }, [exerciseType, isMovementExercise, videoRef, fps, pushTips, setInjuryRiskIfChanged])

  useEffect(() => {
    poseFrameHandlerRef.current = onResults
    return () => { poseFrameHandlerRef.current = null }
  }, [onResults])

  useEffect(() => () => window.clearTimeout(tipsTimerRef.current), [])

  // ?debug=1: time from the frame that set the tips to the panel being committed
  useEffect(() => {
    const pf = perfRef.current
    if (DEBUG_OVERLAY && pf.cueAt != null) { pf.renderLag = Math.round(performance.now() - pf.cueAt); pf.cueAt = null }
  }, [tipsErrors])

  const handleStart = useCallback(async () => {
    if (isStarting) return
    // Pose detection must be READY (model loaded, webcam running / clip actually playing)
    // before the session starts — the clock, "Recording reps" and active time start here, never
    // during the model download.
    const mode = inputSource === 'file' ? 'file' : 'camera'
    setIsStarting(true)
    const ok = isReady || await initPose({ mode })
    setIsStarting(false)
    if (!ok) return                    // error panel (with Retry), or cancelled by a source switch
    movementSessionRef.current = isMovementExercise
      ? createMovementSession(exerciseType, { classify: classifyExercise })
      : null
    liveStatusSigRef.current = ''
    setLiveStatus(null)
    setRejectedCount(0)
    consecutiveRef.current     = 0
    lastErrorKeyRef.current    = null
    correctItemsRef.current    = []
    lastErrorsSignatureRef.current = ''
    errorFrameCountRef.current = {}
    latestErrorMapRef.current  = {}
    postureVelocityRef.current = null
    postureBadStartRef.current = null
    sessionRepsRef.current = []
    setSessionReps([])
    setRepCount(0)
    setCurrentAccuracy(null)
    liveScoreRef.current = null
    postureScoreRef.current = { sum: 0, n: 0 }
    frameCountRef.current = { total: 0, body: 0 }
    setInjuryRisk(0)
    injuryRiskRef.current = 0
    window.clearTimeout(tipsTimerRef.current); tipsLastRef.current = 0
    setTipsErrors([])
    setTipsCorrectItems([])
    setCurrentFsmState(null)
    sessionStartTimeRef.current = Date.now()
    sessionStartPerfRef.current = performance.now()
    clientSessionIdRef.current = newClientSessionId()
    activeMsRef.current = 0
    lastTrackedFrameRef.current = null
    lastBodyAtRef.current = performance.now()
    setNoPerson(false)
    setTrackerRef.current = createSetTracker(setSpec ? { reps: setSpec.target.reps } : null)
    restingRef.current = false
    validCountRef.current = 0
    endedRef.current = false
    setSetView(setTrackerRef.current.state(Date.now()))
    setSetBanner(null)
    setIsStarted(true)
    setIsPaused(false)
  }, [setSpec, isStarting, isReady, initPose, inputSource, exerciseType, isMovementExercise])

  // Video file: model ready and the clip playing, but no person found for NO_PERSON_MS → say so
  // (paused time doesn't count)
  useEffect(() => {
    if (inputSource !== 'file' || !isReady) return
    lastBodyAtRef.current = performance.now()
    const id = window.setInterval(() => {
      const v = videoRef.current
      if (!v || v.paused) { lastBodyAtRef.current = performance.now(); return }
      if (performance.now() - lastBodyAtRef.current >= PERFORMANCE.NO_PERSON_MS) setNoPerson(true)
    }, 500)
    return () => { window.clearInterval(id); setNoPerson(false) }
  }, [inputSource, isReady, videoRef])

  const handlePause = useCallback(() => setIsPaused((p) => !p), [])

  useEffect(() => {
    if (inputSource !== 'file') {
      setClipPlaybackPaused(true)
      return
    }
    const v = videoRef.current
    if (!v) return
    const sync = () => setClipPlaybackPaused(v.paused)
    v.addEventListener('pause', sync)
    v.addEventListener('play', sync)
    sync()
    return () => {
      v.removeEventListener('pause', sync)
      v.removeEventListener('play', sync)
    }
  }, [inputSource, isReady, videoRef])

  useEffect(() => {
    if (inputSource !== 'file' || !isStarted || !isReady) return
    const v = videoRef.current
    if (!v) return
    if (!(v.currentSrc || v.src || '').trim()) return
    if (isPaused) {
      v.pause()
    } else {
      void v.play()
    }
  }, [isPaused, inputSource, isStarted, isReady, videoRef])

  const toggleClipPlayback = useCallback(() => {
    const v = videoRef.current
    if (!v || inputSource !== 'file' || !isReady) return
    if (v.paused) void v.play()
    else v.pause()
  }, [inputSource, isReady, videoRef])

  const handleEnd = useCallback(() => {
    // one session per run: End button, target reached and challenge timer all come here — the
    // first call wins (the same client_session_id makes a repeat save idempotent anyway)
    if (endedRef.current) return
    endedRef.current = true
    // a 60-s challenge counts only when it ran its full minute (ended by the timer)
    const challengeDone = challengeOn && sessionStartTimeRef.current != null &&
      challengeRemaining(sessionStartTimeRef.current, Date.now()) === 0
    stopCamera()
    const store = useSessionStore.getState()
    store.updateAccuracy(currentAccuracy)

    // One session record per completed run (utils/sessionRecord.js): summaries only — never
    // landmarks, angle streams or video. Saved through the outbox, so nothing is lost offline.
    const endedAt = new Date()
    const startedAt = sessionStartTimeRef.current ? new Date(sessionStartTimeRef.current) : endedAt
    const summary = movementSessionRef.current?.summary(performance.now()) ?? null
    // the user's selected / profile mode — never derived from the exercise
    const mode = sessionMode
    const today = getTodayScheduleFromLocalPlan(mode, getLocalWorkoutPrefs())
    const draft = buildSessionRecord({
      clientSessionId: clientSessionIdRef.current ?? newClientSessionId(),
      startedAt, endedAt, activeMs: activeMsRef.current, mode, exerciseType, summary,
      sessionStartPerf: sessionStartPerfRef.current,
      postureScore: postureScoreRef.current.n ? postureScoreRef.current.sum / postureScoreRef.current.n : null,
      frameStats: { outOfFrameShare: frameCountRef.current.total ? 1 - frameCountRef.current.body / frameCountRef.current.total : 0 },
      // movement exercises: the same running session score the live indicator showed
      injury: summary?.injury ?? injuryForRecord(injuryRisk, summary?.errorCounts ?? {}),
      sets: setRecordFields(challengeOn ? { source: 'challenge' } : setSpec, setTrackerRef.current.reached()),
    })
    const planEntry = deriveCompletionEntry(recordToPlanInput(draft), today)
    const planned = planEntry
      ? { ...draft, plan: { date: getDateForWeekdayIdx(getSimulatedDay()), plan_week: getPlanWeek(), reps_target: planEntry.reps_target } }
      : draft
    // Athlete sessions: performance stats from the record's own per-rep data (utils/athleteMetrics)
    // provisional (from the last best the server reported); the server decides the personal
    // best when the session syncs (POST /sessions/complete) and the summary then shows its value
    const challenge = challengeDone
      ? challengeResult(draft.reps_valid ?? 0, getCachedPersonalBest(localStorage, useAuthStore.getState().user?.id, exerciseType))
      : null
    const athleteMetrics = computeAthleteMetrics(planned, { challenge })
    const record = athleteMetrics ? { ...planned, athlete_metrics: athleteMetrics } : planned
    setLastRecord(record)
    saveSession(record)        // queued first; sent now or on reconnect (idempotent)

    store.endSession()
    navigate(`/workout/summary?cid=${record.client_session_id}`, { state: { record } })
  }, [stopCamera, navigate, exerciseType, currentAccuracy, injuryRisk, sessionMode, challengeOn, setSpec])

  // 60-s challenge: visible countdown once tracking runs; the session ends itself at 0
  const handleEndRef = useRef(handleEnd)
  useEffect(() => { handleEndRef.current = handleEnd }, [handleEnd])
  useEffect(() => {
    if (!challengeOn || !isStarted) return
    const id = window.setInterval(() => {
      const left = challengeRemaining(sessionStartTimeRef.current ?? Date.now(), Date.now())
      setChallengeLeft(left)
      if (left === 0) { window.clearInterval(id); handleEndRef.current() }
    }, 200)
    return () => window.clearInterval(id)
  }, [challengeOn, isStarted])

  // One set per session: reads the valid-rep count; when the set's reps are reached →
  // "Set N complete ✓" ~2 s → handleEnd (the same path as the End button, runs once)
  useEffect(() => {
    if (!isStarted || !setSpec) return undefined
    const id = window.setInterval(() => {
      const res = setTrackerRef.current.update(validCountRef.current, Date.now())
      for (const e of res.events) {
        if (e.type === 'set_complete') setSetBanner({ text: `Set ${setSpec.set_number} complete ✓` })
        if (e.type === 'finish') handleEndRef.current()
      }
      // after the set is complete the engine isn't fed: no more reps, errors or mismatch evidence
      restingRef.current = !res.state.counting
      setSetView((prev) => (prev && prev.phase === res.state.phase && prev.repsInSet === res.state.repsInSet ? prev : res.state))
    }, 200)
    return () => window.clearInterval(id)
  }, [isStarted, setSpec])

  useEffect(() => () => stopCamera(), [stopCamera])

  const scoreLabel   = sessionScoreLabel(currentAccuracy)
  const riskLevel    = getRiskLevel(injuryRisk)
  const exerciseName = EXERCISE_DISPLAY[exerciseType] || exerciseType

  return (
    <div className="min-h-screen bg-mf-bg text-white flex flex-col">

      {/* Header */}
      <header className="h-16 bg-black/80 border-b border-white/[0.08] flex items-center justify-between gap-3 px-4 sm:px-6 shrink-0 z-40">
        <button
          onClick={() => { stopCamera(); navigate('/workout/setup') }}
          className="group flex items-center gap-2 h-10 pl-1.5 pr-4 rounded-full bg-white/[0.06] border border-white/10 text-white/80 hover:text-white hover:border-mf-lime/40 transition-colors text-sm mf-focus"
        >
          <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center transition-transform group-hover:-translate-x-0.5"><ArrowLeft size={15} /></span>
          Back
        </button>
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wider bg-mf-lime text-black px-3 py-1.5 rounded-full truncate">
            {exerciseName}
          </span>
          <span className="mf-display text-white text-2xl hidden sm:block pt-[2px]">Live Workout</span>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">

        {/* LEFT — Camera */}
        <div className="lg:w-1/2 flex flex-col bg-black/60 border-r border-mf-lime/20">

          <div className="border-b border-white/[0.08] shrink-0 space-y-2 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className={[
                  'w-2 h-2 rounded-full shrink-0',
                  isReady ? 'bg-mf-lime text-mf-lime mf-live-dot' : 'bg-white/20',
                ].join(' ')} />
                <span className="text-xs text-mf-muted truncate">
                  {inputSource === 'file' ? 'Video file (offline test)' : 'Live camera'}
                </span>
              </div>
              {isStarted && !isPaused && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.16em] text-mf-danger border border-mf-danger/40 bg-mf-danger/10 px-2.5 py-1 rounded-full shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-mf-danger text-mf-danger mf-live-dot" /> LIVE
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={videoFileInputRef}
                aria-label="Choose a video file"
                type="file"
                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                className="hidden"
                onChange={handleVideoFileChange}
              />
              <div className="flex rounded-full border border-white/10 p-0.5 bg-black/60">
                <button
                  type="button"
                  onClick={() => handleInputSourceChange('camera')}
                  disabled={isStarted}
                  title={isStarted ? 'End the workout to switch the input' : undefined}
                  className={[
                    'px-3.5 py-1 text-[11px] font-semibold rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
                    inputSource === 'camera'
                      ? 'bg-mf-lime text-black'
                      : 'text-mf-muted hover:text-white',
                  ].join(' ')}
                >
                  Webcam
                </button>
                <button
                  type="button"
                  onClick={() => handleInputSourceChange('file')}
                  disabled={isStarted}
                  title={isStarted ? 'End the workout to switch the input' : undefined}
                  className={[
                    'px-3.5 py-1 text-[11px] font-semibold rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
                    inputSource === 'file'
                      ? 'bg-mf-lime text-black'
                      : 'text-mf-muted hover:text-white',
                  ].join(' ')}
                >
                  Video file
                </button>
              </div>
              {inputSource === 'file' && (
                <>
                  <button
                    type="button"
                    onClick={() => videoFileInputRef.current?.click()}
                    disabled={isStarted}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-white/15 text-[11px] text-white hover:border-mf-lime/50 disabled:opacity-50"
                  >
                    <Upload size={12} /> Choose file
                  </button>
                  <span className="text-[10px] text-mf-muted truncate max-w-[140px]" title={videoFileName}>
                    {videoFileName || 'No file'}
                  </span>
                </>
              )}
            </div>
            {inputSource === 'file' && (
              <p className="text-[10px] text-white/40 leading-snug">
                Upload shows a paused preview until you press Start Workout. Side-view, full body. Playback loops. Pause workout pauses the clip; you can also pause the clip alone below.
              </p>
            )}
          </div>

          {/* Video + canvas stack */}
          <div className="relative flex-1 bg-black overflow-hidden" style={{ minHeight: '300px' }}>

            {/* Loading overlay */}
            {isLoading && (() => {
              const st = describeStage(poseStage)
              const pct = poseStage?.stage === 'loading' && poseStage.total ? Math.min(100, (100 * (poseStage.loaded || 0)) / poseStage.total) : null
              return (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 gap-4">
                  <div className="w-12 h-12 border-4 border-white/10 border-t-mf-lime rounded-full animate-spin" />
                  <div className="text-center w-56">
                    <p className="text-white font-medium">{st.title}</p>
                    {st.detail && <p className="text-mf-muted text-sm mt-1">{st.detail}</p>}
                    {pct != null && (
                      <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-mf-lime transition-[width]" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                </div>
              )
            })()}

            {/* Camera error */}
            {cameraError && !isLoading && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 gap-4 p-6 text-center">
                <div className="w-16 h-16 bg-mf-danger/15 border border-mf-danger/40 rounded-full flex items-center justify-center">
                  <Camera size={28} className="text-mf-danger" />
                </div>
                <div>
                  <p className="text-white font-semibold text-lg mb-1">
                    {inputSource === 'file' ? 'Tracking failed to start' : 'Pose tracking failed to start'}
                  </p>
                  <p className="text-mf-muted text-sm leading-relaxed">
                    {inputSource === 'file'
                      ? 'Pick a readable MP4/WebM, or check the error below.'
                      : 'Allow camera access, or check the error below.'}
                  </p>
                  <p className="text-mf-danger text-xs mt-2">{cameraError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => (isStarted ? initPose({ mode: inputSource === 'file' ? 'file' : 'camera' }) : handleStart())}
                  className="px-6 py-2.5 bg-mf-lime rounded-full text-black text-sm font-semibold hover:bg-mf-lime-hover transition-colors"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Idle — hide when a file clip is loaded so the paused preview stays visible */}
            {!isReady && !isLoading && !cameraError &&
              !(inputSource === 'file' && videoFileName) && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-black/80">
                <div className="w-20 h-20 bg-mf-lime/10 border border-mf-lime/30 rounded-full flex items-center justify-center">
                  <Camera size={36} className="text-mf-lime" />
                </div>
                <div className="text-center px-4">
                  <p className="mf-display text-white text-3xl">
                    {inputSource === 'file' ? 'No video loaded' : 'Camera not started'}
                  </p>
                  <p className="text-mf-muted text-sm mt-1">
                    {inputSource === 'file'
                      ? 'Choose a video file, then press Start Workout'
                      : 'Click Start Workout to activate'}
                  </p>
                </div>
              </div>
            )}

            {inputSource === 'file' && videoFileName && !isReady && !isLoading && !cameraError && (
              <div className="absolute bottom-14 left-0 right-0 z-[8] flex justify-center px-4 pointer-events-none">
                <p className="rounded-lg bg-black/65 px-3 py-1.5 text-center text-[11px] text-white/90 shadow-lg">
                  Clip loaded — paused preview. Press <span className="font-semibold text-white">Start Workout</span> to play and track.
                </p>
              </div>
            )}

            {/* Mirrored video — webcam uses autoplay; file clips stay paused until Start Workout */}
            <video
              ref={videoRef}
              className="absolute inset-0 w-full h-full object-cover"
              style={{ transform: 'scaleX(-1)' }}
              autoPlay={inputSource === 'camera'}
              preload={inputSource === 'file' ? 'auto' : 'metadata'}
              muted
              playsInline
            />

            {/* AR canvas — mirrored to match video */}
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ transform: 'scaleX(-1)' }}
            />

            {setBanner && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-2xl bg-black/75 border border-mf-lime/60 px-6 py-2.5 text-center">
                <p className="mf-display text-3xl text-mf-lime">{setBanner.text}</p>
              </div>
            )}

            {challengeOn && (
              <div className="absolute top-3 right-3 z-20 rounded-2xl bg-black/70 border border-mf-athlete/60 px-4 py-2 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-mf-athlete">Max reps in 60 s</p>
                <p className={['mf-display text-4xl tabular-nums', challengeLeft <= 10 ? 'text-mf-danger' : 'text-white'].join(' ')}>
                  {isStarted ? `${challengeLeft}s` : '60s'}
                </p>
              </div>
            )}

            {/* No body banner */}
            {isReady && !bodyDetected && (
              <div className="absolute bottom-0 left-0 right-0 bg-black/80 border-t border-mf-danger/50 px-4 py-2 flex items-center gap-2">
                <Wifi size={14} className="text-mf-danger shrink-0" />
                <p className="text-white/90 text-xs">
                  {inputSource === 'file'
                    ? (noPerson
                      ? 'No person detected in this video. Use a clip of a real person, full body in frame, side or 45° view.'
                      : 'Looking for a person in the video…')
                    : 'No body detected — ensure your full body is visible in the frame'}
                </p>
              </div>
            )}
          </div>

          {/* Controls bar */}
          <div className="shrink-0 border-t border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <div className={[
                  'w-2 h-2 rounded-full',
                  bodyDetected && isReady ? 'bg-mf-lime' : 'bg-white/20',
                ].join(' ')} />
                <span className={bodyDetected && isReady ? 'text-mf-lime' : 'text-mf-muted'}>
                  {bodyDetected && isReady ? 'Body Tracking Active' : 'No Body Detected'}
                </span>
              </div>
              {isStarted && (
                <span className="text-mf-muted">{isPaused ? 'Paused' : 'Recording reps'}</span>
              )}
            </div>

            {inputSource === 'file' && isReady && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/[0.04] px-3 py-2 border border-white/[0.08]">
                <p className="text-[11px] text-mf-muted leading-snug">
                  <span className={clipPlaybackPaused ? 'text-white' : 'text-white/60'}>
                    {clipPlaybackPaused ? 'Clip paused' : 'Clip playing'}
                  </span>
                  {isStarted && (
                    <span className="text-white/40">
                      {' '}
                      · Workout Pause / Resume controls the clip too
                    </span>
                  )}
                </p>
                <button
                  type="button"
                  onClick={toggleClipPlayback}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 shrink-0 px-3 py-1.5 rounded-full border border-white/15 text-xs font-medium text-white hover:border-mf-lime/50 disabled:opacity-50"
                >
                  {clipPlaybackPaused ? <Play size={14} /> : <Pause size={14} />}
                  {clipPlaybackPaused ? 'Play clip' : 'Pause clip'}
                </button>
              </div>
            )}

            <div className="flex gap-3">
              {!isStarted ? (
                <button
                  onClick={handleStart}
                  disabled={isStarting || (inputSource === 'file' && !videoFileName)}
                  className="flex-1 flex items-center justify-center gap-2 h-12 bg-mf-lime hover:bg-mf-lime-hover hover:shadow-glow-sm text-black rounded-full font-display text-xl tracking-wide uppercase transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Play size={16} /> <span className="pt-[2px]">{isStarting ? 'Starting…' : 'Start Workout'}</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={handlePause}
                    // timed challenge: the clock keeps running, so Pause is off (it would look broken)
                    disabled={challengeOn || (setView?.phase && !setView.counting)}
                    title={challengeOn ? "Timed challenge: can't pause" : undefined}
                    className={[
                      'flex-1 flex items-center justify-center gap-2 h-12 rounded-full font-display text-xl tracking-wide uppercase transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
                      isPaused
                        ? 'bg-mf-lime hover:bg-mf-lime-hover text-black'
                        : 'bg-white/[0.08] border border-white/15 hover:border-white/30 text-white',
                    ].join(' ')}
                  >
                    {isPaused ? <Play size={15} /> : <Pause size={15} />}
                    {isPaused ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    onClick={handleEnd}
                    className="flex-1 flex items-center justify-center gap-2 h-12 bg-mf-danger/15 border border-mf-danger/50 hover:bg-mf-danger/25 text-mf-danger rounded-full font-display text-xl tracking-wide uppercase transition-colors"
                  >
                    <Square size={15} /> <span className="pt-[2px]">End Workout</span>
                  </button>
                </>
              )}
            </div>
            {challengeOn && isStarted && (
              <p className="text-[11px] text-mf-muted text-center">Timed challenge: can't pause</p>
            )}
            {setSpec && (
              <div className="rounded-2xl bg-black/60 border border-mf-lime/30 px-4 py-3 flex items-center justify-between gap-3" data-testid="set-line">
                <p className="mf-display text-white text-3xl sm:text-4xl leading-none pt-[2px]">
                  Set {setSpec.set_number} of {setSpec.target.sets} ·{' '}
                  <span key={setView?.repsInSet ?? 0} className="inline-block text-mf-lime tabular-nums mf-pop">{setView?.repsInSet ?? 0}</span>
                  <span className="text-mf-lime"> / {setSpec.target.reps}</span>
                </p>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-mf-muted shrink-0">reps · {setSpec.source === 'plan' ? 'Plan' : 'Custom'}</span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT — 3-D skeleton + Feedback (scrollbar-gutter avoids horizontal jump when scrollbar toggles) */}
        <div className="lg:w-1/2 flex flex-col overflow-y-auto [scrollbar-gutter:stable] bg-black/60 lg:border-l lg:border-mf-lime/20">

          {/* Three.js panel */}
          <div className="shrink-0 border-b border-white/[0.08]">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mf-muted">3D Skeleton Overlay</span>
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mf-lime">Three.js</span>
            </div>
            <div className="bg-black" style={{ height: '260px' }}>
              <canvas
                ref={canvas3DRef}
                width={560}
                height={260}
                className="w-full h-full"
              />
            </div>
          </div>

          {/* Diagnostics overlay — only with ?debug=1 (DEBUG_OVERLAY) */}
          {debugInfo && (
            <div className="p-3 bg-black/80 border-b border-mf-danger/35 text-[10px] font-mono text-mf-lime leading-tight whitespace-pre-wrap">
              {`DEBUG  fps=${debugInfo.fps}  status=${debugInfo.status}  view=${debugInfo.view}  stage=${debugInfo.stage}
units: ${Object.entries(debugInfo.units ?? {}).map(([k, u]) => `${k}:${u.stage}${u.value != null ? `@${Math.round(u.value)}` : ''}`).join('  ')}
joints: ${Object.entries(debugInfo.jointStates ?? {}).map(([j, st]) => `${j}=${st}`).join(' ')}
errors: ${(debugInfo.errors ?? []).join(', ') || '—'}
reps: valid=${debugInfo.valid} rejected=${debugInfo.rejected}  last=${debugInfo.lastRep ? `${debugInfo.lastRep.valid ? 'valid' : `REJECTED (${debugInfo.lastRep.rejected_reason})`} ${debugInfo.lastRep.accuracy_score}%` : '—'}
motion=${debugInfo.motion}  moverShare=${debugInfo.moverShare}  progressing=${debugInfo.progressing}  structural=${debugInfo.structural}
mismatch: active=${debugInfo.active} name=${debugInfo.name ?? '—'}  ${JSON.stringify(debugInfo.mismatch)}
classifier loaded=${debugInfo.classifierLoaded}
frame: real fps=${debugInfo.realFps ?? '—'} model=${['lite', 'full', 'heavy'][modelComplexity] ?? '—'}  processing p50/p95=${debugInfo.procP50 ?? '—'}/${debugInfo.procP95 ?? '—'} ms  tips render=${debugInfo.renderLag ?? '—'} ms
latency (last ${debugInfo.latency?.n ?? 0} errors, p50/p95 ms from crossing): joint ${(debugInfo.latency?.joint ?? []).join('/')}  shown ${(debugInfo.latency?.shown ?? []).join('/')}  cue ${(debugInfo.latency?.cue ?? []).join('/')}`}
            </div>
          )}

          {/* Live Feedback Panel */}
          <div className="flex-1 p-4 space-y-4">
            <h3 className="mf-display text-white text-3xl flex items-center gap-3">
              <span className="w-2 h-2 rounded-full bg-mf-lime text-mf-lime shrink-0 mf-live-dot" aria-hidden />
              Live Feedback
            </h3>

            {lowFps && (
              <p className={['text-xs rounded-xl px-3 py-2 border', veryLowFps ? 'bg-mf-danger/10 border-mf-danger/40 text-mf-danger' : 'bg-white/[0.05] border-white/15 text-white'].join(' ')}>
                Low frame rate ({fps} fps) — detection may lag behind your movement.
                {veryLowFps ? ' Thresholds widened to compensate.' : ''}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <StatBox label="Current Exercise" value={exerciseName} />
              <StatBox label="Form Accuracy">
                <div className="flex items-center gap-3">
                  <AccuracyRing value={currentAccuracy} />
                  {currentAccuracy == null ? (
                    <div>
                      <p className="mf-display text-3xl text-mf-muted leading-none">—</p>
                      <p className="text-xs text-mf-muted mt-1">No reps yet</p>
                    </div>
                  ) : (
                    <div>
                      <p className="mf-display text-3xl text-white leading-none">
                        {currentAccuracy}%
                      </p>
                      <p className={['text-xs mt-1', tone(scoreLabel.color)].join(' ')}>{scoreLabel.label}</p>
                    </div>
                  )}
                </div>
              </StatBox>

              <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-4">
                <p className="text-mf-muted text-[10px] font-semibold uppercase tracking-[0.16em] mb-2">Repetitions</p>
                <p key={repCount} className="mf-display text-6xl text-mf-lime leading-none mf-pop">{repCount}</p>
                <p className="text-xs text-mf-muted mt-1">
                  reps{rejectedCount > 0 ? ` · ${rejectedCount} not counted` : ''}
                </p>
              </div>

              {/* the tracker keeps running and saving (record.injury); only the indicator is flagged */}
              {isEnabled('injury') && <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-4">
                <p className="text-mf-muted text-[10px] font-semibold uppercase tracking-[0.16em] mb-2">Injury Risk</p>
                <div className={[
                  'inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium mt-1',
                  tone(riskLevel.bg), tone(riskLevel.color),
                ].join(' ')}>
                  <span className={['w-1.5 h-1.5 rounded-full', tone(riskLevel.dot)].join(' ')} />
                  {riskLevel.level}
                </div>
              </div>}
            </div>

            <LiveFlagBanner reps={sessionReps} exercise={exerciseType} onEndSet={handleEnd} />

            {isEnabled('injury') && injuryRisk > 60 && (
              <div className="bg-mf-danger/10 border border-mf-danger/40 rounded-2xl px-4 py-3 flex items-start gap-2 shrink-0">
                <AlertTriangle size={16} className="text-mf-danger shrink-0 mt-0.5" />
                <p className="text-white text-xs leading-relaxed">
                  High form risk: consider resting or reducing intensity.
                </p>
              </div>
            )}

            {liveStatus?.mismatch && (
              <div className="bg-mf-danger/10 border border-mf-danger/40 rounded-2xl px-4 py-3 flex items-start gap-2 shrink-0">
                <AlertTriangle size={16} className="text-mf-danger shrink-0 mt-0.5" />
                <p className="text-white text-xs leading-relaxed">{liveStatus.mismatch}</p>
              </div>
            )}

            {liveStatus?.banner && (
              <div className="bg-white/[0.05] border border-white/15 rounded-2xl px-4 py-2.5 flex items-start gap-2 shrink-0">
                <AlertTriangle size={14} className="text-white shrink-0 mt-0.5" />
                <p className="text-white text-xs leading-relaxed">{liveStatus.banner}</p>
              </div>
            )}

            {liveStatus?.message && (
              <div className="bg-white/[0.05] border border-white/15 rounded-2xl px-4 py-2.5 flex items-start gap-2 shrink-0">
                <Camera size={14} className="text-mf-lime shrink-0 mt-0.5" />
                <p className="text-white text-xs leading-relaxed">{liveStatus.message}</p>
              </div>
            )}

            {liveStatus?.viewNotes?.length > 0 && (
              <p className="text-xs text-white/70 shrink-0">
                {liveStatus.viewNotes.map((n) => (n.startsWith('Turn') ? n : `${n} isn’t checked from this angle`)).join(' · ')}
                {liveStatus.viewNotes.some((n) => !n.startsWith('Turn')) ? ' — turn 45° or face the camera for better tracking' : ''}
              </p>
            )}

            <div className="flex flex-col min-h-[280px] [contain:layout]">
              <p className="text-[11px] font-semibold text-mf-lime uppercase tracking-[0.18em] mb-2 shrink-0">
                AI Correction Tips
              </p>
              <div
                className={[
                  'flex-1 min-h-[240px] max-h-[360px] overflow-y-auto overscroll-y-contain',
                  'rounded-2xl border border-white/[0.08] bg-black/40 px-3 py-3 space-y-2',
                  '[scrollbar-gutter:stable]',
                ].join(' ')}
              >
                {isStarted && (isMovementExercise ? liveStatus?.stageHint : PHASE_HINTS[currentFsmState]) && (
                  <div className="flex items-center gap-1.5 text-xs text-mf-lime pb-2 mb-1 border-b border-white/[0.08]">
                    <span className="w-1.5 h-1.5 rounded-full bg-mf-lime shrink-0" />
                    {isMovementExercise ? liveStatus.stageHint : PHASE_HINTS[currentFsmState]}
                  </div>
                )}

                {tipsErrors.length === 0 ? (
                  <div className="flex items-center gap-2 text-mf-lime text-sm rounded-xl px-3 py-2 bg-mf-lime/[0.07] border border-mf-lime/20">
                    <CheckCircle size={15} className="shrink-0" />
                    <span>{repCount > 0 ? 'Great form! Keep it up!' : 'Ready — begin your set'}</span>
                  </div>
                ) : (
                  tipsErrors.map((err) => (
                    <div
                      key={err.key}
                      className={[
                        'flex items-start gap-2 text-sm rounded-xl px-3 py-2 border',
                        err.severity === 'high'
                          ? 'bg-mf-danger/10 border-mf-danger/35 text-white'
                          : 'bg-white/[0.05] border-white/15 text-white',
                      ].join(' ')}
                    >
                      <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                      <span className="leading-snug">{err.message}</span>
                    </div>
                  ))
                )}
                {/* ✓ only for checks the validator actually judged this frame and found ok */}
                {!liveStatus?.mismatch && tipsCorrectItems.map((item) => (
                  <div key={item} className="flex items-center gap-2 text-mf-lime text-sm px-3 py-1">
                    <CheckCircle size={13} className="shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            {sessionReps.length > 0 && (() => {
              const last = sessionReps[sessionReps.length - 1]
              // the speed cue: the last counted rep whose real time is known (a moment after the rep ends)
              const speed = liveSpeed(exerciseType, sessionReps)
              return (
                <div className="border-t border-white/[0.08] pt-3">
                  <p className="text-[11px] font-semibold text-mf-muted uppercase tracking-[0.16em] mb-2">Last Rep</p>
                  <div className="flex items-center gap-3 text-sm flex-wrap">
                    <span className="text-white font-medium">
                      {last.valid === false ? 'Not counted' : `#${last.rep_number}`}
                    </span>
                    <span className={tone(getScoreLabel(last.accuracy_score).color)}>
                      {last.accuracy_score}% accuracy
                    </span>
                    {last.depth_degrees != null && (
                      <span className="text-mf-muted">{Math.round(last.depth_degrees)}° range</span>
                    )}
                  </div>
                  {speed && (
                    <p className="text-sm mt-2 flex items-center gap-2 flex-wrap">
                      <span className={speed.label === 'fast' ? 'text-mf-danger' : speed.label === 'controlled' ? 'text-mf-lime' : 'text-white'}
                        data-testid="live-rep-speed">
                        {speed.cue}
                      </span>
                      <span className="text-mf-muted text-xs" data-testid="live-speed-target">{speed.target}</span>
                    </p>
                  )}
                  {speed?.warning && (
                    <p className="text-xs text-white mt-2 flex items-center gap-1.5" data-testid="live-speed-warning">
                      <AlertTriangle size={12} className="text-mf-danger shrink-0" /> {speed.warning}
                    </p>
                  )}
                </div>
              )
            })()}
          </div>
        </div>
      </div>
    </div>
  )
}

export default LiveWorkoutPage
