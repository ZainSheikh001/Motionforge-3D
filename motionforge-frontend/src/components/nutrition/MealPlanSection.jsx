import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Utensils, Shuffle, Check, Sparkles, Info, EyeOff } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Modal } from '../ui/Kit'
import Button from '../ui/Button'
import { Skeleton } from '../ui/DataStates'
import { loadMealPlan, swapOptions, chooseMeal, hideMeal, whatShouldIEat, logPlanned } from '../../services/mealPlanService'
import { SLOT_LABEL, itemText, dayNumbers, notesFor } from '../../utils/nutrition/mealPlan'
import { toast } from '../../store/toastStore'
import { onMealsChanged } from '../../services/mealService'
import { isEnabled } from '../../utils/features'
import MealPlanShow from './MealPlanShow'

const CUISINE = { south_asian: 'South Asian', global_basics: 'Global basics', middle_eastern: 'Middle Eastern', east_asian: 'East Asian', mediterranean: 'Mediterranean', west_african: 'West African', latin_american: 'Latin American' }
const DIET = { halal: 'Halal', vegetarian: 'Vegetarian', no_beef: 'No beef', no_pork: 'No pork' }

const Numbers = ({ n, hide }) => (
  <span className="tabular-nums">{Math.round(n?.protein ?? 0)} g protein{!hide && <> · {Math.round(n?.kcal ?? 0)} kcal</>}</span>
)

/** A sheet portalled to <body> (page containers would trap a fixed sheet). */
const Sheet = ({ open, onClose, title, children }) => createPortal(<Modal open={open} onClose={onClose} title={title} className="max-h-[90vh] overflow-y-auto">{children}</Modal>, document.body)

/** Today's meal plan (Checkpoint 6c), shown as a section of the Nutrition page for Workout + Nutrition users.
 *  Built only from the user's own food choices (onboarding / Set up nutrition). Swap, Log this, I ate something else. */
