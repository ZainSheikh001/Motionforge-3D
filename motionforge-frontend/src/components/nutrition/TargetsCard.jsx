import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Target, SlidersHorizontal, Info, CloudOff, HeartPulse, ClipboardCheck } from 'lucide-react'
import { Modal } from '../ui/Kit'
import Button from '../ui/Button'
import { Skeleton } from '../ui/DataStates'
import { approx } from '../../utils/nutrition/nutritionMath'
import { NOTE_TEXT, WARNING_TEXT, targetProgress, visibleNutrients, goalOptions, GOAL_LABEL } from '../../utils/nutrition/targetDisplay'
import { loadTargets, saveTargetsProfile } from '../../services/journeyService'
import { toast } from '../../store/toastStore'

const NUTS = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['fiber', 'Fibre', 'g']]
const ACTIVITY = { sedentary: 'Sedentary (1.40)', light: 'Light (1.53)', active: 'Active (1.76)', vigorous: 'Vigorous (2.25)' }
const ACTIVITY_HINT = {
  sedentary: 'Mostly sitting, little walking or exercise',
  light: 'Desk job, a few workouts a week',
  active: 'Desk job + about an hour of exercise most days, or an active job',
  vigorous: 'Hard physical work or training most of the day',
}
const SEX = { unspecified: 'Prefer not to say', female: 'Female', male: 'Male' }
export const ESTIMATE_NOTE = 'These targets are estimates from published equations, not medical advice. Talk to a doctor or dietitian if you have a health condition, are pregnant, or are under 18.'
export const CLEARANCE_TEXT = 'Please get clearance from a doctor before moderate or hard exercise. You can still do light sessions and log your meals.'

const field = 'mt-1.5 block w-full h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white'

/** Health-check prompt / clearance advice (screening answers live in Settings → Nutrition & health). */
export const ScreeningNotice = ({ t }) => {
  if (t?.clearance_advised) {
    return (
      <div className="glass rounded-3xl px-5 py-4 mb-4 flex items-start gap-3" data-testid="clearance-advice">
        <HeartPulse size={18} className="text-white shrink-0 mt-0.5" />
        <p className="text-sm text-white">{CLEARANCE_TEXT} <Link to="/settings/profile#nutrition" className="text-mf-lime underline">Your answers</Link></p>
      </div>
    )
  }
  if (t && !t.profile?.screening) {
    return (
      <Link to="/settings/profile#nutrition" className="glass rounded-3xl px-5 py-4 mb-4 flex items-center gap-3 mf-focus" data-testid="screening-prompt">
        <ClipboardCheck size={18} className="text-mf-lime shrink-0" />
        <span className="text-sm text-white">Quick health check before training: 3 yes / no questions. <span className="text-mf-lime underline">Answer</span></span>
      </Link>
    )
  }
  return null
}

