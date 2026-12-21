/** Start check-in outbox (injury module, C3) — pure helpers over a Storage. Entries: { id, body, tz, queued_at }.
 *  A newer check-in for the same joint and day REPLACES the waiting one (simple Joint Health, 2026-12-09: the latest
 *  answer counts — the server keeps one per joint per day and replaces it the same way). */
export const outboxKey = (uid) => `mf_checkin_outbox:${uid ?? 'anon'}`

export function readOutbox(storage, key) {
  try { return JSON.parse(storage?.getItem(key) || '[]') } catch { return [] }
}

const write = (storage, key, list) => { try { storage?.setItem(key, JSON.stringify(list)) } catch { /* storage unavailable */ } }

// the server keeps ONE check-in per region per day (pain_checkins_one_per_day)
const sameSlot = (a, b) => a.body.region === b.body.region && a.body.local_date === b.body.local_date

export function addToOutbox(storage, key, entry) {
  const e = { id: entry.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, queued_at: new Date().toISOString(), ...entry }
  const all = readOutbox(storage, key)
  write(storage, key, [...all.filter((x) => !sameSlot(x, e)), e])
  return e
}

export function removeFromOutbox(storage, key, id) {
  write(storage, key, readOutbox(storage, key).filter((x) => x.id !== id))
}

/** The message when the server rejects a queued check-in for good (4xx other than 409): which one, why, what to do. */
export function rejectedCheckinText(body, detail, labels = {}) {
  const region = body?.region === 'other' ? (body.exercise ? `Other (${body.exercise.replace(/_/g, ' ')})` : 'Other')
    : (labels[body?.region] ?? body?.region ?? 'A region')
  const why = typeof detail === 'string' && detail.length <= 120 ? ` ${detail.replace(/\.?$/, '.')}` : ''
  return `${region}, ${body?.local_date ?? 'today'}:${why} It will be asked again at your next Start.`
}
