import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { SlidersHorizontal, CheckCircle } from 'lucide-react'
import Button from '../../components/ui/Button'
import Card from '../../components/ui/Card'
import useProfileStore from '../../store/profileStore'
import useAuthStore from '../../store/authStore'
import { updateOnboardingStep } from '../../services/api'
import { ONBOARDING_STEPS, TRAINING_DAYS } from '../../utils/constants'
import { WEEKDAY_SHORT, WEEK_ORDER, planDays, rotationIndex, trainingDaysOf, trainingDaysText } from '../../utils/workoutPlanGenerator'
import { isEnabled } from '../../utils/features'
import { getOnboardingStep } from '../../utils/onboardingManager'
import { loadPreferences, usePreferences } from '../../services/preferencesService'
import { afterPreferences, onboardingSteps } from '../../utils/nutrition/onboardingFlow'


const StepIndicator = ({ current, steps }) => (
  <div className="flex items-center justify-center gap-3 mb-8">
    {steps.map((label, i) => {
      const idx = i + 1
      const done = idx < current
      const active = idx === current
      return (
        <div key={label} className="flex items-center gap-3">
          <div className="flex flex-col items-center gap-1">
            <div className={[
              'w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold border-2 transition-colors',
              done   ? 'bg-mf-lime border-mf-lime text-black'
              : active ? 'border-mf-lime text-mf-lime bg-mf-lime/10'
              :          'border-white/10 text-mf-muted bg-white/[0.05]',
            ].join(' ')}>
              {done ? <CheckCircle size={14} /> : idx}
            </div>
            <span className={['text-xs', active ? 'text-white' : 'text-mf-muted'].join(' ')}>{label}</span>
          </div>
          {i < steps.length - 1 && (
            <div className={['h-px w-12 mb-5 transition-colors', done ? 'bg-mf-lime' : 'bg-white/[0.08]'].join(' ')} />
          )}
        </div>
      )
    })}
  </div>
)

