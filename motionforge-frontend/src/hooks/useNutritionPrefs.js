import { useSyncExternalStore } from 'react'
import { cachedTargets, onJourneyChanged } from '../services/journeyService'
import { isEnabled } from '../utils/features'

const EMPTY = { hideCalories: false, clearanceAdvised: false, targetsOff: false }
let last = null, lastKey = ''
function snapshot() {
  if (!isEnabled('journey')) return EMPTY
  const t = cachedTargets()
  const v = { hideCalories: !!t?.hide_calories, clearanceAdvised: !!t?.clearance_advised, targetsOff: t?.off === 'pregnancy' }
  const key = JSON.stringify(v)
  if (key !== lastKey) { last = v; lastKey = key }
  return last
}

/** { hideCalories, clearanceAdvised, targetsOff } from the last targets response (cached per user),
 *  re-read whenever targets / settings change. */
export default function useNutritionPrefs() {
  return useSyncExternalStore(onJourneyChanged, snapshot, () => EMPTY)
}
