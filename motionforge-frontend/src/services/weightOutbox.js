/**
 * Weight log outbox: one value per local day, saved on the device first, then PUT /weights/{date}
 * (an idempotent upsert, so a retry can never make a second entry). Several saves of one day while
 * offline collapse into the latest. Pure: storage and send are injected (tested in node).
 *
 *   const box = createWeightOutbox({ send: (date, kg) => …, storage, storageKey: () => 'mf_weight_outbox:<uid>' })
 *   await box.save('2026-11-26', 72.4)   → { synced: true | false }
 */
export function createWeightOutbox({ send, storage, storageKey, onChange = () => {} }) {
  const read = () => {
    try { return JSON.parse(storage.getItem(storageKey()) || '{}') ?? {} } catch { return {} }
  }
  const write = (m) => {
    try { storage.setItem(storageKey(), JSON.stringify(m)) } catch { /* storage full: stays in memory only */ }
  }
  let sending = null

  async function flush() {
    if (sending) return sending
    sending = (async () => {
      const queue = read()
      for (const [date, kg] of Object.entries(queue)) {
        try {
          await send(date, kg)
          const now = read()
          if (now[date] === kg) { delete now[date]; write(now) }     // a newer value for the day stays queued
        } catch { /* offline / server down: kept for the next flush */ }
      }
      onChange()
      return Object.keys(read()).length
    })()
    try { return await sending } finally { sending = null }
  }

  async function save(date, kg) {
    const q = read()
    q[date] = kg
    write(q)
    onChange()
    const left = await flush()
    return { synced: !(date in read()), left }
  }

  return { save, flush, pending: () => Object.entries(read()).map(([date, kg]) => ({ date, kg })) }
}

/** Server weights + this device's unsent ones (the device value wins for its day), oldest first. */
export function mergeWeights(server, pending) {
  const m = new Map((server ?? []).map((w) => [w.date, { ...w }]))
  for (const p of pending ?? []) m.set(p.date, { date: p.date, kg: p.kg, syncing: true })
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}
