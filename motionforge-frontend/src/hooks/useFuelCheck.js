import { useEffect, useRef, useState } from 'react'
import { loadDay } from '../services/mealService'
import { usePreferences } from '../services/preferencesService'
import { fuelState } from '../utils/nutrition/fuelCheck'
import { localDateStr } from '../utils/workoutPlanGenerator'
import { MODES } from '../utils/constants'

/**
 * Fuel check on Workout Setup (Checkpoint 6a). Only with the nutrition layer ON, never in Posture mode, at most once
 * per visit, and it NEVER blocks: `gate(start)` either starts at once or opens the sheet, whose every button can
 * start the workout. The live workout page and the engine are not touched.
 *   const { gate, fuel, sheetOpen, close, proceed } = useFuelCheck(mode)
 */
export function useFuelCheck(mode, { now = () => new Date() } = {}) {
  const prefs = usePreferences()
  const active = !!prefs.nutrition_enabled && mode !== MODES.POSTURE
  const [fuel, setFuel] = useState(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const shown = useRef(false)
  const pending = useRef(null)

  useEffect(() => {
    if (!active) return undefined
    let alive = true
    loadDay(localDateStr()).then((d) => { if (alive) setFuel(fuelState({ meals: d.meals, now: now() })) }).catch(() => {})
    return () => { alive = false }
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  function gate(start) {
    if (!active || !fuel || fuel.state === 'normal' || shown.current) { start(); return }
    shown.current = true
    pending.current = start
    setSheetOpen(true)
  }
  const close = () => setSheetOpen(false)
  const proceed = () => { setSheetOpen(false); pending.current?.() }
  return { active, fuel, gate, sheetOpen, close, proceed }
}
