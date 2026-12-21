/**
 * A readable message from an API error. FastAPI sends `detail` as a string for normal errors but as
 * a list of { loc, msg, ... } objects for validation errors (422) — rendering that list directly
 * crashed the page ("Objects are not valid as a React child").
 */
export function apiErrorMessage(err, fallback) {
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length) {
    const msg = detail.map((d) => (typeof d === 'string' ? d : d?.msg)).find((m) => typeof m === 'string' && m.trim())
    if (msg) return msg.replace(/^Value error,\s*/i, '')
  }
  if (detail && typeof detail === 'object' && typeof detail.message === 'string') return detail.message
  return fallback
}
