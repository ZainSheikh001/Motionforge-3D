import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Camera, ImagePlus, Loader2, ShieldCheck, Info } from 'lucide-react'
import { SectionLabel, Tabs } from '../../components/ui/Kit'
import Button from '../../components/ui/Button'
import ProgressBar from '../../components/ui/ProgressBar'
import MealItemCard from '../../components/nutrition/MealItemCard'
import PortionRuler from '../../components/nutrition/PortionRuler'
import useFoodRecognition from '../../hooks/useFoodRecognition'
import { buildPhotoItems } from '../../utils/nutrition/photoItems'
import { cmPerPixelFromPlate } from '../../utils/nutrition/plateDetect'
import { parseMealText } from '../../utils/nutrition/textParser'
import { buildMealRecord, combinePhotoAndText, feedbackEvent, itemFromText, shareOf, looksShared, MEAL_SHARES } from '../../utils/nutrition/mealRecord'
import { foodById } from '../../utils/nutrition/catalog'
import { approx, totals } from '../../utils/nutrition/nutritionMath'
import { NUTRITION } from '../../utils/constants'
import { loadSettings, logFeedback, saveMeal } from '../../services/mealService'
import { toast } from '../../store/toastStore'
import { isEnabled } from '../../utils/features'
import { analyzeMealPhoto } from '../../services/api'
import { itemsFromClaude, claudeInfoText } from '../../utils/nutrition/claudePhoto'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'

const MODES = [{ value: 'photo', label: 'Photo' }, { value: 'photo_text', label: 'Photo + text' }, { value: 'text', label: 'Text' }]
const MEAL_TYPES = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snack']]
const guessMealType = (h = new Date().getHours()) => (h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 19 ? 'snack' : 'dinner')
const MB = (b) => (b / 1e6).toFixed(0)

/** Log a meal: photo (detect → name → portion → nutrition), photo + text (typed wins), or text only.
 *  With the `claudeFoodApi` flag on, the photo goes to the food server (Oracle VM), is analysed there and deleted; otherwise it is
 *  analysed in this tab and never uploaded. Only the meal record is saved (E2E 2026-12-06: the text now says which). */
