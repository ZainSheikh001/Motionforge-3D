import PausedChip, { LighterChip } from '../../components/injury/PausedChip'
import useBodyCheck from '../../hooks/useBodyCheck'
import { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, Play, Coffee, ChevronRight, CheckCircle, AlertTriangle, Lock, Star, TrendingUp, Check, Dumbbell, Zap, Trophy } from 'lucide-react'
import { SectionLabel, Tabs } from '../../components/ui/Kit'
import Card from '../../components/ui/Card'
import Button from '../../components/ui/Button'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { updateOnboardingStep } from '../../services/api'
import { ONBOARDING_STEPS } from '../../utils/constants'
import { usePlanCompletion } from '../../hooks/usePlanCompletion'
import { movedTo, readLoadNotes, todayRow, withMoved } from '../../utils/injuryLoadRules'
import ErrorBoundary from '../../components/ui/ErrorBoundary'
import { WeeklyReportCard } from '../../components/coach/WeeklyReport'
import useWeeklyReport from '../../hooks/useWeeklyReport'
import { loadCoachState } from '../../services/journeyService'
import { usePreferences } from '../../services/preferencesService'
import { isEnabled } from '../../utils/features'
import { readPlanDeltas } from '../../utils/coach/planOverlay'
import { dayPlannedKcal } from '../../utils/plannedCalories'
import {
  getDayStatus,
  getDateForWeekdayIdx,
  getSimulatedDay,
  planDays,
  planVolume,
  volumeText,
  dayVolumeText,
  todayVolumeText,
  planExerciseName,
  getPlanWeek,
  consumeWeekAdvancedFlag,
  countFullCompletedDays,
  TOTAL_PLAN_WEEKS,
  prefsFromProfile,
  getLocalWorkoutPrefs,
  exerciseVolume,
  trainingDaysOf,
  rotationIndex,
  trainingDaysText,
} from '../../utils/workoutPlanGenerator'

// ── Constants ──────────────────────────────────────────────────────────────────

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAYS_FULL  = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// Workout days = the days the user picked (workoutPlanGenerator.trainingDaysOf); the others are rest days

// Days and volumes come from utils/workoutPlanGenerator (planDays / planVolume) — the same
// source Today's Workout and plan adherence use. Gym = strength split (fewer reps, more sets,
// longer rest); Athlete = conditioning days (more reps, short rest).

const MONTH_THEMES = [
  { label: 'Week 1', theme: 'Foundation', desc: 'Build baseline movement patterns and form' },
  { label: 'Week 2', theme: 'Build',      desc: 'Increase rep count and session consistency' },
  { label: 'Week 3', theme: 'Intensity',  desc: 'Push past comfort zone, reduce rest time' },
  { label: 'Week 4', theme: 'Peak',       desc: 'Maximum effort — measure your progress' },
]

const GOAL_LABELS = {
  strength: 'Build Strength',
  muscle:   'Build Muscle',
  weight:   'Lose Weight',
  active:   'Stay Active',
  stamina:  'Improve Stamina',
  calories: 'Burn Calories',
  agility:  'Improve Agility',
}

const TABS = ['Day', 'Week', 'Month']

// ── Plan generator ─────────────────────────────────────────────────────────────

function generateWeeklySchedule(mode, goal, fitnessLevel, trainingDays, weekNumber = 1) {
  const days       = planDays(mode, goal)
  const vol        = planVolume(mode, fitnessLevel, weekNumber)
  const week = DAYS_SHORT.map((day, idx) => {
    if (!trainingDays.includes(idx)) {
      return { day, fullDay: DAYS_FULL[idx], isRest: true, exercises: [], volume: vol }
    }
    const planDay = days[rotationIndex(trainingDays, idx) % days.length]
    const exercises = planDay.exercises.map((k) => ({ key: k, name: planExerciseName(k) }))
    return { day, fullDay: DAYS_FULL[idx], isRest: false, dayName: planDay.name, exercises, volume: vol }
  })

  return { week, vol }
}

