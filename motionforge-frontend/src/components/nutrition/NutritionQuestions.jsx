import { useEffect, useState } from 'react'
import { Check, Dumbbell, HeartPulse, Plus, UtensilsCrossed } from 'lucide-react'
import Card from '../ui/Card'
import Button from '../ui/Button'
import { Skeleton } from '../ui/DataStates'
import { loadPreferences, savePreferences } from '../../services/preferencesService'
import { loadScreening, loadTargets, saveScreening, saveTargetsProfile } from '../../services/journeyService'
import { goalOptions, GOAL_LABEL } from '../../utils/nutrition/targetDisplay'
import { CUISINES, DIET_RULES, COMMON_ALLERGENS, toggle } from '../../utils/nutrition/setup'
import { SCREENING_QUESTIONS, clearanceAdvised } from '../../utils/nutrition/screening'
import { ACTIVITY_CHOICES, SEX_CHOICES } from '../../utils/nutrition/usageMode'
import { CLEARANCE_TEXT } from './TargetsCard'
import { toast } from '../../store/toastStore'

const chip = (on) => ['px-4 h-9 rounded-full text-sm border transition-colors mf-focus', on ? 'bg-mf-lime text-black border-mf-lime' : 'border-white/15 text-white hover:border-white/30'].join(' ')

const Chips = ({ label, options, value, onChange, testid }) => (
  <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
    {options.map(([v, l]) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={chip(value === v)} data-testid={`${testid}-${v}`}>{l}</button>
    ))}
  </div>
)

const ModeCard = ({ active, onClick, icon: Icon, title, text, testid }) => (
  <button type="button" role="radio" aria-checked={active} onClick={onClick} data-testid={testid}
    className={['w-full text-left rounded-3xl border px-5 py-4 transition-colors mf-focus', active ? 'border-mf-lime bg-mf-lime/10' : 'border-white/10 hover:border-white/25'].join(' ')}>
    <span className="flex items-center gap-3">
      <Icon size={20} className={active ? 'text-mf-lime' : 'text-mf-muted'} />
      <span className="text-white font-semibold">{title}</span>
      {active && <Check size={16} className="ml-auto text-mf-lime" />}
    </span>
    <span className="block text-sm text-mf-muted mt-1.5">{text}</span>
  </button>
)

/**
 * "How do you want to use MotionForge?" and, for Workout + Nutrition, the four short questions:
 * goal + activity (+ optional sex) → food → health check. Used by onboarding (askMode) and by Profile
 * when a Workout-only user switches nutrition on (/nutrition/setup). Saves everything at the end:
 * targets profile, preferences (layer on, Guided, set-up done) and the health-check answers.
 * Nothing about times or routines is asked.
 */
