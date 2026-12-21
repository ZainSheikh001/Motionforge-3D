import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Dumbbell, Activity, SlidersHorizontal, Camera, Target, Check, Minus, Plus, CheckCircle2, AlertTriangle } from 'lucide-react'
import { SectionLabel, Modal } from '../../components/ui/Kit'
import StartCheckin from '../../components/injury/StartCheckin'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import WarmupCard from '../../components/workout/WarmupCard'
import useInjuryGate from '../../hooks/useInjuryGate'
import { MODES, MODE_LABELS } from '../../utils/constants'
import { getExercisesForMode } from '../../utils/exerciseCatalog'
import {
  getLocalWorkoutPrefs,
  getTodayScheduleFromLocalPlan,
  localDateStr,
} from '../../utils/workoutPlanGenerator'
import { loadChallengeBest, loadSetProgress } from '../../services/sessionService'
import { SET_TARGET, validateCustom, customTarget, writeSessionSpec, setupChoices } from '../../utils/setTracker'
import { newClientSessionId } from '../../utils/sessionRecord'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'
import { CLEARANCE_TEXT } from '../../components/nutrition/TargetsCard'
import { useFuelCheck } from '../../hooks/useFuelCheck'
import { FuelNote } from '../../components/nutrition/FuelCheck'
import { usePreferences } from '../../services/preferencesService'
import { setupRules, sessionOptions, FREE_WORKOUT_TEXT } from '../../utils/nutrition/usageMode'
import { showModeUi } from '../../utils/nutrition/onboardingFlow'
import { setCutReason } from '../../utils/injuryAlternatives'
import { plannedText } from '../../utils/plannedCalories'
import { isEnabled } from '../../utils/features'
import {
  todayLoad, customReason, lighterTarget, mediumTarget, readLoadNotes, writeLoadNotes, movedTo, withMoved,
  addLock, addSwap, lockFor, lockScores, planLevel,
} from '../../utils/injuryLoadRules'

/** How each mode trains (the exercises are shared and validated the same way). */
const MODE_STYLE = {
  [MODES.GYM]: 'Strength and control with dumbbells: controlled reps, more sets.',
  [MODES.ATHLETE]: 'Bodyweight performance and conditioning: more reps, short rest, endurance.',
}

const IconFor = ({ type, size, className }) =>
  type === 'activity' ? (
    <Activity size={size} className={className} />
  ) : (
    <Dumbbell size={size} className={className} />
  )

const Radio = ({ active }) => (
  <span className={['w-5 h-5 rounded-full border-2 shrink-0 flex items-center justify-center transition-colors',
    active ? 'border-mf-lime bg-mf-lime' : 'border-white/25'].join(' ')}>
    {active && <span className="w-2 h-2 rounded-full bg-black" />}
  </span>
)

const optionCls = (active) => ['w-full text-left rounded-2xl px-4 py-3.5 border transition-all duration-300',
  active ? 'border-mf-lime/60 bg-mf-lime/[0.07] shadow-[0_0_24px_-8px_rgba(200,255,26,0.45)]' : 'border-white/10 bg-white/[0.03] hover:border-white/25'].join(' ')

/** One selectable option (Today's plan / Max reps in 60 s). */
const ChoiceCard = ({ active, onSelect, title, detail, extra, testid }) => (
  <button type="button" onClick={onSelect} data-testid={testid} data-active={active} role="radio" aria-checked={active}
    className={[optionCls(active), 'mf-focus'].join(' ')}>
    <span className="flex items-center gap-3">
      <Radio active={active} />
      <span className="text-white text-sm font-semibold">{title}</span>
    </span>
    {detail && <span className="block text-mf-muted text-xs mt-1.5 ml-8">{detail}</span>}
    {extra && <span className="block text-xs mt-1.5 ml-8 text-mf-lime">{extra}</span>}
  </button>
)

