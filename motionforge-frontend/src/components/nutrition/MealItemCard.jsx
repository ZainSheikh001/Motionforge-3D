import { useState } from 'react'
import { Minus, Plus, Trash2, Camera, Keyboard, PenLine, AlertTriangle } from 'lucide-react'
import { NUTRITION } from '../../utils/constants'
import { allFoods, foodById, foodForClass, isCountable, oilFactors, defaultServing } from '../../utils/nutrition/catalog'
import { approx } from '../../utils/nutrition/nutritionMath'
import { withNutrients } from '../../utils/nutrition/mealRecord'
import { changeFood, resize } from '../../utils/nutrition/photoItems'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'

const SIZES = [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]
const SOURCE_LABEL = {
  coin: 'portion from the coin', plate: 'portion from the plate', default_serving: 'typical serving',
  pieces: 'counted pieces', text: 'as typed', user: 'edited', ai: "Claude's estimate",
}
const SourceIcon = ({ s }) => (s === 'photo' ? <Camera size={12} /> : s === 'text' ? <Keyboard size={12} /> : <PenLine size={12} />)
const chip = (on) => ['h-8 px-3 rounded-full text-xs font-semibold border transition-colors mf-focus',
  on ? 'bg-mf-lime text-black border-mf-lime' : 'border-white/15 text-mf-muted hover:text-white hover:border-white/30'].join(' ')