/** "Today's targets": eaten / target per nutrient (today only), edit sheet, how it's calculated. */
const TargetsCard = ({ totals, isToday }) => {
  const [t, setT] = useState(null)
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  const [how, setHow] = useState(false)

  useEffect(() => { loadTargets().then(setT).catch(() => setError(true)) }, [])

  if (error) return <div className="glass rounded-3xl p-5 mb-8 text-sm text-mf-muted">Targets need a connection the first time.</div>
  if (!t) return <Skeleton className="h-36 mb-8" />
  if (t.off === 'pregnancy') {
    return (
      <>
        <ScreeningNotice t={t} />
        <section className="glass rounded-3xl p-5 mb-8" data-testid="targets-off">
          <p className="text-white font-semibold flex items-center gap-2"><Target size={16} className="text-mf-lime" /> Daily targets are off</p>
          <p className="text-sm text-mf-muted mt-2">You told us you are pregnant or breastfeeding, so the app doesn't set calorie or macro targets: needs change during this time and are best set with your doctor or midwife. Logging meals still works. <Link to="/settings/profile#nutrition" className="text-mf-lime underline">Profile</Link></p>
        </section>
      </>
    )
  }
  if (!t.ready) {
    return (
      <>
        <ScreeningNotice t={t} />
        <section className="glass rounded-3xl p-5 mb-8" data-testid="targets-missing">
          <p className="text-white font-semibold flex items-center gap-2"><Target size={16} className="text-mf-lime" /> Daily targets</p>
          <p className="text-sm text-mf-muted mt-2">Add your {t.missing.join(', ')} in <Link to="/settings/profile" className="text-mf-lime underline">your profile</Link> to see your targets.</p>
        </section>
      </>
    )
  }

  const hide = !!t.hide_calories
  async function onSave(e) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const num = (k) => (f.get(k) === '' || f.get(k) == null ? null : Number(f.get(k)))
    try {
      const next = await saveTargetsProfile({
        sex: f.get('sex'), activity_level: f.get('activity') || null, goal: f.get('goal') || null,
        overrides: { kcal: hide ? t.profile.overrides.kcal : num('kcal'), protein: num('protein'), carbs: num('carbs'), fat: num('fat'), fiber: num('fiber') },
      })
      setT({ ...next, offline: false })
      setOpen(false)
      toast({ title: 'Targets saved' })
    } catch (err) {
      toast({ kind: 'error', title: 'Could not save targets', text: err?.response?.status === 422 ? (err.response.data?.detail?.toString?.() || 'A value is out of range.') : 'Check your connection and try again.' })
    }
  }

  const p = t.profile
  const rows = visibleNutrients(NUTS, hide)
  // the modals sit OUTSIDE the glass card: backdrop-filter makes the card the containing block of
  // position: fixed children, which would trap the sheet inside the card
  return (
    <>
      <ScreeningNotice t={t} />
      <section className="glass rounded-3xl p-5 sm:p-6 mb-8" aria-label="Today's targets" data-testid="targets-card">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <p className="text-white font-semibold flex items-center gap-2"><Target size={16} className="text-mf-lime" /> {isToday ? "Today's targets" : 'Daily targets'}</p>
            <p className="text-xs text-mf-muted mt-1">{GOAL_LABEL[t.goal]} · activity {t.activity} · {t.set_by_you.length ? `${t.set_by_you.length} set by you` : 'calculated'}
              {t.offline && <span className="ml-2 inline-flex items-center gap-1"><CloudOff size={12} /> offline copy</span>}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => setHow(true)}><Info size={14} className="mr-1.5" /> How</Button>
            <Button variant="secondary" size="sm" onClick={() => setOpen(true)}><SlidersHorizontal size={14} className="mr-1.5" /> Edit</Button>
          </div>
        </div>
        <div className={['grid grid-cols-1 gap-3', hide ? 'sm:grid-cols-4' : 'sm:grid-cols-5'].join(' ')}>
          {rows.map(([k, label, unit]) => {
            const target = t.targets[k]
            const eaten = isToday ? (totals?.[k] ?? 0) : null
            const pr = targetProgress(eaten, target)
            return (
              <div key={k} className="rounded-2xl bg-white/[0.03] border border-white/[0.06] p-3" data-testid={`target-${k}`}>
                <div className="flex justify-between text-[11px] text-mf-muted uppercase tracking-wider">
                  <span>{label}</span>{t.set_by_you.includes(k) && <span className="normal-case tracking-normal text-mf-lime">set by you</span>}
                </div>
                <p className="text-white text-sm mt-1 tabular-nums">
                  {eaten != null && <><span className="mf-display text-2xl">{approx(eaten)}</span><span className="text-mf-muted"> / </span></>}
                  <span className={eaten != null ? 'text-mf-muted' : 'mf-display text-2xl'}>{target}</span> <span className="text-mf-muted text-xs">{unit}</span>
                </p>
                {eaten != null && <>
                  {/* neutral when over: a white bar and plain words, never red */}
                  <div className="h-1.5 mt-2 bg-white/[0.08] rounded-full overflow-hidden"><div className={['mf-fill h-full rounded-full', pr.over ? 'bg-white/60' : 'bg-mf-lime'].join(' ')} style={{ width: `${pr.pct}%` }} /></div>
                  <p className="text-[11px] text-mf-muted mt-1" data-testid={`target-${k}-label`}>{pr.label}</p>
                </>}
              </div>
            )
          })}
        </div>
        {[...t.warnings.map((w) => WARNING_TEXT[w]?.(t)), ...t.notes.map((n) => NOTE_TEXT[n]?.(t))].filter(Boolean).map((txt) => (
          <p key={txt} className="mt-3 text-xs text-white/80 flex items-start gap-1.5" data-testid="target-note"><Info size={13} className="shrink-0 mt-0.5" /> {txt}</p>
        ))}
        {hide && <p className="mt-3 text-xs text-mf-muted">Calories are hidden (Settings → Nutrition & health).</p>}
        <p className="mt-3 text-[11px] text-mf-muted" data-testid="estimate-note">{ESTIMATE_NOTE}</p>
      </section>

      <Modal open={open} onClose={() => setOpen(false)} title="Your targets" className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={onSave} className="space-y-4" data-testid="targets-form">
          <label className="block">
            <span className="text-sm text-white">Sex (for the resting-energy equation)</span>
            <select name="sex" defaultValue={p.sex} className={field}>
              {Object.entries(SEX).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="text-xs text-mf-muted">Optional. "Prefer not to say" uses the average of the male and female equations.</span>
          </label>
          <label className="block">
            <span className="text-sm text-white">Activity level</span>
            <select name="activity" defaultValue={p.activity_level ?? ''} className={field}>
              <option value="">Default: {ACTIVITY[p.suggested_activity]}</option>
              {Object.entries(ACTIVITY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="text-xs text-mf-muted">{ACTIVITY_HINT[p.activity_level || p.suggested_activity]}. It already includes your usual workouts. Choose Active or Vigorous only if your whole day is that active.</span>
          </label>
          <label className="block">
            <span className="text-sm text-white">Goal</span>
            <select name="goal" defaultValue={p.allowed_goals.includes(p.goal) ? p.goal ?? '' : ''} className={field}>
              <option value="">Suggested: {GOAL_LABEL[p.suggested_goal]}</option>
              {goalOptions(p.allowed_goals).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {p.allowed_goals.length < 3 && <span className="text-xs text-mf-muted">{p.allowed_goals.length === 1 ? 'Under 18: maintain only.' : 'BMI under 18.5: weight loss is not offered.'}</span>}
          </label>
          <fieldset>
            <legend className="text-sm text-white">Your own values (leave empty to use the calculated one)</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-2">
              {rows.map(([k, label, unit]) => (
                <label key={k} className="block">
                  <span className="text-xs text-mf-muted">{label} ({unit}) · calc. {t.calculated[k]}</span>
                  <input name={k} type="number" inputMode="numeric" min={k === 'kcal' ? 800 : 0} max={k === 'kcal' ? 6000 : 900}
                    defaultValue={p.overrides[k] ?? ''} placeholder={String(t.calculated[k])} className={field} data-testid={`override-${k}`} />
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-[11px] text-mf-muted">{ESTIMATE_NOTE}</p>
          <Button type="submit">Save targets</Button>
        </form>
      </Modal>

      <Modal open={how} onClose={() => setHow(false)} title="How we calculate" className="max-h-[90vh] overflow-y-auto">
        <div className="space-y-3 text-sm text-white/90" data-testid="targets-how">
          {!hide && <>
          <p><b>Resting needs (BMR):</b> Mifflin-St Jeor (1990): 10 × {t.weight_kg} kg + 6.25 × {t.height_cm} cm − 5 × {t.age} y {t.sex_used === 'male' ? '+ 5' : t.sex_used === 'female' ? '− 161' : '− 78 (the average of the male and female equations)'} = <b>{t.bmr} kcal</b>.
            Weight from your {t.weight_source === 'weight_log' ? 'latest Journey log' : 'profile'}.</p>
          <p><b>Daily needs:</b> BMR × {t.pal} (FAO/WHO/UNU 2004, "{t.activity}" lifestyle) = <b>{t.tdee} kcal</b>.</p>
          <p><b>Goal:</b> {t.goal === 'lose' ? `${t.deficit} kcal below daily needs (NHLBI: 500–1,000 kcal less a day; we use 500, and never go below your BMR).` : t.goal === 'gain' ? '10 % above daily needs (Iraki et al. 2019: ~10–20 %).' : 'your daily needs.'}
            {t.safe_rate_per_week && <> A steady rate is about {t.safe_rate_per_week.min_kg}–{t.safe_rate_per_week.max_kg} kg a week.</>}</p>
          </>}
          <p><b>Protein:</b> {t.goal === 'maintain' ? '1.4' : '2.0'} g per kg (ISSN 2017: 1.4–2.0 g/kg){t.protein_floor ? '; at least 1.2 g/kg from age 65 (PROT-AGE 2013)' : ''}. <b>Fat:</b> 25 % of calories (IOM range 20–35 %). <b>Carbs:</b> the rest. <b>Fibre:</b> 14 g per 1000 kcal (IOM).</p>
          {!hide && <p className="text-xs text-mf-muted">Workout calories are shown on your Journey page, separately. They are not added to this budget: your activity level already counts your usual training.</p>}
          <p className="text-xs text-mf-muted">{ESTIMATE_NOTE}</p>
        </div>
      </Modal>
    </>
  )
}

export default TargetsCard
