import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Dumbbell, HeartPulse, UtensilsCrossed } from 'lucide-react'
import Card from '../ui/Card'
import Button from '../ui/Button'
import { Skeleton } from '../ui/DataStates'
import { loadPreferences, savePreferences } from '../../services/preferencesService'
import { loadScreening, saveScreening, loadTargets, saveTargetsProfile } from '../../services/journeyService'
import { SCREENING_QUESTIONS } from '../../utils/nutrition/screening'
import { CLEARANCE_TEXT } from './TargetsCard'
import { toast } from '../../store/toastStore'

const pill = (on) => ['px-5 h-9 rounded-full text-sm border transition-colors mf-focus', on ? 'bg-mf-lime text-black border-mf-lime' : 'border-white/15 text-white hover:border-white/30'].join(' ')

const YesNo = ({ name, value, onChange }) => (
  <div className="flex gap-2 mt-2" role="radiogroup" aria-label={name}>
    {[[true, 'Yes'], [false, 'No']].map(([v, l]) => (
      <button key={l} type="button" role="radio" aria-checked={value === v} data-testid={`${name}-${l.toLowerCase()}`} onClick={() => onChange(v)} className={pill(value === v)}>{l}</button>
    ))}
  </div>
)

const Toggle = ({ checked, onChange, label, hint, testid }) => (
  <label className="flex items-start justify-between gap-4 cursor-pointer">
    <span><span className="block text-white text-sm font-medium">{label}</span>{hint && <span className="block text-xs text-mf-muted mt-0.5">{hint}</span>}</span>
    <input type="checkbox" className="mt-1 w-5 h-5 accent-[#C8FF1A]" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testid} />
  </label>
)

/**
 * Profile → Nutrition & health. How you use MotionForge (Workout only / Workout + Nutrition: chosen in onboarding,
 * changed here), the health check answers, and the two food-log options. Switching nutrition on for the first time
 * opens the same questions as onboarding (/nutrition/setup); switching off keeps every meal and target.
 */