const OptionGroup = ({ label, description, options, selected, onChange }) => {
  const cols = options.length === 4 ? 'grid-cols-2' : 'grid-cols-3'
  return (
    <div>
      <div className="mb-2">
        <label className="text-sm font-medium text-white/80">{label}</label>
        {description && <p className="text-xs text-mf-muted mt-0.5">{description}</p>}
      </div>
      <div className={`grid ${cols} gap-3`}>
        {options.map(({ value, label: optLabel, hint }) => (
          <button
            key={value}
            type="button"
            onClick={() => onChange(value)}
            className={[
              'py-3 px-3 rounded-lg text-sm font-medium transition-all border flex flex-col items-center gap-1',
              selected === value
                ? 'bg-mf-lime text-black border-mf-lime'
                : 'bg-white/[0.04] text-mf-muted border-white/10 hover:border-white/20 hover:text-white',
            ].join(' ')}
          >
            <span>{optLabel}</span>
            {hint && <span className="text-xs opacity-70 text-center leading-tight">{hint}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Training days: tick the days you work out (1–6); the others are rest days. Below: what each day trains. */
const DayPicker = ({ days, onChange, mode, goal }) => {
  const toggle = (d) => {
    if (days.includes(d)) { if (days.length > TRAINING_DAYS.MIN) onChange(days.filter((x) => x !== d)) }
    else if (days.length < TRAINING_DAYS.MAX) onChange([...days, d].sort((a, b) => a - b))
  }
  const rotation = planDays(mode, goal)
  const rest = WEEK_ORDER.filter((d) => !days.includes(d))
  return (
    <div data-testid="day-picker">
      <p className="text-sm font-medium text-white/80">Workout Days</p>
      <p className="text-xs text-mf-muted mt-0.5 mb-3">Tap the days you'll train ({TRAINING_DAYS.MIN}–{TRAINING_DAYS.MAX}). The other days are rest days.</p>
      <div className="grid grid-cols-7 gap-1.5">
        {WEEK_ORDER.map((d) => {
          const on = days.includes(d)
          const blocked = (!on && days.length >= TRAINING_DAYS.MAX) || (on && days.length <= TRAINING_DAYS.MIN)
          return (
            <button key={d} type="button" onClick={() => toggle(d)} aria-pressed={on} data-testid={`day-${d}`}
              title={blocked ? (on ? 'Keep at least one workout day' : 'Keep at least one rest day') : undefined}
              className={[
                'py-2.5 rounded-lg text-xs font-semibold transition-all border flex flex-col items-center gap-0.5 mf-focus',
                on ? 'bg-mf-lime text-black border-mf-lime' : 'bg-white/[0.04] text-mf-muted border-white/10 hover:border-white/20 hover:text-white',
                blocked && !on ? 'opacity-50 cursor-not-allowed' : '',
              ].join(' ')}>
              <span>{WEEKDAY_SHORT[d]}</span>
              <span className={['text-[10px] font-normal', on ? 'text-black/70' : 'text-mf-muted'].join(' ')}>{on ? 'Train' : 'Rest'}</span>
            </button>
          )
        })}
      </div>
      <p className="text-xs text-mf-muted mt-3" data-testid="day-plan">
        {WEEK_ORDER.filter((d) => days.includes(d)).map((d) => `${WEEKDAY_SHORT[d]} ${rotation[rotationIndex(days, d) % rotation.length]?.name ?? ''}`).join(' · ')}
      </p>
      <p className="text-xs text-mf-muted mt-1">
        {days.length} workout {days.length === 1 ? 'day' : 'days'} · rest on {trainingDaysText(rest)}
        {days.length >= TRAINING_DAYS.MAX && ' (at least one rest day a week)'}
      </p>
    </div>
  )
}

const GYM_GOALS = [
  { value: 'strength', label: 'Build Strength', hint: 'Controlled dumbbell sets' },
  { value: 'muscle',   label: 'Build Muscle',   hint: 'Hypertrophy training' },
  { value: 'weight',   label: 'Lose Weight',    hint: 'Steady sets, more days' },
  { value: 'active',   label: 'Stay Active',    hint: 'Light & consistent' },
]

const ATHLETE_GOALS = [
  { value: 'stamina',  label: 'Improve Stamina', hint: 'Endurance sessions' },
  { value: 'calories', label: 'Burn Calories',   hint: 'High intensity' },
  { value: 'agility',  label: 'Improve Agility', hint: 'Mixed drills' },
  { value: 'active',   label: 'Stay Active',     hint: 'Moderate cardio' },
]

const PreferencesPage = () => {
  const navigate = useNavigate()
  const profileStore = useProfileStore()
  const authStore = useAuthStore()

  const mode = profileStore.profile?.preferred_mode || 'gym'
  const { nutrition_enabled: nutritionOn } = usePreferences()
  const steps = onboardingSteps(nutritionOn)          // Workout + Nutrition: no Mode step
  const goalOptions = mode === 'gym' ? GYM_GOALS : ATHLETE_GOALS

  // Fitness level is asked once, on the Profile step; the plan uses the saved value
  // (undefined until the profile loads: the backend then keeps the saved level)
  const fitnessLevel = profileStore.profile?.fitness_level
  const [workoutGoal,  setWorkoutGoal]  = useState(goalOptions[0].value)
  const [trainingDays, setTrainingDays] = useState(() => trainingDaysOf(null))
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState('')

  useEffect(() => {
    const store = useProfileStore.getState()
    if (!store.profile) store.fetchProfile().catch(() => {})
    try {
      const raw = localStorage.getItem('motionforge_workout_prefs')
      if (raw) {
        const saved = JSON.parse(raw)
        if (saved.workout_goal)  setWorkoutGoal(saved.workout_goal)
        if (saved.days_per_week) setTrainingDays(trainingDaysOf(saved))
      }
    } catch { /* ignore */ }
  }, [])

  const handleComplete = async () => {
    setLoading(true)
    setError('')
    try {
      await profileStore.saveWorkoutPreferences(fitnessLevel, workoutGoal, trainingDays.length, trainingDays)
      // the choice (Workout only / Workout + Nutrition) comes before Mode now; only someone part-way through the old
      // order hasn't made it yet → the choice page, which then finishes their onboarding (utils/nutrition/onboardingFlow)
      if (isEnabled('nutritionLayer')) {
        const p = await loadPreferences().catch(() => null)
        const next = afterPreferences({ choiceSaved: !!p?.saved })
        if (next !== '/onboarding/workout-plan') { navigate(next); return }
      }
      // opened again from Settings (Workout days → Change): onboarding is already done, never step it back
      if (![ONBOARDING_STEPS.PLAN_DONE, ONBOARDING_STEPS.COMPLETED].includes(getOnboardingStep())) {
        await updateOnboardingStep(ONBOARDING_STEPS.PREFERENCES_DONE)
        authStore.updateOnboardingStep(ONBOARDING_STEPS.PREFERENCES_DONE)
      }
      navigate('/onboarding/workout-plan')
    } catch {
      setError('Failed to save. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mf-root relative min-h-screen bg-mf-bg flex flex-col items-center justify-center px-4 py-12">
      <div className="mf-blobs" aria-hidden="true"><span /></div>
      <div className="relative z-10 w-full max-w-lg">
        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-mf-lime/10 rounded-xl flex items-center justify-center mx-auto mb-3">
            <SlidersHorizontal size={24} className="text-mf-lime" />
          </div>
          <p className="text-mf-lime text-[11px] font-semibold uppercase tracking-[0.18em]">Step {steps.length} of {steps.length}: almost done</p>
        </div>

        <StepIndicator current={steps.length} steps={steps} />

        <Card>
          <h2 className="mf-display text-white text-4xl mb-1">Workout Preferences</h2>
          <p className="text-mf-muted text-sm mb-6">
            Tell us about your goals so we can build your personalised plan
          </p>

          {error && (
            <div className="bg-mf-danger/10 border border-mf-danger/35 text-mf-danger text-sm rounded-2xl px-4 py-3 mb-4">
              {error}
            </div>
          )}

          <div className="space-y-7">
            <OptionGroup
              label="Workout Goal"
              description={mode === 'gym'
                ? 'Gym mode: strength and control with dumbbells (controlled reps, more sets). What is your goal?'
                : 'Athlete mode: bodyweight performance and conditioning (more reps, short rest, endurance). What is your goal?'}
              selected={workoutGoal}
              onChange={setWorkoutGoal}
              options={goalOptions}
            />

            <DayPicker days={trainingDays} onChange={setTrainingDays} mode={mode} goal={workoutGoal} />

            <div className="bg-white/[0.05] rounded-lg p-4 border border-white/10">
              <p className="text-xs text-mf-muted mb-2 font-medium uppercase tracking-wider">Your plan summary</p>
              <div className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span className="text-mf-muted">Mode</span>
                  <span className="text-white capitalize">{mode}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-mf-muted">Fitness level</span>
                  <span className="text-white capitalize">{fitnessLevel ?? '—'}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-mf-muted">Goal</span>
                  <span className="text-white">{goalOptions.find(g => g.value === workoutGoal)?.label}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-mf-muted">Workout days</span>
                  <span className="text-white">{trainingDaysText(trainingDays)}</span>
                </div>
              </div>
            </div>

            <Button fullWidth arrow loading={loading} onClick={handleComplete}>
              Generate My Plan
            </Button>
          </div>
        </Card>
      </div>
    </div>
  )
}

export default PreferencesPage
