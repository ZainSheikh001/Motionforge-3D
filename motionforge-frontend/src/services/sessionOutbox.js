/**
 * Session outbox — nothing is lost offline. A finished workout's record is written to local
 * storage FIRST, then sent; it leaves the outbox only once the backend has stored it. Retries
 * (on reconnect, on app load, with backoff while online) are safe: the backend is idempotent on
 * record.client_session_id, so a retry never creates a second session.
 *
 * Pure factory (no browser globals) so it can be tested in Node; services/sessionService.js
 * wires the real API, localStorage and the analytics cache.
 *
 *   const outbox = createSessionOutbox({ send, storage, storageKey, onSynced })
 *   await outbox.save(record)    → { synced, session? }
 *   await outbox.flush()         → number still pending
 *   outbox.pending()             → [{ client_session_id, record, status, attempts, last_error }]
 */
export function createSessionOutbox({
  send,                       // async (record) → saved session (throws on failure)
  storage,                    // { getItem, setItem, removeItem }
  storageKey,                 // () → string (per user)
  onSynced = () => {},        // (record, session) after the backend stored it
  onChange = () => {},        // (pending list) whenever the outbox changes
  now = () => Date.now(),
}) {
  const listeners = new Set([onChange])
  let flushing = null
  const inflight = new Map()     // client_session_id → the send in progress (never sent twice at once)

  const read = () => {
    try { return JSON.parse(storage.getItem(storageKey()) || '[]') } catch { return [] }
  }
  const write = (items) => {
    if (items.length) storage.setItem(storageKey(), JSON.stringify(items))
    else storage.removeItem(storageKey())
    for (const fn of listeners) fn(items)
  }

  /** 4xx (except 408 / 429) means the record itself was refused — retrying won't help. */
  const permanent = (err) => {
    const st = err?.response?.status
    return st != null && st >= 400 && st < 500 && st !== 408 && st !== 429 && st !== 401
  }

  function sendOne(item) {
    const cid = item.client_session_id
    if (!inflight.has(cid)) inflight.set(cid, sendNow(item).finally(() => inflight.delete(cid)))
    return inflight.get(cid)
  }

  async function sendNow(item) {
    try {
      const session = await send(item.record)
      write(read().filter((x) => x.client_session_id !== item.client_session_id))
      onSynced(item.record, session)
      return { synced: true, session }
    } catch (err) {
      const items = read()
      const it = items.find((x) => x.client_session_id === item.client_session_id)
      if (it) {
        it.attempts = (it.attempts ?? 0) + 1
        it.last_error = err?.response?.data?.detail ? JSON.stringify(err.response.data.detail).slice(0, 300) : String(err?.message ?? err)
        it.status = permanent(err) ? 'failed' : 'pending'
        it.last_attempt_at = now()
        write(items)
      }
      return { synced: false, error: err }
    }
  }

  return {
    /** Queue first, then try to send. Resolves either way — the record is safe in the outbox. */
    async save(record) {
      const items = read().filter((x) => x.client_session_id !== record.client_session_id)
      items.push({ client_session_id: record.client_session_id, record, status: 'pending', attempts: 0,
        last_error: null, queued_at: now() })
      write(items)
      if (flushing) await flushing.catch(() => {})
      const item = read().find((x) => x.client_session_id === record.client_session_id)
      return item ? sendOne(item) : { synced: true }
    },

    /** Send every pending record, oldest first (one flush at a time). */
    flush() {
      if (flushing) return flushing
      flushing = (async () => {
        for (const item of read().filter((x) => x.status === 'pending')) await sendOne(item)
        return read().filter((x) => x.status === 'pending').length
      })().finally(() => { flushing = null })
      return flushing
    },

    pending: () => read(),
    get: (clientId) => read().find((x) => x.client_session_id === clientId) ?? null,
    discard(clientId) { write(read().filter((x) => x.client_session_id !== clientId)) },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
  }
}