const InteractiveMealPlan = () => {
  const navigate = useNavigate()
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState(null)
  const [swap, setSwap] = useState(null)          // { slot, current, options }
  const [next, setNext] = useState(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => loadMealPlan().then((p) => { setPlan(p); setError(null) })
    .catch((e) => setError(e?.response?.data?.detail || 'The meal plan needs a connection.')), [])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => onMealsChanged(() => { refresh() }), [refresh])   // a meal logged / edited / deleted below

  async function openSwap(slot) {
    try { setSwap(await swapOptions(slot)) } catch (e) { toast({ kind: 'error', title: 'Could not load options', text: e?.response?.data?.detail }) }
  }
  async function pick(slot, templateId) {
    setBusy(true)
    try { setPlan(await chooseMeal(slot, templateId)); setSwap(null); setNext(null); toast({ title: 'Plan updated', text: 'The rest of today adjusts around it.' }) }
    catch (e) { toast({ kind: 'error', title: 'Could not update', text: e?.response?.data?.detail }) }
    setBusy(false)
  }
  async function dontSuggest(templateId) {
    setBusy(true)
    try { setPlan(await hideMeal(templateId)); setSwap(null); toast({ title: "We won't suggest that again" }) } catch { toast({ kind: 'error', title: 'Could not save' }) }
    setBusy(false)
  }
  async function logIt(slot, entry) {
    setBusy(true)
    const r = await logPlanned(slot, entry)
    toast(r.synced ? { title: `${SLOT_LABEL[slot]} logged` } : { title: 'Saved on this device', text: 'It will sync when you are back online.' })
    await refresh()
    setBusy(false)
  }
  async function openNext() {
    try { setNext(await whatShouldIEat()) } catch { toast({ kind: 'error', title: 'Could not suggest a meal' }) }
  }

  const head = (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
      <h2 className="text-white font-semibold">Today's meal plan</h2>
      <Button size="sm" variant="secondary" onClick={openNext} disabled={!plan} data-testid="what-should-i-eat"><Sparkles size={14} className="mr-1.5" /> What should I eat?</Button>
    </div>
  )
  if (error && !plan) return <section className="mb-10" id="meal-plan">{head}<div className="glass rounded-3xl p-6 text-sm text-mf-muted" data-testid="plan-error">{error}</div></section>
  if (!plan) return <section className="mb-10" id="meal-plan">{head}<Skeleton className="h-64" /></section>
  const hide = plan.hide_calories
  const nums = dayNumbers(plan)

  return (
    <section aria-label="Today's meal plan" className="mb-10" id="meal-plan" data-testid="meal-plan-section">
        {head}
        <p className="text-xs text-mf-muted mb-4" data-testid="plan-choices">
          From your choices: {plan.choices.cuisines.length ? plan.choices.cuisines.map((c) => CUISINE[c] ?? c).join(', ') : 'no cuisine chosen'}{!plan.choices.cuisines.includes('global_basics') && ' (+ Global basics)'}
          {plan.choices.diet_rules.length > 0 && <> · {plan.choices.diet_rules.map((d) => DIET[d]).join(', ')}</>}
          {plan.choices.allergies.length > 0 && <> · avoiding {plan.choices.allergies.join(', ')}</>}
          {' · '}<Link to="/nutrition/setup" className="text-mf-lime underline">change</Link>
        </p>
        {plan.message && <div className="glass rounded-3xl px-5 py-3 mb-4 text-sm text-white flex items-center gap-2" data-testid="plan-fallback"><Info size={15} className="text-mf-lime" /> {plan.message}</div>}
        {plan.unmatched_allergies?.length > 0 && <div className="glass rounded-3xl px-5 py-3 mb-4 text-sm text-white" data-testid="plan-unmatched">We couldn't check dishes for "{plan.unmatched_allergies.join('", "')}", so only simple foods are suggested. Please check labels yourself.</div>}
        {plan.targets_off && <div className="glass rounded-3xl px-5 py-3 mb-4 text-sm text-white" data-testid="plan-ideas">Meal ideas only: there are no targets while you're pregnant or breastfeeding.</div>}
        {hide && <p className="text-xs text-mf-muted mb-4 flex items-center gap-1.5" data-testid="plan-hidden-kcal"><EyeOff size={13} /> Calories are hidden: showing protein and meals.</p>}

        {plan.targets && (
          <div className="glass rounded-3xl px-5 py-4 mb-6 text-sm text-white flex flex-wrap gap-x-6 gap-y-1" data-testid="plan-day">
            <span>Logged so far: <Numbers n={{ kcal: nums.eatenKcal, protein: nums.eatenProtein }} hide={hide} /></span>
            <span className="text-mf-muted">Planned for the rest of today: <Numbers n={{ kcal: nums.plannedKcal, protein: nums.plannedProtein }} hide={hide} /></span>
            <span className="text-mf-muted">Today's target: {plan.targets.protein} g protein{!hide && <> · {plan.targets.kcal} kcal</>}</span>
          </div>
        )}

        <div className="space-y-3">
          {plan.slots.map((s) => (
            <section key={s.slot} className={['rounded-3xl p-5', s.status === 'eaten' ? 'bg-white/[0.03] border border-white/[0.06]' : 'glass'].join(' ')} data-testid={`plan-slot-${s.slot}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-wider text-mf-muted">{SLOT_LABEL[s.slot]}{s.status === 'chosen' ? ' · your pick' : ''}{s.lighter_option ? ' · a lighter option (nothing else fits your choices)' : ''}</p>
                  {s.status === 'eaten' ? (
                    <p className="text-white font-semibold mt-1 flex items-center gap-1.5"><Check size={15} className="text-mf-lime" /> Logged</p>
                  ) : s.status === 'none' ? (
                    <p className="text-sm text-mf-muted mt-1">Nothing fits your choices for this meal.</p>
                  ) : <>
                    <p className="text-white font-semibold mt-1">{s.name}</p>
                    <p className="text-sm text-mf-muted mt-0.5">{s.items.map(itemText).join(' · ')}</p>
                    {notesFor(s).map((n) => <p key={n} className="text-[11px] text-mf-muted mt-1" data-testid="food-note">{n}</p>)}
                  </>}
                </div>
                <p className="text-sm text-white"><Numbers n={s.nutrients} hide={hide} /></p>
              </div>
              {s.status !== 'eaten' && s.status !== 'none' && (
                <div className="flex flex-wrap gap-2 mt-4">
                  <Button size="sm" onClick={() => logIt(s.slot, s)} disabled={busy}><Utensils size={13} className="mr-1.5" /> Log this</Button>
                  <Button size="sm" variant="secondary" onClick={() => openSwap(s.slot)} disabled={busy}><Shuffle size={13} className="mr-1.5" /> Swap</Button>
                  <Button size="sm" variant="ghost" onClick={() => navigate(`/nutrition/log?slot=${s.slot}`)} disabled={busy}>I ate something else</Button>
                </div>
              )}
            </section>
          ))}
        </div>
        <p className="text-[11px] text-mf-muted mt-4">Meals come from the app's meal list, built from its food table. Portions adjust to your targets ({Object.entries(plan.split).map(([k, v]) => `${SLOT_LABEL[k].toLowerCase()} ${Math.round(v * 100)} %`).join(', ')} of the day). Suggestions, not medical advice.</p>

        <Sheet open={!!swap} onClose={() => setSwap(null)} title={swap ? `Swap ${SLOT_LABEL[swap.slot].toLowerCase()}` : ''}>
          {swap && <div className="space-y-3" data-testid="swap-sheet">
            <p className="text-xs text-mf-muted">Now: {swap.current.name}</p>
            {swap.options.map((o) => (
              <div key={o.template_id} className="rounded-2xl border border-white/10 p-4" data-testid="swap-option">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0"><p className="text-white font-semibold">{o.name}</p><p className="text-xs text-mf-muted mt-0.5">{o.items.map(itemText).join(' · ')}</p></div>
                  <div className="flex flex-wrap gap-1">{o.labels.map((l) => <span key={l} className="text-[11px] px-2 py-0.5 rounded-full border border-white/15 text-white">{l}</span>)}</div>
                </div>
                <p className="text-xs text-mf-muted mt-2"><Numbers n={o.nutrients} hide={swap.hide_calories} /></p>
                <div className="flex gap-2 mt-3">
                  <Button size="sm" onClick={() => pick(swap.slot, o.template_id)} disabled={busy}>Choose</Button>
                  <Button size="sm" variant="ghost" onClick={() => dontSuggest(o.template_id)} disabled={busy}>Don't suggest again</Button>
                </div>
              </div>
            ))}
            {swap.options.length === 0 && <p className="text-sm text-mf-muted">No other meals fit your choices for this slot.</p>}
          </div>}
        </Sheet>

        <Sheet open={!!next} onClose={() => setNext(null)} title="What should I eat?">
          {next && <div className="space-y-3" data-testid="next-sheet">
            {!next.slot ? <p className="text-sm text-white">{next.message}</p> : <>
              <p className="text-xs text-mf-muted">For {SLOT_LABEL[next.slot].toLowerCase()}, fitting what's left of today{next.left && <> ({Math.round(next.left.protein)} g protein{!next.hide_calories && <> · {Math.round(next.left.kcal)} kcal</>} left)</>}:</p>
              {[next.current, ...next.options].map((o, i) => (
                <div key={o.template_id} className={['rounded-2xl p-4', i === 0 ? 'glass-lime' : 'border border-white/10'].join(' ')}>
                  <p className="text-white font-semibold">{o.name}{i === 0 && <span className="text-[11px] text-white/70 font-normal"> · best fit</span>}</p>
                  <p className="text-xs text-white/70 mt-0.5">{o.items.map(itemText).join(' · ')}</p>
                  <p className="text-xs text-white/70 mt-1"><Numbers n={o.nutrients} hide={next.hide_calories} /></p>
                  {i > 0 && <Button size="sm" className="mt-2" onClick={() => pick(next.slot, o.template_id)} disabled={busy}>Choose this</Button>}
                </div>
              ))}
            </>}
          </div>}
        </Sheet>
    </section>
  )
}

/** The section on the Nutrition page: show-only (today + This week) unless the `mealPlanActions` flag brings back the
 *  interactive 6c version (Log this, Swap, I ate something else, What should I eat?). */
const MealPlanSection = () => (isEnabled('mealPlanActions') ? <InteractiveMealPlan /> : <MealPlanShow />)

export default MealPlanSection
