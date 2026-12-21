import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Plus, Trash2, CloudOff, Pencil, LineChart } from 'lucide-react'
import EditMealModal from '../../components/nutrition/EditMealModal'
import TargetsCard from '../../components/nutrition/TargetsCard'
import HabitXpCard from '../../components/nutrition/HabitXpCard'
import MealPlanSection from '../../components/nutrition/MealPlanSection'
import { usePreferences } from '../../services/preferencesService'
import { isEnabled } from '../../utils/features'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'
import { visibleNutrients } from '../../utils/nutrition/targetDisplay'
import { SectionLabel } from '../../components/ui/Kit'
import Button from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/DataStates'
import { foodById } from '../../utils/nutrition/catalog'
import { itemName } from '../../utils/nutrition/claudePhoto'
import { approx } from '../../utils/nutrition/nutritionMath'
import { localDateStr } from '../../utils/workoutPlanGenerator'
import { deleteMeal, editMeal, loadDay, loadHistory, onMealsChanged } from '../../services/mealService'
import { toast } from '../../store/toastStore'

const shift = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return localDateStr(x) }
const nice = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const NUTS = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['fiber', 'Fibre', 'g']]
const TYPE = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack', meal: 'Meal' }
const MODE = { photo: 'photo', photo_text: 'photo + text', text: 'text' }

/** Daily summary (kcal, protein, carbs, fat, fibre), today's meal plan (Workout + Nutrition users), the day's meals and
 *  history. Portion settings (plate / coin) live in Log meal → photo, where they are used. */
