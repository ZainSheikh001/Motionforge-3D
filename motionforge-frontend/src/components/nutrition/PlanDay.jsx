import { SLOT_LABEL, itemText } from '../../utils/nutrition/mealPlan'

const Numbers = ({ n, hide }) => (
  <span className="tabular-nums">{Math.round(n?.protein ?? 0)} g protein{!hide && <> · {Math.round(n?.kcal ?? 0)} kcal</>}</span>
)

/** One day: its 4 meals (name, items, protein, kcal) and the day's total. Nothing to press. */
const PlanDay = ({ day, hide, compact = false }) => (
  <div className="space-y-2" data-testid={`plan-day-${day.date}`}>
    {day.slots.map((s) => (
      <div key={s.slot} className={['rounded-2xl', compact ? 'px-3 py-2 bg-white/[0.03] border border-white/[0.06]' : 'glass p-4'].join(' ')} data-testid={`plan-slot-${s.slot}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-mf-muted">{SLOT_LABEL[s.slot]}{s.lighter_option ? ' · lighter option' : ''}{s.repeat ? ' · repeated: few meals fit your food choices' : ''}</p>
            {s.name ? <>
              <p className="text-white font-semibold mt-0.5">{s.name}</p>
              <p className="text-xs text-mf-muted mt-0.5">{s.items.map(itemText).join(' · ')}</p>
            </> : <p className="text-sm text-mf-muted mt-0.5">Nothing fits your food choices for this meal.</p>}
          </div>
          {s.name && <p className="text-sm text-white"><Numbers n={s.nutrients} hide={hide} /></p>}
        </div>
      </div>
    ))}
    <p className="text-sm text-white px-1" data-testid="plan-day-total">Day total: <Numbers n={day.total} hide={hide} /></p>
  </div>
)

export default PlanDay
