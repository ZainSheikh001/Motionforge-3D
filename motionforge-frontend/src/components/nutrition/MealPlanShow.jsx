import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, Info } from 'lucide-react'
import { Modal } from '../ui/Kit'
import Button from '../ui/Button'
import { Skeleton } from '../ui/DataStates'
import { loadMealPlanWeek } from '../../services/mealPlanService'
import { dayOf, WEEKDAY } from '../../utils/nutrition/mealPlan'
import PlanDay from './PlanDay'
import { localDateStr } from '../../utils/workoutPlanGenerator'

/**
 * Today's meal plan, show only (docs/nutrition_simple_2_plan.md, item 1): what to eat, nothing to do. Built on the
 * server from the user's food choices and targets, the same for the whole day (logging food never changes it), and
 * the SAME response as the week view, so today is identical in both.
 */
const MealPlanShow = () => {
  const [week, setWeek] = useState(null)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    loadMealPlanWeek().then((w) => alive && setWeek(w))
      .catch((e) => alive && setError(e?.response?.data?.detail || 'The meal plan needs a connection.'))
    return () => { alive = false }
  }, [])

  const today = week ? dayOf(week, week.today ?? localDateStr()) : null
  const hide = !!week?.hide_calories
  return (
    <section aria-label="Today's meal plan" className="mb-10" id="meal-plan" data-testid="meal-plan-section">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
        <h2 className="text-white font-semibold">Today's meal plan</h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={!week} data-testid="meal-plan-week-open"><CalendarDays size={14} className="mr-1.5" /> This week</Button>
      </div>
      {error && !week ? <div className="glass rounded-3xl p-6 text-sm text-mf-muted" data-testid="plan-error">{error}</div>
        : !week ? <Skeleton className="h-64" />
        : <>
          {week.message && <div className="glass rounded-3xl px-5 py-3 mb-3 text-sm text-white flex items-center gap-2" data-testid="plan-fallback"><Info size={15} className="text-mf-lime" /> {week.message}</div>}
          {week.unmatched_allergies?.length > 0 && <div className="glass rounded-3xl px-5 py-3 mb-3 text-sm text-white" data-testid="plan-unmatched">We couldn't check dishes for "{week.unmatched_allergies.join('", "')}", so only simple foods are suggested. Please check labels yourself.</div>}
          {week.targets_off && <div className="glass rounded-3xl px-5 py-3 mb-3 text-sm text-white" data-testid="plan-ideas">Meal ideas only: there are no targets while you're pregnant or breastfeeding.</div>}
          {today ? <PlanDay day={today} hide={hide} /> : <p className="text-sm text-mf-muted">No plan for today.</p>}
          <p className="text-[11px] text-mf-muted mt-3">Built from your food choices and today's targets; the same all day. Log what you actually eat with Log meal. Suggestions, not medical advice.</p>
        </>}
      {week && createPortal(
        <Modal open={open} onClose={() => setOpen(false)} title="This week's meal plan" className="max-h-[90vh] overflow-y-auto">
          <div className="space-y-6" data-testid="meal-plan-week">
            <p className="text-xs text-mf-muted">Every day uses your current targets{week.targets ? ` (${week.targets.protein} g protein${hide ? '' : ` · ${week.targets.kcal} kcal`})` : ''}. No meal repeats within 3 days.</p>
            {week.days.map((d) => (
              <div key={d.date}>
                <p className="text-white font-semibold mb-2">{WEEKDAY(d.date)}{d.date === week.today && <span className="ml-2 text-[11px] text-mf-lime">Today</span>}</p>
                <PlanDay day={d} hide={hide} compact />
              </div>
            ))}
          </div>
        </Modal>, document.body)}
    </section>
  )
}

export default MealPlanShow
