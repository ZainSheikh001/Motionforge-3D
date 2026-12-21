/**
 * Account settings stored on the backend (users.notifications_settings). All network calls go
 * through services/api.js; the cached user in authStore is kept in step.
 */
import { getMe, updateNotifications, exportData } from './api'
import useAuthStore from '../store/authStore'
import { NOTIFICATION_DEFAULTS } from '../utils/constants'

const withDefaults = (s) => ({ ...NOTIFICATION_DEFAULTS, ...(s ?? {}) })

/** Fresh from the server; the cached copy if offline. */
export async function loadNotificationSettings() {
  const auth = useAuthStore.getState()
  try {
    const { data } = await getMe()
    if (auth.user) auth.setUser({ ...auth.user, notifications_settings: data.notifications_settings ?? {} })
    return withDefaults(data.notifications_settings)
  } catch {
    return withDefaults(auth.user?.notifications_settings)
  }
}

export async function saveNotificationSettings(settings) {
  const clean = Object.fromEntries(Object.keys(NOTIFICATION_DEFAULTS).map((k) => [k, settings[k] ?? NOTIFICATION_DEFAULTS[k]]))
  await updateNotifications(clean)
  const auth = useAuthStore.getState()
  if (auth.user) auth.setUser({ ...auth.user, notifications_settings: clean })
  return clean
}

/** Privacy → Export My Data: GET /users/me/export (the caller's own data only), saved as a
 *  JSON file. Returns the file name; throws on failure (the page shows the error). */
export async function downloadMyData() {
  const { data } = await exportData()
  const name = `motionforge-data-${new Date().toISOString().slice(0, 10)}.json`
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}
