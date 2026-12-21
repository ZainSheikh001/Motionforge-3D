import { useState } from 'react'
import { Ruler } from 'lucide-react'
import Button from '../ui/Button'
import { COINS, coinById } from '../../utils/nutrition/catalog'
import { saveSettings } from '../../services/mealService'
import { toast } from '../../store/toastStore'

/**
 * The photo step's size ruler: a photo can't tell grams by itself, so it measures the food against something of known
 * size — your plate (default 26 cm across) or a Pakistani coin placed next to the food. Shown where it is used (Log meal
 * → photo), not on the Food log page.
 */
const PortionRuler = ({ settings, onSaved }) => {
  const [open, setOpen] = useState(false)
  const coin = coinById(settings.coin_id)

  async function submit(e) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try {
      onSaved(await saveSettings({ plate_diameter_cm: Number(f.get('plate')), coin_id: f.get('coin') || null }))
      setOpen(false)
      toast({ title: 'Saved', text: 'Analyse the photo again to use the new size.' })
    } catch { toast({ kind: 'error', title: 'Could not save', text: 'Check your connection and try again.' }) }
  }

  return (
    <div className="mt-4 rounded-2xl border border-white/10 px-4 py-3" data-testid="portion-ruler">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-mf-muted flex items-center gap-2">
          <Ruler size={14} className="text-mf-lime" />
          Size ruler: your {settings.plate_diameter_cm} cm plate{coin ? ` or a ${coin.label} coin` : ''}. Used to turn the photo into grams.
        </p>
        <button type="button" onClick={() => setOpen(!open)} className="text-xs text-mf-lime underline mf-focus" data-testid="portion-ruler-change">{open ? 'Close' : 'Change'}</button>
      </div>
      {open && (
        <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-[auto_1fr_auto] items-end">
          <label className="block">
            <span className="text-xs text-white">Plate across (cm)</span>
            <input name="plate" type="number" min="10" max="45" step="0.5" defaultValue={settings.plate_diameter_cm}
              className="mt-1 block w-28 h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white" />
          </label>
          <label className="block">
            <span className="text-xs text-white">Coin next to the food (optional)</span>
            <select name="coin" defaultValue={settings.coin_id ?? ''} className="mt-1 block w-full h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white">
              <option value="">None (plate only)</option>
              {COINS.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.diameter_mm} mm)</option>)}
            </select>
          </label>
          <Button type="submit" size="sm">Save</Button>
          <p className="text-[11px] text-mf-muted sm:col-span-3">Measure across the plate you usually eat from. A coin, placed flat next to the food, is more exact (diameters: State Bank of Pakistan). Without either, typical servings are used.</p>
        </form>
      )}
    </div>
  )
}

export default PortionRuler