const LogMealPage = () => {
  const { hideCalories } = useNutritionPrefs()
  const navigate = useNavigate()
  const { state, progress, error, load, analyze } = useFoodRecognition()
  const [mode, setMode] = useState('photo')
  const [params] = useSearchParams()                   // "I ate something else" (meal plan): ?slot=lunch
  const [mealType, setMealType] = useState(['breakfast', 'lunch', 'dinner', 'snack'].includes(params.get('slot')) ? params.get('slot') : guessMealType())
  const [photoUrl, setPhotoUrl] = useState(null)
  const [photoFile, setPhotoFile] = useState(null)       // the Claude food API needs the file itself
  const viaClaude = isEnabled('claudeFoodApi')
  const [photoItems, setPhotoItems] = useState([])
  const [photoInfo, setPhotoInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [edited, setEdited] = useState(null)        // the user's edits of the current item list
  const [settings, setSettings] = useState({ plate_diameter_cm: 26, coin_id: null })
  const [saving, setSaving] = useState(false)
  const imgRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => { loadSettings().then(setSettings) }, [])
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl) }, [photoUrl])

  const parsed = useMemo(() => parseMealText(text), [text])
  const textItems = useMemo(() => parsed.items.map(itemFromText), [parsed])
  const derived = useMemo(() => {
    if (mode === 'text') return textItems
    if (mode === 'photo_text') return combinePhotoAndText(photoItems, textItems)
    return photoItems
  }, [mode, photoItems, textItems])
  // edits apply on top of the derived list; a new photo / text / mode starts fresh
  useEffect(() => { setEdited(null) }, [derived])
  // E2E 2026-12-06: the user's share of a shared dish — kept per item list (a new photo / text starts at "All of it")
  const [shareFor, setShareFor] = useState({ list: null, value: 1 })
  const share = shareFor.list === derived ? shareFor.value : 1
  const setShare = (value) => setShareFor({ list: derived, value })
  const items = edited ?? derived
  const eaten = useMemo(() => shareOf(items, share), [items, share])
  const sum = totals(eaten)
  const shared = mode !== 'text' && looksShared(photoInfo?.text)
  const usesPhoto = mode !== 'text'

  async function onFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    if (photoUrl) URL.revokeObjectURL(photoUrl)
    setPhotoItems([]); setPhotoInfo(null)
    setPhotoUrl(URL.createObjectURL(f))       // shown in this tab (object URL)
    setPhotoFile(f)
  }

  async function runAnalysis() {
    const img = imgRef.current
    if (!img) return
    setBusy(true)
    if (viaClaude) {
      // Claude Code food API (food-claude-server/): the photo + plate size go to the local server; the on-device
      // models below are kept, unused while the `claudeFoodApi` flag is on
      try {
        const resp = (await analyzeMealPhoto(photoFile, Number(settings.plate_diameter_cm) || NUTRITION.PLATE.DEFAULT_CM)).data
        const built = itemsFromClaude(resp)
        setPhotoItems(built)
        setPhotoInfo({ claude: true, text: claudeInfoText(resp, built.length), found: built.length, regions: [], raw_food_regions: 0 })
      } catch (e) {
        const msg = e?.response?.status === 401 ? 'The food API token is wrong (VITE_FOOD_API_TOKEN).'
          : e?.response?.data?.detail || (e?.response ? e.message : 'The food API is not reachable. Is food-claude-server running?')
        toast({ kind: 'error', title: 'Could not analyse the photo', text: String(msg) })
      } finally { setBusy(false) }
      return
    }
    try {
      const r = await analyze(img)
      const plateCm = Number(settings.plate_diameter_cm) || NUTRITION.PLATE.DEFAULT_CM
      const plate = r.plate?.found ? { cmPerPx: cmPerPixelFromPlate(r.plate, plateCm, r.plate.workW, r.plate.origW), tilt: r.plate.tilt } : null
      const built = buildPhotoItems(r.regions, r.coins, { coinId: settings.coin_id, scale: r.scale, plate })
      setPhotoItems(built.items)
      setPhotoInfo({ ...r, scaleMethod: built.scale.method, coin: built.scale.coin, plateCm, found: built.items.length })
    } catch (e) {
      toast({ kind: 'error', title: 'Could not analyse the photo', text: e.message })
    } finally { setBusy(false) }
  }

  async function onSave() {
    if (!items.length) return
    setSaving(true)
    const record = buildMealRecord({ items: eaten, mode, mealType })
    // photo items: log what the model said and what the user kept (no image data)
    for (const it of items) {
      if (it.top?.length && photoInfo?.model_version) {
        const chosen = foodById(it.food_id)?.model_class
        if (chosen) logFeedback(feedbackEvent({ top: it.top, chosenClass: chosen, modelVersion: photoInfo.model_version }))
      }
    }
    const res = await saveMeal(record)
    setSaving(false)
    toast(res.synced
      ? { title: 'Meal saved', text: hideCalories ? 'Added to today.' : `${approx(sum.kcal, 'kcal')} added to today.` }
      : { title: 'Saved on this device', text: 'It will sync automatically when you are back online.' })
    navigate('/nutrition')
  }

  const pct = progress?.total ? Math.round((progress.loaded / progress.total) * 100) : 0

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto pb-16">
        <div className="pt-8 pb-5 md:pt-10">
          <SectionLabel>Nutrition</SectionLabel>
          <h1 className="mf-display text-white text-5xl sm:text-6xl mt-2">Log a meal</h1>
          <p className="text-mf-muted mt-2 flex items-center gap-2 text-sm"><ShieldCheck size={15} className="text-mf-lime" /> {viaClaude
            ? 'Photos are sent to our food server to be analysed, then deleted. Only the food list is saved.'
            : 'Photos are analysed on this device and never uploaded.'}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-6">
          <Tabs items={MODES} value={mode} onChange={setMode} />
          <div className="flex gap-2" role="radiogroup" aria-label="Meal">
            {MEAL_TYPES.map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={mealType === k} onClick={() => setMealType(k)}
                className={['h-8 px-3 rounded-full text-xs font-semibold border mf-focus', mealType === k ? 'border-mf-lime text-mf-lime' : 'border-white/10 text-mf-muted hover:text-white'].join(' ')}>{l}</button>
            ))}
          </div>
        </div>

        {usesPhoto && (
          <section className="glass rounded-3xl p-5 mb-5" aria-label="Photo">
            {state !== 'ready' && !viaClaude && (
              <div className="mb-4" data-testid="model-loader">
                {state === 'loading' ? (
                  <>
                    <p className="text-sm text-white mb-2">
                      Downloading the food models once ({progress?.encoder === 'siglip' ? 'SigLIP, WebGPU' : progress?.encoder === 'clip' ? 'CLIP' : '…'}) — {progress?.total ? `${MB(progress.loaded)} / ${MB(progress.total)} MB` : 'starting'}
                    </p>
                    <ProgressBar percentage={pct} showLabel />
                  </>
                ) : state === 'error' ? (
                  <p className="text-sm text-mf-danger">{error} <button type="button" className="underline ml-2" onClick={load}>Retry</button></p>
                ) : (
                  <p className="text-sm text-mf-muted flex items-center gap-2"><Info size={14} /> The first photo downloads the food models (about 100 MB, once). After that they work offline.</p>
                )}
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} data-testid="photo-input" />
            {!photoUrl ? (
              <button type="button" onClick={() => fileRef.current?.click()}
                className="w-full h-48 rounded-3xl border border-dashed border-white/15 flex flex-col items-center justify-center gap-2 text-mf-muted hover:text-white hover:border-mf-lime/40 mf-focus">
                <Camera size={28} /> <span className="text-sm">Take or choose a photo of your plate</span>
              </button>
            ) : (
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] items-start">
                <img ref={imgRef} src={photoUrl} alt="Your meal" className="w-full max-h-80 object-contain rounded-2xl bg-black/40" />
                <div className="flex sm:flex-col gap-2">
                  <Button onClick={runAnalysis} loading={busy} disabled={busy} data-testid="analyse">{busy ? 'Analysing' : photoInfo ? 'Analyse again' : 'Analyse photo'}</Button>
                  <Button variant="secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} className="mr-1.5" /> Another photo</Button>
                </div>
              </div>
            )}
            <PortionRuler settings={settings} onSaved={setSettings} />
            {busy && <p className="mt-3 text-sm text-mf-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Finding the food and naming each dish…</p>}
            {photoInfo?.claude && !busy && <p className="mt-3 text-xs text-mf-muted" data-testid="photo-info">{photoInfo.text}</p>}
            {photoInfo && !photoInfo.claude && !busy && (
              <p className="mt-3 text-xs text-mf-muted" data-testid="photo-info">
                Found {photoInfo.found} {photoInfo.found === 1 ? 'item' : 'items'}
                {photoInfo.raw_food_regions !== photoInfo.regions.length ? ` (${photoInfo.raw_food_regions} regions merged to ${photoInfo.regions.length})` : ''}
                {' · '}{photoInfo.scaleMethod === 'coin' ? `size from your ${photoInfo.coin?.label} coin`
                  : photoInfo.scaleMethod === 'plate' ? `size from your ${photoInfo.plateCm} cm plate`
                  : 'no plate found: typical servings used'}
                {' · '}{photoInfo.backend === 'webgpu' ? 'SigLIP' : 'CLIP'}, {photoInfo.timings.detector_ms + photoInfo.timings.classifier_ms} ms
              </p>
            )}
          </section>
        )}

        {mode !== 'photo' && (
          <section className="glass rounded-3xl p-5 mb-5" aria-label="Text">
            <label htmlFor="meal-text" className="text-sm text-white font-semibold">{mode === 'text' ? 'What did you eat?' : 'Add or correct by typing (what you type wins)'}</label>
            <textarea id="meal-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} data-testid="meal-text"
              placeholder="e.g. 2 roti, 1 plate biryani, 1 cup chai"
              className="mt-2 w-full rounded-2xl bg-white/[0.04] border border-white/10 p-4 text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime/50" />
            {parsed.unmatched.length > 0 && <p className="mt-2 text-xs text-mf-danger">Not recognised: {parsed.unmatched.join(', ')}</p>}
            {parsed.items.filter((p) => p.note).map((p) => <p key={p.text} className="mt-1 text-xs text-mf-muted">{p.note}</p>)}
          </section>
        )}

        {items.length > 0 && (
          <section aria-label="Meal items" className="space-y-3">
            {items.map((it, k) => (
              <MealItemCard key={`${it.food_id}-${k}`} item={it}
                onChange={(n) => setEdited(items.map((x, i) => (i === k ? n : x)))}
                onRemove={() => setEdited(items.filter((_, i) => i !== k))} />
            ))}
            <div className={['rounded-3xl p-4', shared ? 'glass-lime' : 'glass'].join(' ')} data-testid="meal-share">
              <p className="text-sm text-white font-semibold">{shared ? 'This looks like a shared dish. How much of it did you eat?' : 'How much of it did you eat?'}</p>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Your share of the dish">
                {MEAL_SHARES.map(([v, label]) => (
                  <button key={label} type="button" role="radio" aria-checked={share === v} onClick={() => setShare(v)}
                    className={['h-8 px-3 rounded-full text-xs font-semibold border mf-focus', share === v ? 'border-mf-lime text-mf-lime' : 'border-white/10 text-mf-muted hover:text-white'].join(' ')}>{label}</button>
                ))}
              </div>
              {share !== 1 && <p className="mt-2 text-xs text-mf-muted">Every item above is scaled to your share before it is saved.</p>}
            </div>
            <div className="glass-lime rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4" data-testid="meal-total">
              <div>
                <p className="text-[11px] text-mf-muted uppercase tracking-wider">This meal</p>
                <p className="mf-display text-white text-4xl">{hideCalories ? `${approx(sum.protein, 'g')} protein` : approx(sum.kcal, 'kcal')}</p>
                <p className="text-xs text-mf-muted tabular-nums">Protein {approx(sum.protein, 'g')} · Carbs {approx(sum.carbs, 'g')} · Fat {approx(sum.fat, 'g')} · Fibre {approx(sum.fiber, 'g')}</p>
              </div>
              <Button onClick={onSave} loading={saving} arrow data-testid="save-meal">Save meal</Button>
            </div>
            <p className="text-xs text-mf-muted">Values are estimates (≈). Portions come from the plate (or a coin) when one is found, else a typical serving; adjust grams if you know them.</p>
          </section>
        )}
        {items.length === 0 && photoInfo && !busy && mode === 'photo' && (
          <p className="text-sm text-mf-muted">No food was found in this photo. Try a closer, top-down photo, or use the Text tab.</p>
        )}
        <p className="sr-only">{NUTRITION.DETECTOR.VERSION}</p>
      </main>
    </div>
  )
}

export default LogMealPage