/** One food of a meal: name (top-3 choice for photo items), size, oil, grams, pieces, nutrients (≈). */
const MealItemCard = ({ item, onChange, onRemove }) => {
  const { hideCalories } = useNutritionPrefs()
  const food = foodById(item.food_id)
  const ai = !!item.ai_per100                                  // Claude's own food + numbers (any food, migration 025)
  const name = item.custom_name || food?.name
  const [picking, setPicking] = useState(item.name_source === 'photo' && (item.confidence ?? 1) < NUTRITION.CLASSIFIER.LOW_CONFIDENCE)
  const [query, setQuery] = useState('')
  if (!food && !ai) return null
  const oil = !ai && food ? oilFactors(food) : null
  const sizeKey = Object.entries(NUTRITION.SIZE_FACTORS).find(([, f]) => Math.abs(f - (item.size_factor ?? 1)) < 1e-6)?.[0] ?? 'normal'
  const top = item.top || []
  const matches = query.trim().length >= 2
    ? allFoods().filter((f) => f.name.toLowerCase().includes(query.toLowerCase()) || (f.aliases || []).some((a) => a.includes(query.toLowerCase()))).slice(0, 8)
    : []
  const setGrams = (g) => onChange(withNutrients({ ...item, grams: Math.max(1, Math.min(5000, g)), base_grams: Math.max(1, g) / (item.size_factor || 1), portion_source: ai ? 'ai' : 'user' }))
  const setPieces = (n) => {
    const p = Math.max(1, Math.min(50, n))
    // Claude's items keep Claude's weight per piece; table foods use the table's serving
    const g = ((ai || !food ? null : defaultServing(food)?.grams) ?? item.grams / (item.pieces || 1)) * p
    onChange(withNutrients({ ...item, pieces: p, base_grams: g, grams: Math.round(g * (item.size_factor || 1) * 10) / 10 }))
  }

  return (
    <div className="glass rounded-3xl p-4 sm:p-5" data-testid="meal-item">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-white font-semibold text-lg leading-tight">
            {name}{item.pieces ? <span className="text-mf-muted"> × {item.pieces}</span> : null}
          </p>
          <p className="text-xs text-mf-muted mt-1 flex items-center gap-1.5 flex-wrap">
            <SourceIcon s={item.name_source} />
            {item.name_source === 'photo' ? `photo${item.confidence != null ? ` · ${Math.round(item.confidence * 100)} % sure` : ''}` : item.name_source === 'text' ? 'typed' : 'chosen by you'}
            <span>· {SOURCE_LABEL[item.portion_source] || item.portion_source}</span>
            {!ai && food?.is_proxy && <span className="text-mf-muted">· estimate from a similar food</span>}
          </p>
        </div>
        <div className="text-right shrink-0">
          {hideCalories ? <>
            <p className="mf-display text-white text-3xl leading-none" data-testid="item-protein">{approx(item.protein)}</p>
            <p className="text-[11px] text-mf-muted uppercase tracking-wider">g protein</p>
          </> : <>
            <p className="mf-display text-mf-lime text-3xl leading-none" data-testid="item-kcal">{approx(item.kcal)}</p>
            <p className="text-[11px] text-mf-muted uppercase tracking-wider">kcal</p>
          </>}
        </div>
      </div>

      {item.ask && (
        <div className="mt-3 rounded-2xl border border-mf-lime/40 bg-mf-lime/[0.06] p-3" data-testid="ask-pair">
          <p className="text-sm text-white font-semibold">{item.ask.label}</p>
          <p className="text-xs text-mf-muted mt-0.5">They look alike in photos. One tap:</p>
          <div className="flex gap-2 mt-2">
            {item.ask.options.map((cls) => {
              const f = foodForClass(cls)
              return f ? (
                <button key={cls} type="button" className={chip(f.id === item.food_id)}
                  onClick={() => onChange({ ...changeFood(item, f.id), ask: null, asked: item.ask.label })}>{f.name}</button>
              ) : null
            })}
          </div>
        </div>
      )}

      {!item.ask && (
        <div className="mt-3">
          <button type="button" className="text-xs text-mf-muted hover:text-white mf-focus rounded" onClick={() => setPicking((v) => !v)}>
            {picking ? 'Hide choices' : top.length ? 'Not right? Choose the dish' : 'Change dish'}
          </button>
          {picking && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap gap-2">
                {top.map((t) => {
                  const f = foodForClass(t.cls)
                  if (!f) return null
                  return (
                    <button key={t.cls} type="button" className={chip(f.id === item.food_id)} onClick={() => onChange(changeFood(item, f.id))}>
                      {f.name} <span className="opacity-70">{Math.round(t.p * 100)}%</span>
                    </button>
                  )
                })}
              </div>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Something else? Search foods"
                className="w-full h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime/50" />
              {matches.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {matches.map((f) => <button key={f.id} type="button" className={chip(false)} onClick={() => { onChange(changeFood(item, f.id)); setQuery('') }}>{f.name}</button>)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] text-mf-muted uppercase tracking-wider mb-1.5">Size</p>
          <div className="flex gap-2">
            {SIZES.map(([k, label]) => (
              <button key={k} type="button" className={chip(sizeKey === k)} onClick={() => onChange(resize(item, NUTRITION.SIZE_FACTORS[k]))}>{label}</button>
            ))}
          </div>
        </div>
        {oil ? (
          <div>
            <p className="text-[11px] text-mf-muted uppercase tracking-wider mb-1.5">Oil</p>
            <div className="flex gap-2">
              {NUTRITION.OIL_LEVELS.map((lv) => (
                <button key={lv} type="button" className={chip((item.oil_level || 'normal') === lv)}
                  onClick={() => onChange(withNutrients({ ...item, oil_level: lv === 'normal' ? null : lv }))}>
                  {lv === 'less' ? 'Less' : lv === 'more' ? 'More' : 'Normal'}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        {(ai ? item.pieces != null : isCountable(food)) ? (
          <div>
            <p className="text-[11px] text-mf-muted uppercase tracking-wider mb-1.5">Pieces</p>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="One fewer" className="w-8 h-8 rounded-full border border-white/15 text-white flex items-center justify-center mf-focus" onClick={() => setPieces((item.pieces || 1) - 1)}><Minus size={14} /></button>
              <span className="w-8 text-center text-white font-semibold tabular-nums">{item.pieces || 1}</span>
              <button type="button" aria-label="One more" className="w-8 h-8 rounded-full border border-white/15 text-white flex items-center justify-center mf-focus" onClick={() => setPieces((item.pieces || 1) + 1)}><Plus size={14} /></button>
            </div>
          </div>
        ) : null}
        <label className="block">
          <span className="text-[11px] text-mf-muted uppercase tracking-wider">Grams</span>
          <input type="number" inputMode="decimal" min="1" max="5000" value={Math.round(item.grams)} data-testid="item-grams"
            onChange={(e) => { const g = Number(e.target.value); if (g > 0) setGrams(g) }}
            className="mt-1.5 block w-28 h-10 rounded-full bg-white/[0.04] border border-white/10 px-4 text-white tabular-nums focus:outline-none focus:border-mf-lime/50" />
        </label>
        <p className="text-xs text-mf-muted pb-2.5 tabular-nums">
          P {approx(item.protein, 'g')} · C {approx(item.carbs, 'g')} · F {approx(item.fat, 'g')} · Fibre {item.fiber == null ? '—' : approx(item.fiber, 'g')}
        </p>
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`}
          className="ml-auto w-9 h-9 rounded-full border border-white/10 text-mf-muted hover:text-mf-danger hover:border-mf-danger/40 flex items-center justify-center mf-focus">
          <Trash2 size={15} />
        </button>
      </div>
      {!ai && food?.uncertain?.length > 0 && (
        <p className="mt-3 text-[11px] text-mf-muted flex items-center gap-1.5"><AlertTriangle size={12} /> {food.uncertain.join(', ')} for this food {food.uncertain.length > 1 ? 'are' : 'is'} uncertain (published recipes, not a lab analysis).</p>
      )}
    </div>
  )
}

export default MealItemCard