const NutritionPage = () => {
  const today = localDateStr()
  const { hideCalories } = useNutritionPrefs()
  const layer = usePreferences()                       // the meal plan section for Workout + Nutrition users
  const [date, setDate] = useState(today)
  const [day, setDay] = useState(null)
  const [history, setHistory] = useState(null)
  const [editing, setEditing] = useState(null)

  const refresh = useCallback(async () => {
    setDay(await loadDay(date))
    loadHistory(shift(today, -13), today).then(setHistory).catch(() => setHistory(null))
  }, [date, today])

  useEffect(() => { setDay(null); refresh() }, [refresh])
  useEffect(() => onMealsChanged(refresh), [refresh])

  async function remove(m) {
    if (!m.id) return
    if (!window.confirm('Delete this meal?')) return
    try { await deleteMeal(m.id); toast({ title: 'Meal deleted' }) } catch { toast({ kind: 'error', title: 'Could not delete', text: 'Check your connection and try again.' }) }
  }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto pb-16">
        <div className="pt-8 pb-5 md:pt-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel>Nutrition</SectionLabel>
            <h1 className="mf-display text-white text-5xl sm:text-6xl mt-2">Food log</h1>
          </div>
          <div className="flex gap-2">
            {isEnabled('journey') && <Link to="/journey"><Button variant="secondary" size="sm"><LineChart size={14} className="mr-1.5" /> Journey</Button></Link>}
            <Link to="/nutrition/log"><Button size="sm"><Plus size={15} className="mr-1" /> Log meal</Button></Link>
          </div>
        </div>

        <div className="flex items-center gap-3 mb-4">
          <button type="button" aria-label="Previous day" onClick={() => setDate(shift(date, -1))} className="w-9 h-9 rounded-full glass flex items-center justify-center text-white mf-focus"><ChevronLeft size={16} /></button>
          <p className="text-white font-semibold min-w-[10rem] text-center">{date === today ? 'Today' : nice(date)}</p>
          <button type="button" aria-label="Next day" disabled={date >= today} onClick={() => setDate(shift(date, 1))} className="w-9 h-9 rounded-full glass flex items-center justify-center text-white disabled:opacity-30 mf-focus"><ChevronRight size={16} /></button>
          {day?.offline && <span className="text-xs text-mf-muted flex items-center gap-1"><CloudOff size={13} /> offline: your last synced meals + this device's changes</span>}
        </div>

        <section className={['grid grid-cols-2 gap-3 mb-8', hideCalories ? 'sm:grid-cols-4' : 'sm:grid-cols-5'].join(' ')} aria-label="Daily totals" data-testid="daily-totals">
          {visibleNutrients(NUTS, hideCalories).map(([k, label, unit]) => (
            <div key={k} className={['rounded-3xl p-5', k === 'kcal' ? 'glass-lime col-span-2 sm:col-span-1' : 'glass'].join(' ')}>
              <p className="text-[11px] text-mf-muted uppercase tracking-wider">{label}</p>
              {day ? <p className="mf-display text-white text-4xl mt-1">{approx(day.totals[k] ?? 0)}<span className="text-base text-mf-muted ml-1">{unit}</span></p> : <Skeleton className="h-10 mt-2" />}
            </div>
          ))}
        </section>

        {isEnabled('journey') && <TargetsCard totals={day?.totals} isToday={date === today} />}

        {isEnabled('mealPlans') && layer.nutrition_enabled && date === today && <MealPlanSection />}

        <section aria-label="Meals" className="mb-10">
          <h2 className="text-white font-semibold mb-3">Meals</h2>
          {!day ? <Skeleton className="h-24" /> : day.meals.length === 0 ? (
            <div className="glass rounded-3xl p-6 text-mf-muted text-sm">No meals logged {date === today ? 'today' : 'on this day'}. <Link to="/nutrition/log" className="text-mf-lime underline">Log a meal</Link></div>
          ) : (
            <div className="space-y-3">
              {day.meals.map((m) => (
                <div key={m.client_meal_id} className="glass rounded-3xl p-5" data-testid="meal-row">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-white font-semibold">{TYPE[m.meal_type] || 'Meal'} <span className="text-xs text-mf-muted font-normal">· {new Date(m.eaten_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} · {MODE[m.mode]}</span>
                        {m.syncing && <span className="ml-2 text-[11px] text-mf-muted border border-white/15 rounded-full px-2 py-0.5">{m.status === 'failed' ? 'not saved' : 'syncing'}</span>}</p>
                      <p className="text-sm text-mf-muted mt-1">{m.items.map((it) => `${itemName(it, foodById)}${it.pieces ? ` × ${it.pieces}` : ''} (${Math.round(it.grams)} g)`).join(', ')}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {hideCalories
                        ? <p className="mf-display text-white text-2xl">{approx(m.totals.protein)}<span className="text-sm text-mf-muted ml-1">g protein</span></p>
                        : <p className="mf-display text-mf-lime text-3xl">{approx(m.totals.kcal)}<span className="text-sm text-mf-muted ml-1">kcal</span></p>}
                      <button type="button" aria-label="Edit meal" data-testid="edit-meal-btn" onClick={() => setEditing(m)} className="w-9 h-9 rounded-full border border-white/10 text-mf-muted hover:text-white flex items-center justify-center mf-focus"><Pencil size={15} /></button>
                      {m.id && <button type="button" aria-label="Delete meal" onClick={() => remove(m)} className="w-9 h-9 rounded-full border border-white/10 text-mf-muted hover:text-mf-danger flex items-center justify-center mf-focus"><Trash2 size={15} /></button>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {isEnabled('nutritionLayer') && <HabitXpCard className="mb-8" />}

        <section aria-label="History">
          <h2 className="text-white font-semibold mb-3">Last 14 days</h2>
          {history == null ? <p className="text-sm text-mf-muted">History needs a connection.</p> : history.length === 0 ? <p className="text-sm text-mf-muted">No meals yet.</p> : (
            <div className="glass rounded-3xl divide-y divide-white/[0.06]" data-testid="history">
              {history.map((d) => (
                <button key={d.date} type="button" onClick={() => setDate(d.date)} className="w-full flex items-center justify-between px-5 py-3 text-left hover:bg-white/[0.03] mf-focus">
                  <span className="text-white text-sm">{d.date === today ? 'Today' : nice(d.date)} <span className="text-mf-muted text-xs">· {d.meal_count} {d.meal_count === 1 ? 'meal' : 'meals'}</span></span>
                  <span className="text-sm text-mf-muted tabular-nums">{hideCalories ? '' : `${approx(d.totals.kcal, 'kcal')} · `}P {approx(d.totals.protein, 'g')}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {editing && (
          <EditMealModal meal={editing} onClose={() => setEditing(null)} onSave={async (data) => {
            const res = await editMeal(editing, data)
            setEditing(null)
            toast(res.synced ? { title: 'Meal updated' } : { title: 'Edit saved on this device', text: 'It will sync when you are back online.' })
            refresh()
          }} />
        )}

      </main>
    </div>
  )
}

export default NutritionPage