const NutritionQuestions = ({ askMode = false, onDone, onCancel, cancelLabel = 'Cancel' }) => {
  const [step, setStep] = useState(askMode ? 'mode' : 'goal')
  const [useNutrition, setUseNutrition] = useState(null)
  const [targets, setTargets] = useState(null)
  const [goal, setGoal] = useState('')
  const [activity, setActivity] = useState('light')
  const [sex, setSex] = useState('')
  const [food, setFood] = useState({ cuisines: [], diet_rules: [], allergies: [] })
  const [other, setOther] = useState('')
  const [answers, setAnswers] = useState({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    loadTargets().then((t) => {
      setTargets(t)
      if (t.profile?.goal) setGoal(t.profile.goal)
      if (['sedentary', 'light', 'active'].includes(t.profile?.activity_level)) setActivity(t.profile.activity_level)
      if (t.profile?.sex && t.profile.sex !== 'unspecified') setSex(t.profile.sex)
    }).catch(() => setTargets({}))
    loadPreferences().then((p) => {
      setFood({ cuisines: p.cuisines ?? [], diet_rules: p.diet_rules ?? [], allergies: p.allergies ?? [] })
      if (askMode && p.saved) setUseNutrition(!!p.nutrition_enabled)
    }).catch(() => {})
    loadScreening().then((s) => s && setAnswers({ currently_active: s.currently_active, symptoms: s.symptoms, known_disease: s.known_disease })).catch(() => {})
  }, [askMode])

  async function saveWorkoutOnly() {
    setBusy(true)
    try {
      await savePreferences({ nutrition_enabled: false })
      onDone?.(false)
    } catch { toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' }) }
    setBusy(false)
  }

  const screeningDone = SCREENING_QUESTIONS.every(({ key }) => typeof answers[key] === 'boolean')

  async function finish() {
    setBusy(true)
    try {
      const canTarget = targets?.ready !== false && targets?.off !== 'pregnancy'
      if (canTarget) await saveTargetsProfile({ goal: goal || null, activity_level: activity, sex: sex || 'unspecified' })
      await savePreferences({ nutrition_enabled: true, coaching_style: 'guided', ...food, step: 'food', finish: true })
      if (goal) await savePreferences({ step: 'goal' })
      if (screeningDone) await saveScreening(answers)
      toast({ title: 'Nutrition is set up' })
      onDone?.(true)
    } catch (e) {
      toast({ kind: 'error', title: 'Could not save', text: e?.response?.status === 422 ? 'Please check your answers.' : 'Check your connection and try again.' })
    }
    setBusy(false)
  }

  if (!targets) return <Skeleton className="h-72" />
  const steps = ['goal', 'food', 'health']
  const n = steps.indexOf(step)

  return (
    <div data-testid="nutrition-questions">
      {n >= 0 && <p className="text-xs text-mf-muted mb-3" data-testid="nq-step">Nutrition · step {n + 1} of {steps.length}</p>}

      {step === 'mode' && (
        <Card data-testid="nq-mode">
          <h2 className="mf-display text-white text-3xl">How do you want to use MotionForge?</h2>
          <p className="text-sm text-mf-muted mt-1">You can change this later in Profile. Nothing you log is lost when you switch.</p>
          <div className="mt-5 space-y-3" role="radiogroup" aria-label="How you use MotionForge">
            <ModeCard testid="mode-workout-only" icon={Dumbbell} active={useNutrition === false} onClick={() => setUseNutrition(false)}
              title="Workout only" text="AI form coaching, your weekly plan, XP and joint health." />
            <ModeCard testid="mode-workout-nutrition" icon={UtensilsCrossed} active={useNutrition === true} onClick={() => setUseNutrition(true)}
              title="Workout + Nutrition" text="Everything above, plus daily calorie and protein targets, meal logging, a daily meal plan and a weekly Coach that adjusts your plan." />
          </div>
          <div className="mt-6 flex gap-2">
            <Button arrow disabled={useNutrition === null} loading={busy} onClick={() => (useNutrition ? setStep('goal') : saveWorkoutOnly())} data-testid="nq-mode-next">Continue</Button>
          </div>
        </Card>
      )}

      {step === 'goal' && (
        <Card data-testid="nq-goal">
          <h2 className="mf-display text-white text-3xl">Your goal</h2>
          {targets.ready === false && targets.missing?.length ? (
            <p className="text-sm text-mf-muted mt-2">Add your {targets.missing.join(', ')} in your profile to get daily targets. You can still continue.</p>
          ) : targets.off === 'pregnancy' ? (
            <p className="text-sm text-mf-muted mt-2">Targets are off while you're pregnant or breastfeeding, so there's no goal to set.</p>
          ) : (
            <>
              <Chips label="Goal" testid="goal" options={goalOptions(targets.profile?.allowed_goals)} value={goal} onChange={setGoal} />
              {targets.profile?.allowed_goals?.length < 3 && <p className="text-xs text-mf-muted mt-2">{targets.profile.allowed_goals.length === 1 ? 'Under 18: maintain only.' : 'BMI under 18.5: weight loss is not offered.'}</p>}
              {targets.profile?.suggested_goal && !goal && <p className="text-xs text-mf-muted mt-2">Suggested: {GOAL_LABEL[targets.profile.suggested_goal]}</p>}
              <p className="text-sm text-white mt-6">How active is your day, outside workouts?</p>
              <Chips label="Activity" testid="activity" options={ACTIVITY_CHOICES} value={activity} onChange={setActivity} />
              <p className="text-sm text-white mt-6">Sex <span className="text-xs text-mf-muted">(optional: makes the calorie estimate more accurate)</span></p>
              <Chips label="Sex" testid="sex" options={SEX_CHOICES} value={sex} onChange={(v) => setSex(sex === v ? '' : v)} />
            </>
          )}
          <div className="mt-6 flex gap-2">
            {askMode && <Button variant="ghost" onClick={() => setStep('mode')}>Back</Button>}
            {!askMode && onCancel && <Button variant="ghost" onClick={onCancel}>{cancelLabel}</Button>}
            <Button arrow onClick={() => setStep('food')} data-testid="nq-goal-next">Continue</Button>
          </div>
        </Card>
      )}

      {step === 'food' && (
        <Card data-testid="nq-food">
          <h2 className="mf-display text-white text-3xl">Food you eat</h2>
          <p className="text-xs text-mf-muted mt-1">Used for your meal plan and meal ideas. Nothing is assumed from where you live: tick what applies to you.</p>
          <p className="text-sm text-white mt-5">Cuisines</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CUISINES.map(([k, l]) => <button key={k} type="button" aria-pressed={food.cuisines.includes(k)} onClick={() => setFood({ ...food, cuisines: toggle(food.cuisines, k) })} className={chip(food.cuisines.includes(k))} data-testid={`cuisine-${k}`}>{l}</button>)}
          </div>
          <p className="text-xs text-mf-muted mt-2">Meal ideas exist for South Asian and Global basics so far; others show Global basics until they're added.</p>
          <p className="text-sm text-white mt-5">Diet rules</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DIET_RULES.map(([k, l]) => <button key={k} type="button" aria-pressed={food.diet_rules.includes(k)} onClick={() => setFood({ ...food, diet_rules: toggle(food.diet_rules, k) })} className={chip(food.diet_rules.includes(k))} data-testid={`diet-${k}`}>{l}</button>)}
          </div>
          <p className="text-sm text-white mt-5">Allergies</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...new Set([...COMMON_ALLERGENS, ...food.allergies])].map((a) => <button key={a} type="button" aria-pressed={food.allergies.includes(a)} onClick={() => setFood({ ...food, allergies: toggle(food.allergies, a) })} className={chip(food.allergies.includes(a))}>{a}</button>)}
          </div>
          <div className="mt-3 flex gap-2">
            <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Something else" maxLength={40} className="h-10 flex-1 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white" data-testid="allergy-other" />
            <Button variant="secondary" size="sm" onClick={() => { if (other.trim()) { setFood({ ...food, allergies: [...new Set([...food.allergies, other.trim()])] }); setOther('') } }}><Plus size={14} /> Add</Button>
          </div>
          <div className="mt-6 flex gap-2">
            <Button variant="ghost" onClick={() => setStep('goal')}>Back</Button>
            <Button arrow onClick={() => setStep('health')} data-testid="nq-food-next">Continue</Button>
          </div>
        </Card>
      )}

      {step === 'health' && (
        <Card data-testid="nq-health">
          <h2 className="mf-display text-white text-3xl flex items-center gap-2"><HeartPulse size={22} className="text-mf-lime" /> Quick health check</h2>
          <p className="text-xs text-mf-muted mt-1">Three yes / no questions based on the ACSM 2015 exercise pre-participation screening. If you answer yes to the 2nd or 3rd, we advise a doctor's check before harder training and the Coach won't add volume. Nothing is ever blocked. Only your yes / no answers are stored.</p>
          <div className="mt-4 space-y-5">
            {SCREENING_QUESTIONS.map(({ key, q, hint }) => (
              <div key={key}>
                <p className="text-sm text-white">{q}</p>
                {hint && <p className="text-xs text-mf-muted">{hint}</p>}
                <Chips label={key} testid={key} options={[[true, 'Yes'], [false, 'No']]} value={answers[key]} onChange={(v) => setAnswers({ ...answers, [key]: v })} />
              </div>
            ))}
          </div>
          {screeningDone && clearanceAdvised(answers) && <div className="mt-4 rounded-2xl border border-white/20 bg-white/[0.04] px-4 py-3 text-sm text-white" data-testid="clearance-advice">{CLEARANCE_TEXT}</div>}
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => setStep('food')}>Back</Button>
            <Button arrow onClick={finish} loading={busy} disabled={!screeningDone} data-testid="nq-finish">Finish</Button>
          </div>
          {!screeningDone && <p className="text-xs text-mf-muted mt-3">Answer all three to finish.</p>}
        </Card>
      )}
    </div>
  )
}

export default NutritionQuestions
