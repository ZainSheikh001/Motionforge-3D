/**
 * Gamification — the backend computes XP, levels, badges, challenges and rankings; this only
 * loads them (cached in store/gamificationStore.js, 60 s per endpoint + params) and reacts to
 * a synced session (remember its gamification_events, refresh, show toasts).
 * All network calls go through services/api.js.
 */
import { getGamificationProfile, getGamificationChallenges, getLeaderboard, setLeaderboardVisibility, getMe } from './api'
import useGamificationStore, { applySessionSynced } from '../store/gamificationStore'
import useAuthStore from '../store/authStore'
import { toast } from '../store/toastStore'
import { localTimezone } from '../utils/sessionRecord'
import { NOTIFICATION_DEFAULTS } from '../utils/constants'
import { gamificationToasts } from '../utils/gamificationDisplay'

const store = () => useGamificationStore.getState()
const key = (name, params) => `${name}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString()}`
const load = (name, params, fetcher, opts) => store().load(key(name, params), () => fetcher(params), opts)

export const loadGamification = (opts) => load('me', { tz: localTimezone() }, getGamificationProfile, opts)
export const loadChallenges = (opts) => load('challenges', { tz: localTimezone() }, getGamificationChallenges, opts)
export const loadLeaderboard = (period, { limit, offset = 0 } = {}, opts) =>
  load('leaderboard', { period, limit, offset }, getLeaderboard, opts)

export const invalidateGamification = () => store().invalidate()

/** Notification settings with defaults (users.notifications_settings). */
export const notificationSettings = () => ({ ...NOTIFICATION_DEFAULTS, ...(useAuthStore.getState().user?.notifications_settings ?? {}) })

/** A session record reached the backend: keep what it earned, refresh, toast. */
export function onSessionSynced(record, session) {
  const events = applySessionSynced(useGamificationStore, record, session)
  for (const t of gamificationToasts(events, notificationSettings())) toast(t)
}

/** The stored leaderboard setting, fresh from the server (falls back to the cached user). */
export async function loadLeaderboardVisibility() {
  try {
    const { data } = await getMe()
    const auth = useAuthStore.getState()
    if (auth.user) auth.setUser({ ...auth.user, show_on_leaderboard: data.show_on_leaderboard, notifications_settings: data.notifications_settings })
    return data.show_on_leaderboard
  } catch {
    return useAuthStore.getState().user?.show_on_leaderboard ?? true
  }
}

/** PUT /users/me/leaderboard — persists across reloads and devices. */
export async function setLeaderboardVisible(show) {
  const { data } = await setLeaderboardVisibility(show)
  const auth = useAuthStore.getState()
  if (auth.user) auth.setUser({ ...auth.user, show_on_leaderboard: data.show_on_leaderboard })
  store().invalidate()
  return data.show_on_leaderboard
}
