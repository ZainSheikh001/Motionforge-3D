import { create } from 'zustand'
import { GAMIFICATION } from '../utils/constants'

/** In-app toasts (level up, badge unlocked, challenge completed, settings saved). No push. */
let nextId = 1
const useToastStore = create((set, get) => ({
  toasts: [],   // { id, title, text, kind: 'level' | 'badge' | 'challenge' | 'info' | 'error' }
  push(toast) {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts, { id, kind: 'info', ...toast }].slice(-4) }))
    if (typeof window !== 'undefined') window.setTimeout(() => get().dismiss(id), toast.ms ?? GAMIFICATION.TOAST_MS)
    return id
  },
  dismiss(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },
}))

export const toast = (t) => useToastStore.getState().push(t)

export default useToastStore
