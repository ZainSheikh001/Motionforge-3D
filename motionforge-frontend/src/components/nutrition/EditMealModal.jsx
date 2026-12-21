import { useMemo, useState } from 'react'
import { Modal } from '../ui/Kit'
import Button from '../ui/Button'
import MealItemCard from './MealItemCard'
import { parseMealText } from '../../utils/nutrition/textParser'
import { itemFromText, recordItem } from '../../utils/nutrition/mealRecord'
import { approx, totals } from '../../utils/nutrition/nutritionMath'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'
import { editableItem } from '../../utils/nutrition/claudePhoto'

const MEAL_TYPES = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snack']]

/** Edit a saved meal: dish, grams, size, pieces, oil; add foods by typing; remove items.
 *  Saves through the outbox (works offline); the day's totals update at once. */
const EditMealModal = ({ meal, onClose, onSave }) => {
  const { hideCalories } = useNutritionPrefs()
  const [items, setItems] = useState(() => meal.items.map((it) => editableItem({ ...it, base_grams: it.grams / (it.size_factor || 1) })))
  const [mealType, setMealType] = useState(meal.meal_type === 'meal' ? 'lunch' : meal.meal_type)
  const [add, setAdd] = useState('')
  const [saving, setSaving] = useState(false)
  const parsed = useMemo(() => parseMealText(add), [add])
  const sum = totals(items)

  async function save() {
    if (!items.length) return
    setSaving(true)
    await onSave({ meal_type: mealType, items: items.filter((it) => it.grams > 0).map(recordItem) })
    setSaving(false)
  }

  return (
    <Modal open onClose={onClose} title="Edit meal">
      <div className="space-y-3 max-h-[70vh] overflow-y-auto pr-1" data-testid="edit-meal">
        <div className="flex flex-wrap gap-2">
          {MEAL_TYPES.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setMealType(k)}
              className={['h-8 px-3 rounded-full text-xs font-semibold border mf-focus', mealType === k ? 'border-mf-lime text-mf-lime' : 'border-white/10 text-mf-muted'].join(' ')}>{l}</button>
          ))}
        </div>
        {items.map((it, k) => (
          <MealItemCard key={`${it.food_id}-${k}`} item={it}
            onChange={(n) => setItems(items.map((x, i) => (i === k ? { ...n, portion_source: n.portion_source === 'text' ? 'text' : n.portion_source } : x)))}
            onRemove={() => setItems(items.filter((_, i) => i !== k))} />
        ))}
        <div className="glass rounded-3xl p-4">
          <label htmlFor="edit-add" className="text-sm text-white">Add food</label>
          <div className="flex gap-2 mt-2">
            <input id="edit-add" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="e.g. 1 roti" data-testid="edit-add"
              className="flex-1 h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime/50" />
            <Button size="sm" variant="secondary" disabled={!parsed.items.length}
              onClick={() => { setItems([...items, ...parsed.items.map(itemFromText)]); setAdd('') }}>Add</Button>
          </div>
          {parsed.unmatched.length > 0 && <p className="mt-2 text-xs text-mf-danger">Not recognised: {parsed.unmatched.join(', ')}</p>}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-white"><span className="mf-display text-3xl">{hideCalories ? `${approx(sum.protein, 'g')} protein` : approx(sum.kcal, 'kcal')}</span></p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!items.length}>Save changes</Button>
        </div>
      </div>
    </Modal>
  )
}

export default EditMealModal
