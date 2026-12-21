/**
 * Preferences (Checkpoint 6a, migration 020): the nutrition layer switch, "Set up nutrition" answers, routine,
 * the suggested workout window, coaching style. All network calls go through services/api.js.
 */
import { useSyncExternalStore } from 'react'
import { getPreferences, putPreferences, previewWorkoutWindow } from './api'
import useAuthStore from '../store/authStore'
import { isEnabled } from '../utils/features'

const uid = () => useAuthStore.getState().user?.id ?? 'anon'
const KEY = () => `mf_preferences:${uid()}`
const listeners = new Set()
const changed = () => listeners.forEach((fn) => fn())
const read = () => { try { return JSON.parse(window.localStorage.getItem(KEY()) || 'null') } catch { return null } }
const write = (p) => { try { window.localStorage.setItem(KEY(), JSON.stringify(p)) } catch { /* full */ } }

export async function loadPreferences() {
  try {
    const p = (await getPreferences()).data
    write(p); changed()
    return p
  } catch (e) {
    const p = read()
    if (p) return { ...p, offline: true }
    throw e
  }
}

export async function savePreferences(patch) {
  const p = (await putPreferences(patch)).data
  write(p); changed()
  return p
}

export const suggestWindow = async (routine) => (await previewWorkoutWindow(routine)).data

const OFF = { nutrition_enabled: false, setup_done: false, coaching_style: 'guided', workout_window: null }
let last = OFF, lastKey = ''
function snapshot() {
  if (!isEnabled('nutritionLayer')) return OFF
  const p = read() ?? OFF
  const k = JSON.stringify(p)
  if (k !== lastKey) { last = p; lastKey = k }
  return last
}
/** The cached preferences (layer off until loaded / for users without a row). */
export function usePreferences() {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, snapshot, () => OFF)
}