/** −/+ stepper over the same custom value (typing still works). */
const Stepper = ({ label, value, range: [lo, hi], onChange }) => {
  const n = Number.isFinite(value) ? value : lo
  const btn = 'w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition-colors mf-focus disabled:opacity-30 disabled:cursor-not-allowed'
  return (
    <div className="flex-1 min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-mf-muted mb-1.5 truncate">{label}</p>
      <div className="flex items-center justify-between gap-1 rounded-full bg-black/40 border border-white/10 p-1">
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={n <= lo}
          onClick={() => onChange(Math.max(lo, n - 1))} className={[btn, 'bg-white/[0.06] text-white hover:bg-white/[0.12]'].join(' ')}>
          <Minus size={14} />
        </button>
        <input type="number" min={lo} max={hi} value={value} aria-label={label}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          className="w-full min-w-0 bg-transparent text-center mf-display text-2xl text-white focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={n >= hi}
          onClick={() => onChange(Math.min(hi, n + 1))} className={[btn, 'bg-mf-lime text-black hover:bg-mf-lime-hover'].join(' ')}>
          <Plus size={14} />
        </button>
      </div>
    </div>
  )
}

/** "Custom sets & reps": sets 1–5, reps 5–50; rest = the mode's default (not editable). */
const CustomCard = ({ active, onSelect, custom, setCustom, errors, rest, notInPlan, free }) => (
  <div data-testid="choice-custom" data-active={active} className={optionCls(active)}>
    <button type="button" onClick={onSelect} role="radio" aria-checked={active} className="w-full text-left flex items-center gap-3 mf-focus rounded-xl">
      <Radio active={active} />
      <span className="text-white text-sm font-semibold">Custom sets &amp; reps</span>
      {notInPlan && <span className="text-[10px] text-mf-muted">(not in today's plan)</span>}
    </button>
    {free && <p className="text-[11px] text-mf-muted mt-1.5 ml-8" data-testid="free-workout-label">{FREE_WORKOUT_TEXT}</p>}
    {active && (
      <div className="mt-3 sm:ml-8 space-y-2">
        {/* side by side, except in the narrow lg column where they stack */}
        <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-2">
          {[['sets', 'Sets', SET_TARGET.SETS], ['reps', 'Reps per set', SET_TARGET.REPS]].map(([k, label, range]) => (
            <Stepper key={k} label={label} value={custom[k]} range={range} onChange={(v) => setCustom((c) => ({ ...c, [k]: v }))} />
          ))}
        </div>
        <p className="text-[11px] text-mf-muted">Rest {rest} s between sets</p>
        {errors.length > 0 && <p className="text-xs text-mf-danger">{errors.join(' · ')}</p>}
      </div>
    )}
  </div>
)

const WorkoutSetupPage = () => {
  const navigate       = useNavigate()
  const [searchParams] = useSearchParams()
  const profileStore   = useProfileStore()
  const profile        = profileStore.profile
  const { clearanceAdvised } = useNutritionPrefs()   // health check: advice only, nothing is blocked
  const fuelCheck = useFuelCheck(profile?.preferred_mode)   // nutrition layer: a gentle note before Start, never a block
  const { nutrition_enabled: nutritionOn } = usePreferences()   // Workout + Nutrition: the plan is the Coach's

  const preferredMode = profile?.preferred_mode ?? MODES.GYM
  const exercisesForMode = useMemo(
    () => getExercisesForMode(preferredMode),
    [preferredMode]
  )

  const [selected, setSelected] = useState(() => exercisesForMode[0]?.key ?? 'squat')
  const [notes, setNotes] = useState('')
  const isAthlete = preferredMode === MODES.ATHLETE
  // personal best for the selected exercise — computed by the server from saved sessions
  const [best, setBest] = useState({ key: null, value: null, loading: false, error: false })
  useEffect(() => {
    if (!isAthlete || !selected) return undefined
    let alive = true
    loadChallengeBest(selected)
      .then((value) => { if (alive) setBest({ key: selected, value, loading: false, error: false }) })
      .catch(() => { if (alive) setBest({ key: selected, value: null, loading: false, error: true }) })
    return () => { alive = false }
  }, [isAthlete, selected])

  useEffect(() => {
    const load = async () => {
      try { await profileStore.fetchProfile() } catch { /* ignore */ }
    }
    if (!profileStore.profile) load()
  }, [])

  // Auto-select exercise when navigated from plan (e.g. ?exercise=squat)
  useEffect(() => {
    if (exercisesForMode.length === 0) return
    const param = searchParams.get('exercise')
    if (param && exercisesForMode.some((e) => e.key === param)) {
      setSelected(param)
    } else {
      setSelected((prev) =>
        exercisesForMode.some((e) => e.key === prev) ? prev : exercisesForMode[0].key
      )
    }
  }, [exercisesForMode, searchParams])

  const selectedMeta = exercisesForMode.find((e) => e.key === selected)
  const canStartExercise =
    exercisesForMode.length > 0 &&
    selectedMeta?.implemented === true

  // ── what to run: ONE set of today's plan / a custom target, or (Athlete) Max reps in 60 s ──
  // One set = one session; the next unfinished set comes from today's saved sessions (backend)
  const prefs = getLocalWorkoutPrefs()
  // injury load rules B2 (2026-12-05): today-only notes on this device (lock, moved to tomorrow, safer version)
  const today = localDateStr()
  const authUser = useAuthStore((st) => st.user)
  const [loadNotes, setLoadNotes] = useState(() => readLoadNotes())
  const saveLoadNotes = (n) => { setLoadNotes(n); writeLoadNotes(n, today) }
  const names = Object.fromEntries(exercisesForMode.map((e) => [e.key, e.name]))
  // an exercise skipped yesterday for pain is in today's plan ("Moved from yesterday")
  const todayPl = prefs ? withMoved(getTodayScheduleFromLocalPlan(preferredMode, prefs), movedTo(loadNotes, today), names) : null
  // "Track it as <exercise>": a safer version of a paused planned exercise, with that exercise's lighter numbers
  const [swap, setSwap] = useState(null)                       // { from, to } | null
  const activeSwap = swap && swap.to === selected && todayPl && !todayPl.isRest && todayPl.exercises.some((e) => e.key === swap.from) ? swap : null
  const pick = (e, o) => { setSelected(e); setSwap(o?.from && o.from !== e ? { from: o.from, to: e } : null) }
  const planKey = activeSwap ? activeSwap.from : selected
  const inPlanToday = !!todayPl && !todayPl.isRest && todayPl.exercises.some((e) => e.key === planKey)
  // the exercise's own volume: the plan's, plus Coach changes the user approved (if any)
  const exVol = inPlanToday ? (todayPl.exercises.find((e) => e.key === planKey)?.volume ?? todayPl.volume) : null
  const baseTarget = inPlanToday ? { sets: exVol.sets, reps: exVol.reps, rest_s: exVol.rest_s } : null
  const rules = setupRules({ nutritionOn, inTodaysPlan: inPlanToday })
  // the warm-up (team decision 2026-12-08): the chosen exercise's own GIF moves
  const warmupExercises = [selected]
  const todaysKeys = new Set(todayPl && !todayPl.isRest ? todayPl.exercises.map((e) => e.key) : [])
  // simple Joint Health (2026-12-09): the Start check-in's answers for THIS exercise today, per joint
  // (`${date}|${exercise}|${joint}` → 'Low' | 'Medium' | 'High' | 'skipped'); asked once, at the exercise's first set
  const [answers, setAnswers] = useState({})
  const ansPrefix = `${today}|${selected}|`
  const todaysAnswers = Object.fromEntries(Object.entries(answers).filter(([k]) => k.startsWith(ansPrefix)).map(([k, v]) => [k.slice(ansPrefix.length), v]))
  const [startAsk, setStartAsk] = useState(null)               // { joints, then: 'start' | 'warmup' | 'change' } | null
  const warmupOpen = useRef(null)
  const pendingStart = useRef(false)
  const approvedSetCut = exVol?.adjusted?.sets ?? 0
  const lock = lockFor(loadNotes, today, selected)
  // injury module (flag `injury`): pause (score High, or answered High), all-paused rest day, the Start check-in
  const injuryGate = useInjuryGate(selected, profile, todayPl && !todayPl.isRest ? todayPl.exercises.map((e) => e.key) : exercisesForMode.map((e) => e.key), pick,
    { answers: todaysAnswers, lock: activeSwap ? null : lock })
  // today's load by the worst joint the exercise loads: Medium rule −2 reps · High paused (the answers can change it)
  const load = !isEnabled('injury') ? { action: 'normal', target: baseTarget, reason: null }
    : activeSwap ? { action: 'swap', target: baseTarget ? lighterTarget(baseTarget, approvedSetCut) : null, level: null, region: null,
      reason: `Safer version of ${names[activeSwap.from] ?? activeSwap.from}${baseTarget ? `: ${lighterTarget(baseTarget, approvedSetCut).sets} × ${lighterTarget(baseTarget, approvedSetCut).reps} today instead of ${baseTarget.sets} × ${baseTarget.reps}` : ''}` }
      : todayLoad({ exercise: selected, target: baseTarget, regions: injuryGate.regions, answers: todaysAnswers, lock })
  const askNow = isEnabled('injury') && load.action !== 'locked' && load.action !== 'swap' ? load.ask ?? [] : []
  // paused by the score but not asked yet: the set it would start is the Medium rule's (score High + Low / Medium)
  const pausedFinal = load.action === 'paused' && !askNow.length
  const planTarget = !inPlanToday ? null : load.action === 'paused' ? (askNow.length && baseTarget ? mediumTarget(baseTarget) : baseTarget) : (load.target ?? baseTarget)
  // SRS FE-3: an approved set cut shows its reason on Today's plan ("−1 set: knee risk High") — unless a load rule says more
  const cutReason = load.reason ? null : setCutReason({ exercise: selected, regions: injuryGate.regions, setsDelta: exVol?.adjusted?.sets })
  // SRS E: a preview of the planned sets × reps (the Summary shows the actual estimate afterwards); never changes the plan
  const planKcal = plannedText(planTarget, selected, profile?.weight_kg ?? null)
  // 'plan' | 'custom' | 'challenge' — remembered per exercise (a new exercise starts from its default)
  const [choiceFor, setChoiceFor] = useState({ exercise: null, value: null })
  const choice = choiceFor.exercise === selected ? choiceFor.value : null
  const setChoice = (value) => setChoiceFor({ exercise: selected, value })
  // Workout + Nutrition: Today's plan + Custom only (no 60 s); Workout only: setupChoices unchanged
  const { options: choices, active: activeChoice } = sessionOptions({ nutritionOn, hasPlan: !!planTarget,
    ...setupChoices({ mode: preferredMode, hasPlan: !!planTarget, choice }) })
  const [custom, setCustom] = useState({ sets: 3, reps: 10 })
  const customErrors = validateCustom(custom)
  const target = activeChoice === 'plan' ? planTarget : activeChoice === 'custom' && !customErrors.length ? customTarget(preferredMode, custom.sets, custom.reps) : null
  const targetKey = target ? `${selected}|${activeChoice}|${target.sets}x${target.reps}` : null
  const [progress, setProgress] = useState({ key: null, value: null })
  useEffect(() => {
    if (!targetKey || preferredMode === MODES.POSTURE) return undefined
    let alive = true
    loadSetProgress({ exercise: selected, source: activeChoice, target })
      .then((value) => { if (alive) setProgress({ key: targetKey, value }) })
      .catch(() => { if (alive) setProgress({ key: targetKey, value: null }) })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey])
  const prog = progress.key === targetKey ? progress.value : null
  const progressLoading = !!targetKey && progress.key !== targetKey

  const canStart = canStartExercise && (preferredMode === MODES.POSTURE || activeChoice === 'challenge' || (!!target && !!prog && !prog.done))
  const handleStart = () => {
    if (!canStart) return
    localStorage.setItem('mf_exercise', selected)
    // the session's mode = the user's selected mode, never derived from the exercise
    localStorage.setItem('mf_session_mode', preferredMode)
    localStorage.removeItem('mf_challenge')               // (old flag — the spec decides now)
    if (isAthlete && activeChoice === 'challenge') {
      writeSessionSpec(localStorage, { source: 'challenge' })
    } else {
      if (!target || !prog || prog.done) return
      const groupId = prog.group_id ?? newClientSessionId()
      if (activeChoice === 'plan' && isEnabled('injury')) {
        // B2: today's target is locked once the exercise's first set starts; a safer version counts for the exercise it replaces
        let n = addLock(loadNotes, today, selected, { target, level: load.level ?? null, region: load.region ?? null, action: load.action,
          reason: load.reason ?? null, scoreLevel: load.scoreLevel ?? null, scores: lockScores(selected, injuryGate.regions, todaysAnswers), answers: todaysAnswers })
        if (activeSwap) n = addSwap(n, groupId, { from: activeSwap.from, to: activeSwap.to, date: today })
        saveLoadNotes(n)
      }
      writeSessionSpec(localStorage, { source: activeChoice, target, set_number: prog.next_set, group_id: groupId })
    }
    navigate('/workout/live')
  }

  // the reason line (plan choice: today's target; custom / 60 s: not adjusted, still explained)
  const loadLine = !isEnabled('injury') || preferredMode === MODES.POSTURE ? null
    : load.action === 'paused' ? null
    : activeChoice === 'plan' || load.action === 'swap' ? (load.reason ? { warn: load.scoreLevel === 'High', text: load.reason } : null)
    : (customReason(load) ? { warn: false, text: customReason(load) } : null)
  // Start (and Start warm-up) first asks "Your <joint> risk is <level>. How does it feel today?" for the joints the
  // exercise loads at Medium / High (once, at the exercise's first set today); the answers set this session's load.
  const startable = canStart && !pausedFinal
  // paused only because the pop-up was skipped (score High + Skip): Start opens the pop-up again — never a dead end.
  // An answered High (or a pause with nothing to ask) keeps Start disabled.
  const skippedOnly = pausedFinal && Object.values(todaysAnswers).includes('skipped')
    && !Object.entries(todaysAnswers).some(([r, v]) => v !== 'skipped' && planLevel(injuryGate.regions?.[r]?.level ?? null, v) === 'High')
  const reAsk = skippedOnly ? Object.keys(todaysAnswers) : []
  // answered High → paused: "Change my answer" opens the pop-up again the same day (the new answer replaces the old one
  // and resets the score from the sessions again); Start stays disabled until then
  const answeredHigh = pausedFinal && !skippedOnly && Object.values(todaysAnswers).includes('High')
  const changeAnswer = () => setStartAsk({ joints: Object.keys(todaysAnswers), then: 'change' })
  const askFirst = (then) => {
    if (!askNow.length) return false
    setStartAsk({ joints: askNow, then })
    return true
  }
  const onStartClick = () => {
    if (reAsk.length) { setStartAsk({ joints: reAsk, then: 'start' }); return }
    if (askFirst('start')) return
    if (startable) injuryGate.gate(handleStart)
  }
  const beforeWarmup = (open) => {
    warmupOpen.current = open
    if (!askFirst('warmup')) open()
  }
  const onCheckinDone = (got) => {
    const then = startAsk?.then
    setStartAsk(null)
    // changing an answer: a joint left unanswered (closed / Skip) keeps its earlier answer
    const kept = then === 'change' ? Object.entries(got).filter(([, v]) => v !== 'skipped') : Object.entries(got)
    setAnswers((a) => ({ ...a, ...Object.fromEntries(kept.map(([r, v]) => [`${ansPrefix}${r}`, v])) }))
    // answered High (or skipped at a High score) → paused: no warm-up for it, the alternatives show instead
    const pausedNow = Object.entries(got).some(([r, v]) => planLevel(injuryGate.regions?.[r]?.level ?? null, v) === 'High')
    if (then === 'warmup') { if (!pausedNow) warmupOpen.current?.() }
    else if (then !== 'change') pendingStart.current = true          // a changed answer never starts the camera by itself
  }
  useEffect(() => {
    if (!pendingStart.current || progressLoading) return
    pendingStart.current = false
    if (canStart && load.action !== 'paused') injuryGate.gate(handleStart)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, progressLoading, targetKey])

  return (
    <div>

      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-16">
        {clearanceAdvised && (
          <div className="mt-6 glass rounded-3xl px-5 py-4 text-sm text-white" data-testid="clearance-advice">{CLEARANCE_TEXT}</div>
        )}
        <div className="pt-8 pb-8 md:pt-10">
          <SectionLabel>Workout</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Setup Your Workout</h1>
          {showModeUi(nutritionOn) && (
            <p className="text-mf-muted mt-3" data-testid="mode-line">
              {MODE_LABELS[preferredMode] || preferredMode}: {MODE_STYLE[preferredMode] ?? 'exercises for your training mode'}
            </p>
          )}
          {nutritionOn && preferredMode !== MODES.POSTURE && (
            <p className="text-sm text-white/80 mt-2" data-testid="coach-plan-rule">
              Workout + Nutrition: today's plan follows your Coach's exercises, sets and reps. Anything else is a free workout: it earns XP but doesn't count toward your plan.
            </p>
          )}
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <h2 className="mf-display text-white text-3xl">Select Exercise</h2>

            {exercisesForMode.length === 0 ? (
              <Card className="p-8 text-center">
                <p className="mf-display text-white text-3xl mb-2">No exercises in Posture mode yet</p>
                <p className="text-mf-muted text-sm mb-5">
                  Switch training mode in settings or onboarding to access Gym or Athlete workouts.
                </p>
                <Link to="/settings">
                  <Button variant="secondary">Open Settings</Button>
                </Link>
              </Card>
            ) : (
              <div className="mf-stagger grid sm:grid-cols-2 gap-4" role="radiogroup" aria-label="Exercise">
                {exercisesForMode.map(
                  ({ key, name, icon, threshold, focus, implemented }) => {
                    const isSelected = selected === key
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setSelected(key)}
                        className={[
                          'relative text-left rounded-3xl p-6 border transition-all duration-300 mf-focus',
                          isSelected
                            ? 'glass-lime border-mf-lime/70 shadow-[0_0_36px_-10px_rgba(200,255,26,0.55)]'
                            : 'glass hover:border-mf-lime/40 hover:-translate-y-0.5',
                          !implemented ? 'opacity-95' : '',
                        ].join(' ')}
                      >
                        {isSelected && (
                          <span className="absolute top-5 right-5 w-7 h-7 rounded-full bg-mf-lime text-black flex items-center justify-center">
                            <Check size={15} strokeWidth={3} />
                          </span>
                        )}
                        <div
                          className={[
                            'w-12 h-12 rounded-full flex items-center justify-center mb-5 transition-colors',
                            isSelected ? 'bg-mf-lime text-black' : 'bg-mf-lime/10 border border-mf-lime/25 text-mf-lime',
                          ].join(' ')}
                        >
                          <IconFor type={icon} size={20} />
                        </div>
                        <div className="flex items-start justify-between gap-2 mb-2 pr-8">
                          <h3 className="mf-display text-white text-3xl">{name}</h3>
                          {!implemented && (
                            <Badge variant="warning" className="shrink-0 text-[10px]">
                              Soon
                            </Badge>
                          )}
                        </div>
                        <div className="space-y-1">
                          <p className="text-xs text-white/70">{threshold}</p>
                          <p className="text-xs text-mf-muted">Focus: {focus}</p>
                          {nutritionOn && preferredMode !== MODES.POSTURE && (
                            <p className={['text-[11px] font-semibold mt-2', todaysKeys.has(key) ? 'text-mf-lime' : 'text-mf-muted'].join(' ')} data-testid={`plan-tag-${key}`}>
                              {todaysKeys.has(key) ? "In today's plan" : 'Free workout only'}
                            </p>
                          )}
                        </div>
                      </button>
                    )
                  }
                )}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <h2 className="mf-display text-white text-3xl">Session Config</h2>
            <Card className="space-y-5">

              {/* Selected Exercise + what to run (one choice active at a time) */}
              <div>
                <p className="text-[11px] font-semibold text-mf-muted uppercase tracking-[0.16em] mb-2">Selected Exercise</p>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="mf-display text-mf-lime text-3xl leading-none">{selectedMeta?.name ?? selected}</span>
                  {selectedMeta && !selectedMeta.implemented && (
                    <span className="text-xs text-white/70">Tracking not available yet</span>
                  )}
                </div>
                {preferredMode !== MODES.POSTURE && (
                  <div className="mt-4 space-y-2" role="radiogroup" aria-label="What to run">
                    {choices.includes('plan') && (
                      <ChoiceCard active={activeChoice === 'plan'} onSelect={() => setChoice('plan')} testid="choice-plan"
                        title={activeSwap ? 'Safer version' : "Today's plan"} detail={`${todayPl.dayName}: ${planTarget.sets} × ${planTarget.reps} · rest ${planTarget.rest_s} s${cutReason ? ` · ${cutReason}` : ''}${planKcal ? ` · ${planKcal}` : ''}`}
                        extra={rules.planLocked ? 'Set by your Coach: sets and reps are fixed. Counts toward your plan.' : undefined} />
                    )}
                    {/* Gym (and every Workout + Nutrition user): custom sets & reps here, inside Selected Exercise
                        (Workout-only Athlete: under the 60-s card) */}
                    {!choices.includes('challenge') && (
                      <CustomCard active={activeChoice === 'custom'} onSelect={() => setChoice('custom')} custom={custom} setCustom={setCustom}
                        errors={customErrors} rest={SET_TARGET.REST_S[isAthlete ? 'athlete' : 'gym']} notInPlan={!planTarget} free={rules.free} />
                    )}
                  </div>
                )}
              </div>

              {choices.includes('challenge') && (
                <div className="space-y-2 -mt-3" role="radiogroup" aria-label="What to run">
                  <ChoiceCard active={activeChoice === 'challenge'} onSelect={() => setChoice('challenge')} testid="choice-challenge"
                    title="Max reps in 60 s"
                    detail={`A countdown runs once tracking starts; the session ends at 60 s and your valid reps are the score.${rules.free ? ` ${FREE_WORKOUT_TEXT}` : ''}`}
                    extra={best.key !== selected ? 'Loading your best…'
                      : best.error ? 'Your best: unavailable offline'
                      : best.value == null ? 'No best yet for this exercise'
                      : `Your best: ${best.value} reps`} />
                  <CustomCard active={activeChoice === 'custom'} onSelect={() => setChoice('custom')} custom={custom} setCustom={setCustom}
                    errors={customErrors} rest={SET_TARGET.REST_S.athlete} notInPlan={!planTarget} free={rules.free} />
                </div>
              )}

              {/* which set runs next (one set = one session) */}
              {target && (activeChoice === 'plan' || activeChoice === 'custom') && (
                <div className={['rounded-2xl px-4 py-3.5 flex items-start gap-3 border',
                  prog?.done ? 'bg-mf-lime text-black border-mf-lime' : 'bg-white/[0.04] border-white/10'].join(' ')} data-testid="set-progress">
                  {prog?.done ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" /> : <Target size={16} className="text-mf-lime mt-0.5 shrink-0" />}
                  <div className="flex-1">
                    {progressLoading ? (
                      <p className="text-mf-muted text-sm">Checking today's sets…</p>
                    ) : !prog ? (
                      <p className="text-mf-muted text-sm">Couldn't load today's sets — try again</p>
                    ) : prog.done ? (
                      <>
                        <p className="mf-display text-2xl leading-none pt-[2px]">Today's sets are done</p>
                        <p className="text-black/70 text-xs mt-1">All {target.sets} sets of this target are saved for today.</p>
                        {activeChoice === 'plan' && (
                          <button type="button" onClick={() => setChoice('custom')} className="text-xs font-semibold underline underline-offset-2 mt-2 mf-focus rounded">
                            Do a custom set instead
                          </button>
                        )}
                      </>
                    ) : pausedFinal ? (
                      // a paused exercise has no set to start today (Start is disabled; the reason is below)
                      <p className="text-white text-sm font-semibold" data-testid="setup-next-paused">{reAsk.length
                        ? 'Paused: you skipped the check-in. Tap Start Session to answer it.'
                        : `Paused today: no set to start. Set ${prog.next_set} of ${target.sets} waits until the pause ends.`}</p>
                    ) : (
                      <>
                        <p className="text-white text-sm font-semibold">Next: <span className="mf-display text-mf-lime text-xl">Set {prog.next_set} of {target.sets}</span> · {target.reps} reps</p>
                        <p className="text-mf-muted text-xs mt-0.5">
                          The session ends by itself when the set is done{prog.offline ? ' · offline: from this device only' : ''}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Session Notes */}
              <div>
                <p className="text-[11px] font-semibold text-mf-muted uppercase tracking-[0.16em] mb-2">
                  Session Notes <span className="normal-case tracking-normal font-normal">(optional)</span>
                </p>
                <textarea
                  aria-label="Session notes (optional)"
                  rows={2}
                  placeholder="Any notes for this session..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-white/[0.04] border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-mf-muted/80 focus:outline-none focus:border-mf-lime focus:ring-4 focus:ring-mf-lime/20 resize-none transition-all"
                />
              </div>

              {/* Warm-up (utils/warmup.js): the chosen exercise's GIF moves; full-screen player with a timer; skippable */}
              <WarmupCard exercises={warmupExercises} jointLevels={isEnabled('injury') ? injuryGate.regions ?? {} : {}}
                userId={authUser?.id} date={today}
                onBeforeStart={beforeWarmup} onStartSet={onStartClick} canStartSet={startable} />

              {/* Start button */}
              {fuelCheck.active && <FuelNote fuel={fuelCheck.fuel} />}
              {loadLine && (
                <div className="glass rounded-3xl px-4 py-3 text-sm text-white flex gap-2" data-testid="setup-load-reason">
                  <AlertTriangle size={18} className={['shrink-0', loadLine.warn ? 'text-mf-danger' : 'text-white/70'].join(' ')} />
                  <span>{loadLine.text}</span>
                </div>
              )}
              {injuryGate.element}
              {answeredHigh && (
                <button type="button" onClick={changeAnswer} className="-mt-1 mb-1 text-sm text-mf-lime underline underline-offset-2 mf-focus rounded" data-testid="change-answer">
                  Change my answer
                </button>
              )}
              <Modal open={!!startAsk} onClose={() => onCheckinDone(Object.fromEntries((startAsk?.joints ?? []).map((r) => [r, 'skipped'])))} title="How does it feel today?">
                {startAsk && <StartCheckin regions={startAsk.joints} levels={Object.fromEntries(startAsk.joints.map((r) => [r, injuryGate.regions?.[r]?.level]))} onDone={onCheckinDone} />}
              </Modal>
              <Button fullWidth size="lg" arrow disabled={!canStart || (pausedFinal && !reAsk.length)} onClick={onStartClick} className={startable ? 'mf-glow-pulse' : ''}>
                {!selectedMeta?.implemented && exercisesForMode.length > 0
                  ? 'Select a tracked exercise'
                  : 'Start Session'}
              </Button>

              <div className="flex items-center gap-2 text-center justify-center">
                <Camera size={12} className="text-mf-muted" />
                <p className="text-xs text-mf-muted">Your camera will activate on the next screen</p>
              </div>
            </Card>

            {/* Camera notes */}
            <div className="glass rounded-2xl px-4 py-3 flex items-start gap-2.5">
              <SlidersHorizontal size={14} className="text-mf-lime mt-0.5 shrink-0" />
              <p className="text-xs text-mf-muted leading-relaxed">
                Position yourself 1.5–2.5 metres from the camera for best tracking accuracy.
              </p>
            </div>

            {selectedMeta?.cameraHint && (
              <div className="glass rounded-2xl px-4 py-3 flex items-start gap-2.5">
                <Camera size={14} className="text-mf-lime mt-0.5 shrink-0" />
                <p className="text-xs text-mf-muted leading-relaxed">
                  <span className="text-white font-medium">Camera tip: </span>
                  {selectedMeta.cameraHint}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

export default WorkoutSetupPage