// ── Component ──────────────────────────────────────────────────────────────────

const WorkoutPlanPage = () => {
  const navigate      = useNavigate()
  const bodyCheck     = useBodyCheck()          // injury module (flag `injury`): paused chips (R7) + level holds (R1)
  const profileStore  = useProfileStore()
  const authStore     = useAuthStore()
  const [activeTab, setActiveTab]       = useState('Week')
  const [weekNumber, setWeekNumber]     = useState(() => getPlanWeek())
  const [celebration, setCelebration]   = useState(null) // { from, to }

  // Mark onboarding complete so the user can access all app pages freely
  useEffect(() => {
    const markDone = async () => {
      try {
        await updateOnboardingStep(ONBOARDING_STEPS.PLAN_DONE)
      } catch { /* non-fatal */ }
      authStore.updateOnboardingStep(ONBOARDING_STEPS.PLAN_DONE)
    }
    markDone()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // the saved profile is the source of truth for the plan (fresh from the server on open);
  // the cached copy only when offline (QA defect D-9: a second browser showed the default plan)
  useEffect(() => { profileStore.fetchProfile() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const mode  = profileStore.profile?.preferred_mode || 'gym'
  const serverPrefs = prefsFromProfile(profileStore.profile)
  const serverDays = serverPrefs?.training_days?.join() ?? ''
  const prefs = useMemo(() => serverPrefs || getLocalWorkoutPrefs() || { fitness_level: 'intermediate', workout_goal: 'strength', days_per_week: 4 },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverPrefs?.fitness_level, serverPrefs?.workout_goal, serverPrefs?.days_per_week, serverDays])

  // completedDays maps "YYYY-MM-DD" → { exerciseKey: { status, ... } } — built ONLY from real
  // saved sessions (hooks/usePlanCompletion); days can't be marked done by hand any more
  const { map: completedDays } = usePlanCompletion(mode, prefs)

  const fitnessLevel = prefs.fitness_level || 'intermediate'
  const workoutGoal  = prefs.workout_goal  || 'strength'
  const trainingDays = trainingDaysOf(prefs)
  const daysKey      = trainingDays.join()
  const daysPerWeek  = trainingDays.length

  // Check unlock on every page load
  useEffect(() => {
    // (the week unlocks in usePlanCompletion, from real sessions)
    const flag     = consumeWeekAdvancedFlag()
    if (flag) {
      const newWeek = getPlanWeek()
      setWeekNumber(newWeek)
      setCelebration(flag || { from: weekNumber, to: newWeek })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { week, vol } = useMemo(
    () => generateWeeklySchedule(mode, workoutGoal, fitnessLevel, trainingDays, weekNumber),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, workoutGoal, fitnessLevel, daysKey, weekNumber],
  )

  // Adaptive Coach (flag `journey`): approved changes to one exercise's sets / reps (bounded)
  const [planDeltas, setPlanDeltas] = useState(() => readPlanDeltas())
  usePreferences()                                     // Checkpoint 6b: keeps the weekly level (layer ON + Guided) cached for the plan volumes
  const exVol = (key, wk = weekNumber) => exerciseVolume(mode, fitnessLevel, key, wk, planDeltas)

  const todayIdx      = getSimulatedDay()
  // a safer version ("Track it as") is noted; an exercise moved by an older app version still shows as moved
  const loadNotes = useMemo(() => readLoadNotes(), [])
  const todayStr = getDateForWeekdayIdx(todayIdx)
  const movedToday = movedTo(loadNotes, todayStr)
  const todaySchedule = withMoved(week[todayIdx], movedToday, Object.fromEntries(movedToday.map((k) => [k, planExerciseName(k)])))
  // round 2 #3 (2026-12-08): today's lowered target / pause — the SAME rule and numbers as Dashboard and Setup (todayRow)
  const injuryOn = isEnabled('injury') && mode !== 'posture'
  const todayLoadOf = (key) => (injuryOn && bodyCheck.data ? todayRow({ exercise: key, volume: exVol(key), regions: bodyCheck.data.regions ?? {},
    paused: bodyCheck.data.paused ?? {}, today: todayStr, notes: loadNotes }) : null)
  const loadNote = (key, moved) => {
    const swap = Object.values(loadNotes.swaps ?? {}).find((w) => w.date === todayStr && w.from === key)
    return swap ? `Safer version: ${planExerciseName(swap.to)}` : moved ? 'Moved from yesterday' : null
  }
  // SRS E: today's planned total (preview from the planned sets × reps; the Summary shows each session's actual estimate)
  const todayKcal = todaySchedule && !todaySchedule.isRest
    ? dayPlannedKcal(todaySchedule.exercises.map((e) => ({ key: e.key, volume: exVol(e.key) })), profileStore.profile?.weight_kg ?? null) : null

  const handleStart = (exerciseKey) => {
    if (exerciseKey) navigate(`/workout/setup?exercise=${exerciseKey}`)
  }

  const getDayEntry   = (dayIdx) => completedDays[getDateForWeekdayIdx(dayIdx)] ?? {}
  const getDayStatusLocal = (dayIdx) => {
    const exKeys = week[dayIdx]?.exercises?.map((e) => e.key) ?? []
    return getDayStatus(getDateForWeekdayIdx(dayIdx), exKeys, completedDays)
  }
  const isDayComplete = (dayIdx) => !!getDayStatusLocal(dayIdx)

  const workoutDays = week.filter(d => !d.isRest)

  return (
    <div>
      <main className="pt-6 px-4 sm:px-6 lg:px-8 max-w-6xl mx-auto pb-16">

        {/* ── Week Unlock Celebration Banner ── */}
        {celebration && (
          <div className="mb-6 glass-lime rounded-3xl px-6 py-4 flex items-center gap-4">
            <div className="w-12 h-12 bg-mf-lime text-black rounded-full flex items-center justify-center shrink-0">
              <Star size={22} />
            </div>
            <div className="flex-1">
              <p className="mf-display text-white text-2xl">Week {celebration.from} Complete! 🎉</p>
              <p className="text-white/80 text-sm">You fully completed all {daysPerWeek} days. Week {celebration.to} is now unlocked with increased volume!</p>
            </div>
            <button onClick={() => setCelebration(null)} className="text-mf-muted hover:text-white text-xs px-3 py-1.5 rounded-full border border-white/15 transition-colors mf-focus">
              Dismiss
            </button>
          </div>
        )}

        {/* ── Header ── */}
        <div className="pt-4 mb-8">
          <SectionLabel className="flex items-center gap-2"><Calendar size={13} /> Your Personalised Workout Plan</SectionLabel>
          <div className="mt-3 flex items-end gap-4 flex-wrap mb-5">
            <h1 className="mf-display text-white text-5xl md:text-7xl flex items-center gap-4">
              {mode === 'gym' ? <Dumbbell size={40} className="text-mf-lime shrink-0" /> : <Zap size={40} className="text-mf-athlete shrink-0" />}
              {GOAL_LABELS[workoutGoal] || 'My Plan'}
            </h1>
            <span className="mb-2 bg-mf-lime/10 border border-mf-lime/35 text-mf-lime text-xs font-semibold px-3 py-1.5 rounded-full flex items-center gap-1.5">
              <TrendingUp size={13} /> Week {weekNumber} of {TOTAL_PLAN_WEEKS}
            </span>
          </div>
          {/* Progress toward next unlock */}
          {weekNumber < TOTAL_PLAN_WEEKS && (() => {
            const done = countFullCompletedDays(completedDays)
            const pct  = Math.round((done / daysPerWeek) * 100)
            return (
              <div className="mb-4 glass rounded-3xl px-5 py-4">
                <div className="flex justify-between text-xs text-mf-muted mb-2">
                  <span className="text-white font-medium">{done}/{daysPerWeek} days fully done — {daysPerWeek - done} more to unlock Week {weekNumber + 1}</span>
                  <span className="mf-display text-mf-lime text-lg leading-none">{pct}%</span>
                </div>
                <div className="h-2 bg-white/[0.08] rounded-full overflow-hidden">
                  <div className="mf-fill h-full bg-mf-lime rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })()}
          {weekNumber === TOTAL_PLAN_WEEKS && (
            <div className="mb-4 glass-lime rounded-3xl px-5 py-4 text-sm text-white flex items-center gap-2">
              <Trophy size={15} className="text-mf-lime shrink-0" /> Final week! Complete all {daysPerWeek} days to finish the programme.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {[
              { label: 'Mode',       val: mode === 'gym' ? 'Gym' : 'Athlete' },
              { label: 'Fitness level', val: fitnessLevel.charAt(0).toUpperCase() + fitnessLevel.slice(1) },   // not the Coach level (E2E 2026-12-06)
              { label: 'Days/Week',  val: `${daysPerWeek} ${daysPerWeek === 1 ? 'day' : 'days'} (${trainingDaysText(trainingDays)})` },
              { label: 'Style',      val: mode === 'gym' ? 'Strength & control' : 'Conditioning' },
              { label: 'Volume',     val: dayVolumeText([...new Set(planDays(mode, workoutGoal).flatMap((d) => d.exercises))].map((k) => exVol(k)), vol).text },
              { label: 'Session',    val: vol.duration },
            ].map(({ label, val }) => (
              <span key={label} className="bg-white/[0.04] border border-white/10 rounded-full px-3 py-1.5 text-xs text-white">
                <span className="text-mf-muted">{label}: </span>{val}
              </span>
            ))}
          </div>
        </div>

        {/* ── Week strip: today lime, done days lime check, rest days muted ── */}
        <div className="glass rounded-3xl p-2 mb-6 grid grid-cols-7 gap-1.5" data-testid="week-strip">
          {week.map(({ day, isRest }, idx) => {
            const st = isRest ? null : getDayStatusLocal(idx)
            const isToday = idx === todayIdx
            return (
              <div key={day} aria-current={isToday ? 'date' : undefined}
                className={['flex flex-col items-center justify-center gap-1.5 rounded-2xl py-2.5 sm:py-3 transition-colors',
                  isToday ? 'bg-mf-lime text-black' : isRest ? 'text-white/30' : 'text-white bg-white/[0.03]'].join(' ')}>
                <span className="mf-display text-lg sm:text-xl leading-none pt-[2px]">{day}</span>
                {st === 'full'
                  ? <span className={['w-5 h-5 rounded-full flex items-center justify-center', isToday ? 'bg-black text-mf-lime' : 'bg-mf-lime text-black'].join(' ')}><Check size={12} strokeWidth={3} /></span>
                  : st === 'partial'
                    ? <span className={['w-5 h-5 rounded-full border-2 flex items-center justify-center', isToday ? 'border-black' : 'border-mf-lime/60'].join(' ')}><span className={['w-1.5 h-1.5 rounded-full', isToday ? 'bg-black' : 'bg-mf-lime'].join(' ')} /></span>
                    : <span className={['text-[10px] uppercase tracking-wider', isToday ? 'text-black/70 font-semibold' : 'text-current opacity-70'].join(' ')}>{isRest ? 'Rest' : isToday ? 'Today' : '·'}</span>}
              </div>
            )
          })}
        </div>

        {/* the deep weekly report (2026-12-09) for everyone; replaces the weekly review / per-exercise Coach panel here */}
        {isEnabled('journey') && mode !== 'posture' && (
          <ErrorBoundary name="weekly-report" message="Your weekly report could not be shown. The rest of your plan is fine.">
            <PlanWeeklyReport onDeltas={setPlanDeltas} />
          </ErrorBoundary>
        )}

        {/* ── Tab switcher ── */}
        <Tabs items={TABS.map((t) => ({ value: t, label: t }))} value={activeTab} onChange={setActiveTab} className="mb-6" />

        {/* ── DAY VIEW ── */}
        {activeTab === 'Day' && (
          <div className="max-w-xl">
            <p className="text-mf-muted text-sm mb-4">
              <span className="text-white font-medium">{todaySchedule.fullDay}</span>
              &nbsp;—&nbsp;
              {todaySchedule.isRest
                ? 'Rest Day'
                : `${todaySchedule.dayName} · ${todaySchedule.exercises.length} exercise${todaySchedule.exercises.length > 1 ? 's' : ''} · ${vol.duration}${todayKcal != null ? ` · Today's plan ≈ ${todayKcal} kcal (estimate)` : ''}`}
            </p>

            {todaySchedule.isRest ? (
              <Card>
                <div className="text-center py-10">
                  <div className="w-16 h-16 bg-white/[0.06] border border-white/10 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Coffee size={28} className="text-white" />
                  </div>
                  <h3 className="mf-display text-white text-4xl mb-2">Rest Day</h3>
                  <p className="text-mf-muted text-sm max-w-xs mx-auto leading-relaxed">
                    Recovery is where the gains happen. Stay hydrated, do some light stretching, and come back stronger tomorrow.
                  </p>
                </div>
              </Card>
            ) : (
              <div className="space-y-3 mf-stagger">
                {todaySchedule.exercises.map((ex) => (
                  <Card key={ex.key} hover>
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="mf-display text-white text-2xl">{ex.name}</p>
                        <p className="text-mf-muted text-sm mt-0.5" data-testid={`plan-today-volume-${ex.key}`}>{todayVolumeText(todayLoadOf(ex.key), exVol(ex.key))}{exVol(ex.key).adjusted && <span className="text-mf-lime"> · Coach</span>}</p>
                        <LighterChip exercise={ex.key} load={todayLoadOf(ex.key)} />
                        {todayLoadOf(ex.key)?.action !== 'paused' && todayLoadOf(ex.key)?.reason && <p className={['text-xs mt-0.5', todayLoadOf(ex.key).scoreLevel === 'High' ? 'text-mf-danger' : 'text-white/70'].join(' ')} data-testid={`plan-today-load-${ex.key}`}>{todayLoadOf(ex.key).reason}</p>}
                        {loadNote(ex.key, ex.moved) && <p className="text-xs text-white/70 mt-0.5" data-testid={`plan-note-${ex.key}`}>{loadNote(ex.key, ex.moved)}</p>}
                        <PausedChip exercise={ex.key} paused={bodyCheck.data?.paused} />
                      </div>
                      <button
                        onClick={() => handleStart(ex.key)}
                        className="flex items-center gap-2 bg-mf-lime hover:bg-mf-lime-hover text-black text-sm font-semibold px-4 py-2 rounded-full transition-colors mf-focus"
                      >
                        <Play size={13} />
                        Start
                      </button>
                    </div>
                  </Card>
                ))}
                <div className="pt-2">
                  <Button fullWidth arrow onClick={() => handleStart(todaySchedule.exercises[0]?.key)}>
                    Start Today's Full Workout
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── WEEK VIEW ── */}
        {activeTab === 'Week' && (
          <div className="mf-stagger grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {week.map(({ day, fullDay, isRest, dayName, exercises, volume }, idx) => {
              const isToday    = idx === todayIdx
              const dateStr    = getDateForWeekdayIdx(idx)
              const dayExMap   = getDayEntry(idx)       // { exerciseKey: entry }
              const exKeys     = exercises?.map((e) => e.key) ?? []
              const dayStatus  = getDayStatus(dateStr, exKeys, completedDays)  // 'full'|'partial'|null
              const isFull     = dayStatus === 'full'
              const isPartial  = dayStatus === 'partial'
              const noDone     = !dayStatus

              // Count per-exercise statuses for subtitle
              const fullCount    = exKeys.filter((k) => dayExMap[k]?.status === 'full').length
              const partialCount = exKeys.filter((k) => dayExMap[k]?.status === 'partial').length

              const cardCls = isToday && noDone
                ? 'glass-lime border-mf-lime/60 shadow-glow'
                : isFull
                  ? 'glass border-mf-lime/35'
                  : isPartial
                    ? 'glass border-white/20'
                    : isRest ? 'bg-white/[0.02] border border-white/[0.06]' : 'glass'

              const dayColor = isFull || (isToday && noDone) ? 'text-mf-lime' : isRest ? 'text-white/50' : 'text-white'

              return (
                <div key={day} className={['rounded-3xl p-5 transition-all flex flex-col', cardCls].join(' ')}>
                  {/* Day header */}
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <p className={['mf-display text-2xl', dayColor].join(' ')}>{fullDay}</p>
                      {!isRest && <p className="text-xs text-mf-muted">{dayName}</p>}
                      {isToday && noDone && <p className="text-[11px] font-semibold uppercase tracking-wider text-mf-lime mt-1">Today</p>}
                      {isFull    && <p className="text-xs text-mf-lime mt-1">All exercises done</p>}
                      {isPartial && (
                        <p className="text-xs text-white/80 mt-1">
                          {fullCount + partialCount}/{exKeys.length} exercises done
                        </p>
                      )}
                    </div>
                    {isRest
                      ? <span className="text-[11px] bg-white/[0.05] text-white/50 px-2.5 py-1 rounded-full">Rest</span>
                      : isFull
                        ? <span className="w-7 h-7 rounded-full bg-mf-lime text-black flex items-center justify-center"><Check size={15} strokeWidth={3} /></span>
                        : isPartial
                          ? <AlertTriangle size={16} className="text-white/70" />
                          : <span className="text-[11px] bg-mf-lime/10 border border-mf-lime/25 text-mf-lime px-2.5 py-1 rounded-full">Workout</span>
                    }
                  </div>

                  {/* Body */}
                  {isRest ? (
                    <p className="text-mf-muted text-xs flex-1">Recovery day — light stretching recommended</p>
                  ) : (
                    <div className="flex-1 flex flex-col">
                      <div className="space-y-2.5 mb-4">
                        {exercises.map(ex => {
                          const exEntry = dayExMap[ex.key]
                          const exStatus = exEntry?.status
                          const hasSets = exEntry?.sets_total != null
                          return (
                            <div key={ex.key} className={['rounded-2xl px-3 py-2.5 border', exStatus === 'full' ? 'bg-mf-lime/[0.07] border-mf-lime/25' : 'bg-white/[0.03] border-white/[0.06]'].join(' ')}>
                              <div className="flex items-center gap-2">
                                <p className={['text-xs font-medium', exStatus === 'full' ? 'text-mf-lime' : 'text-white'].join(' ')}>{ex.name}</p>
                                {exStatus === 'full' && (
                                  <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-black bg-mf-lime px-2 py-0.5 rounded-full">
                                    Target hit <Check size={10} strokeWidth={3} />
                                  </span>
                                )}
                                {exStatus === 'partial' && !hasSets && <AlertTriangle size={11} className="text-white/70 ml-auto" />}
                              </div>
                              {isToday && <PausedChip exercise={ex.key} paused={bodyCheck.data?.paused} />}
                              {isToday && <LighterChip exercise={ex.key} load={todayLoadOf(ex.key)} />}
                              {isToday && todayLoadOf(ex.key)?.action !== 'paused' && todayVolumeText(todayLoadOf(ex.key), exVol(ex.key)) !== volumeText(exVol(ex.key)) && (
                                <p className="text-[10px] text-white/70 mt-1" data-testid={`plan-week-today-${ex.key}`}>{todayVolumeText(todayLoadOf(ex.key), exVol(ex.key))}</p>)}
                              {hasSets && (
                                <div className="mt-2">
                                  <div className="flex justify-between text-[10px] text-mf-muted mb-1">
                                    <span>Sets</span>
                                    <span className="tabular-nums text-white">{exEntry.sets_done} / {exEntry.sets_total} sets</span>
                                  </div>
                                  <div className="h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                                    <div className="mf-fill h-full bg-mf-lime rounded-full" style={{ width: `${Math.min(100, (exEntry.sets_done / exEntry.sets_total) * 100)}%` }} />
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      {(() => { const dv = dayVolumeText(exercises.map((ex) => exVol(ex.key)), volume); return (
                        <p className="text-mf-muted text-xs mb-4" data-testid={`plan-day-volume-${idx}`}>{dv.text} · {volume?.duration}{dv.coach && <span className="text-mf-lime"> · Coach</span>}</p>) })()}

                      <div className="flex gap-2 mt-auto">
                        {isToday && noDone && (
                          <button
                            onClick={() => handleStart(exercises[0]?.key)}
                            className="flex-1 flex items-center justify-center gap-1.5 bg-mf-lime text-black text-xs font-semibold py-2.5 rounded-full hover:bg-mf-lime-hover hover:shadow-glow-sm transition-all mf-focus"
                          >
                            <Play size={11} /> Start
                          </button>
                        )}
                        {isToday && isPartial && (() => {
                          // Find first unfinished exercise
                          const nextEx = exercises.find((e) => dayExMap[e.key]?.status !== 'full')
                          return nextEx ? (
                            <button
                              onClick={() => handleStart(nextEx.key)}
                              className="flex-1 flex items-center justify-center gap-1.5 bg-white text-black text-xs font-semibold py-2.5 rounded-full hover:bg-mf-lime transition-colors mf-focus"
                            >
                              <Play size={11} /> Continue
                            </button>
                          ) : null
                        })()}
                        {/* days complete only from real saved sessions — no manual "Mark done" */}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* ── MONTH VIEW ── */}
        {activeTab === 'Month' && (
          <div className="mf-stagger grid sm:grid-cols-2 gap-4">
            {MONTH_THEMES.map(({ label, theme, desc }, wIdx) => {
              const thisWeekNum = wIdx + 1
              const isUnlocked  = thisWeekNum <= weekNumber
              const isCurrent   = thisWeekNum === weekNumber
              const isCompleted = thisWeekNum < weekNumber

              // Volume for this specific programme week
              const wVol      = planVolume(mode, fitnessLevel, wIdx + 1)
              // with the Coach changes in force (an accepted "+1 set" shows in every week of the programme)
              const wAdj      = dayVolumeText([...new Set(planDays(mode, workoutGoal).flatMap((d) => d.exercises))].map((k) => exVol(k, wIdx + 1)), wVol)

              const sessionMin = parseInt(wVol.duration)
              const totalMin   = Math.round(sessionMin * daysPerWeek)
              const weeklyReps = daysPerWeek * wVol.sets * wVol.reps

              return (
                <div
                  key={label}
                  className={[
                    'rounded-3xl p-6 transition-all',
                    isCompleted ? 'glass border-mf-lime/35'
                      : isCurrent ? 'glass-lime border-mf-lime/50 shadow-glow'
                      : 'bg-white/[0.02] border border-white/[0.06] opacity-60',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-1">{label}</p>
                      <h3 className={['mf-display text-4xl', isUnlocked ? 'text-white' : 'text-mf-muted'].join(' ')}>{theme}</h3>
                    </div>
                    {isCompleted
                      ? <span className="bg-mf-lime text-black text-xs px-2.5 py-1 rounded-full font-semibold flex items-center gap-1"><CheckCircle size={11} /> Done</span>
                      : isCurrent
                        ? <span className="bg-mf-lime/10 border border-mf-lime/35 text-mf-lime text-xs px-2.5 py-1 rounded-full font-semibold">Current</span>
                        : <span className="bg-white/[0.05] text-mf-muted text-xs px-2.5 py-1 rounded-full font-medium flex items-center gap-1"><Lock size={10} /> Locked</span>
                    }
                  </div>
                  <p className="text-mf-muted text-sm mb-5 leading-relaxed">{desc}</p>

                  {isUnlocked ? (
                    <>
                      {/* Sample workout days */}
                      <div className="space-y-2 mb-4">
                        {workoutDays.slice(0, 3).map(d => (
                          <div key={d.day} className="flex items-center justify-between bg-white/[0.04] border border-white/[0.06] rounded-2xl px-3 py-2">
                            <p className="mf-display text-white text-base w-10 pt-[2px]">{d.day}</p>
                            <p className="text-mf-muted text-xs truncate">{d.exercises.map(e => e.name).join(' · ')}</p>
                          </div>
                        ))}
                        {workoutDays.length > 3 && (
                          <p className="text-mf-muted text-xs text-center pt-1">
                            +{workoutDays.length - 3} more workout day{workoutDays.length - 3 > 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                      <div className="pt-4 border-t border-white/[0.08] grid grid-cols-3 gap-2 text-xs">
                        <div className="bg-white/[0.04] rounded-2xl px-3 py-2.5">
                          <p className="text-mf-muted mb-0.5">Volume</p>
                          <p className="text-white font-semibold">{wAdj.label}{wAdj.coach && <span className="text-mf-lime text-[10px]"> · Coach</span>}</p>
                          <p className="text-mf-muted text-[10px]">rest {wVol.rest_s} s</p>
                        </div>
                        <div className="bg-white/[0.04] rounded-2xl px-3 py-2.5">
                          <p className="text-mf-muted mb-0.5">Est. Time</p>
                          <p className="mf-display text-white text-xl">{totalMin} min</p>
                        </div>
                        <div className="bg-white/[0.04] rounded-2xl px-3 py-2.5">
                          <p className="text-mf-muted mb-0.5">Weekly Reps</p>
                          <p className="mf-display text-white text-xl">~{weeklyReps}</p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-center py-6 gap-3 text-mf-muted">
                      <Lock size={20} />
                      <span className="text-sm">Complete Week {thisWeekNum - 1} fully to unlock</span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* ── Footer ── */}
        <div className="mt-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-mf-muted text-sm">
            You can update your preferences anytime from{' '}
            <button
              onClick={() => navigate('/settings/profile')}
              className="text-mf-lime hover:underline mf-focus rounded"
            >
              Settings
            </button>
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="group flex items-center gap-2 text-white text-sm font-semibold mf-focus rounded-full"
          >
            Go to Dashboard
            <span className="w-8 h-8 rounded-full bg-mf-lime text-black flex items-center justify-center transition-transform group-hover:-rotate-45"><ChevronRight size={15} /></span>
          </button>
        </div>

      </main>
    </div>
  )
}

/** My Plan's weekly report card; keeps the plan's approved changes (Coach deltas) in step with the server. */
function PlanWeeklyReport({ onDeltas }) {
  const state = useWeeklyReport()
  const accepted = state.report?.state?.deltas
  useEffect(() => { loadCoachState().then((s) => onDeltas?.(s.deltas)).catch(() => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (accepted) onDeltas?.(accepted) }, [accepted]) // eslint-disable-line react-hooks/exhaustive-deps
  return <WeeklyReportCard state={state} />
}

export default WorkoutPlanPage