const NutritionHealthSection = () => {
  const navigate = useNavigate()
  const [prefs, setPrefs] = useState(null)
  const [answers, setAnswers] = useState(null)
  const [saved, setSaved] = useState(null)
  const [food, setFood] = useState(null)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    loadPreferences().then(setPrefs).catch(() => setPrefs({ nutrition_enabled: false, setup_done: false }))
    loadScreening().then((s) => { setSaved(s); setAnswers(s ? { currently_active: s.currently_active, symptoms: s.symptoms, known_disease: s.known_disease } : {}) }).catch(() => setAnswers({}))
    loadTargets().then((t) => setFood({ pregnant: !!t.profile?.pregnant_or_breastfeeding, hide: !!t.hide_calories })).catch(() => setFood({ pregnant: false, hide: false }))
  }, [])

  async function setMode(on) {
    if (on === !!prefs.nutrition_enabled) return
    if (on && !prefs.setup_done) { navigate('/nutrition/setup'); return }
    setBusy('mode')
    try {
      setPrefs(await savePreferences(on ? { nutrition_enabled: true, coaching_style: 'guided' } : { nutrition_enabled: false }))
      toast({ title: on ? 'Workout + Nutrition is on' : 'Workout only', text: on ? undefined : 'Your meals and targets are kept. Switch back any time.' })
    } catch { toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' }) }
    setBusy('')
  }

  const complete = answers && SCREENING_QUESTIONS.every(({ key }) => typeof answers[key] === 'boolean')
  async function submitScreening() {
    setBusy('screening')
    try { setSaved(await saveScreening(answers)); toast({ title: 'Answers saved' }) } catch { toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' }) }
    setBusy('')
  }

  async function setFoodPref(key, value) {
    const prev = food
    setFood({ ...food, [key === 'pregnant_or_breastfeeding' ? 'pregnant' : 'hide']: value })
    try { await saveTargetsProfile({ [key]: value }); toast({ title: 'Saved' }) } catch { setFood(prev); toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' }) }
  }

  const on = !!prefs?.nutrition_enabled
  return (
    <div className="mt-6 space-y-4" id="nutrition" data-testid="nutrition-health-section">
      <Card data-testid="usage-mode-card">
        <h2 className="mf-display text-white text-3xl">How you use MotionForge</h2>
        {!prefs ? <Skeleton className="h-12 mt-4" /> : (
          <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="How you use MotionForge">
            <button type="button" role="radio" aria-checked={!on} disabled={!!busy} onClick={() => setMode(false)} className={pill(!on) + ' inline-flex items-center gap-2'} data-testid="usage-workout-only"><Dumbbell size={14} /> Workout only</button>
            <button type="button" role="radio" aria-checked={on} disabled={!!busy} onClick={() => setMode(true)} className={pill(on) + ' inline-flex items-center gap-2'} data-testid="usage-workout-nutrition"><UtensilsCrossed size={14} /> Workout + Nutrition</button>
          </div>
        )}
        <p className="text-xs text-mf-muted mt-3">Workout + Nutrition adds daily targets, meal logging, a daily meal plan and a weekly Coach. Plan workouts then follow the Coach's sets and reps; anything else is a free workout.</p>
        {on && <Link to="/nutrition/setup" className="inline-block mt-3 text-sm text-mf-lime underline mf-focus" data-testid="change-nutrition-answers">Change your goal, activity, food or health answers</Link>}
      </Card>

      <Card data-testid="screening-card">
        <h2 className="mf-display text-white text-3xl flex items-center gap-2"><HeartPulse size={22} className="text-mf-lime" /> Health check</h2>
        <p className="text-xs text-mf-muted mt-1">Based on the ACSM 2015 exercise pre-participation screening. A yes to the 2nd or 3rd question means: see a doctor before harder training, and the Coach won't add volume. Nothing is ever blocked. Only your yes / no answers are stored.</p>
        {!answers ? <Skeleton className="h-40 mt-4" /> : (
          <div className="mt-4 space-y-5" data-testid="screening-form">
            {SCREENING_QUESTIONS.map(({ key, q, hint }) => (
              <div key={key}>
                <p className="text-sm text-white">{q}</p>
                {hint && <p className="text-xs text-mf-muted">{hint}</p>}
                <YesNo name={key} value={answers[key]} onChange={(v) => setAnswers({ ...answers, [key]: v })} />
              </div>
            ))}
            <Button onClick={submitScreening} loading={busy === 'screening'} disabled={!complete}>Save answers</Button>
            {saved && (saved.clearance_advised
              ? <div className="rounded-2xl border border-white/20 bg-white/[0.04] px-4 py-3 text-sm text-white" data-testid="clearance-advice">{CLEARANCE_TEXT}</div>
              : <p className="text-sm text-mf-muted" data-testid="screening-ok">Nothing in your answers needs a doctor's check before exercising. If anything changes, update them here.</p>)}
          </div>
        )}
      </Card>

      {on && (
        <Card className="space-y-5" data-testid="nutrition-prefs">
          <h2 className="mf-display text-white text-3xl">Food log</h2>
          {!food ? <Skeleton className="h-20" /> : <>
            <Toggle testid="toggle-hide-calories" checked={food.hide} onChange={(v) => setFoodPref('hide_calories', v)}
              label="Hide calorie numbers" hint="Show protein and your meals only. Calories are still saved, so you can show them again later." />
            <Toggle testid="toggle-pregnant" checked={food.pregnant} onChange={(v) => setFoodPref('pregnant_or_breastfeeding', v)}
              label="I'm pregnant or breastfeeding" hint="Optional. Turns daily targets off (ask your doctor or midwife). Logging meals still works, and the Coach won't add volume." />
          </>}
        </Card>
      )}
    </div>
  )
}

export default NutritionHealthSection
