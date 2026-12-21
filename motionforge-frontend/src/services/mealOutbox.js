/**
 * Meal + food-feedback outboxes: the EXISTING workout outbox (services/sessionOutbox.js), unchanged,
 * keyed by the meal's client_meal_id (or the feedback's client_event_id). A meal is written to local
 * storage first, then sent; it leaves the outbox only once the backend stored it. The backend is
 * idempotent on client_meal_id, so retries (online event, app load, backoff) never create a second meal.
 *
 * Edits of saved meals go through the same outbox as { kind: 'update' } entries keyed 'upd:<client_meal_id>',
 * so several offline edits of one meal collapse into the latest (PUT replaces the items, so a retry is safe).
 * An edit of a meal that is still waiting to be created just replaces the queued meal.
 *
 * Pure factory (no browser globals) so the offline sync test runs in Node.
 */
import { createSessionOutbox } from './sessionOutbox.js'
import { totals } from '../utils/nutrition/nutritionMath.js'

export function createMealOutbox({ send, sendUpdate = async () => { throw new Error('no update sender') }, storage, storageKey, onSynced = () => {}, onChange = () => {}, now }) {
  const box = createSessionOutbox({
    send: (env) => (env.kind === 'update' ? sendUpdate(env.id, env.data) : send(env.meal)),
    storage, storageKey, now,
    onSynced: (env, saved) => onSynced(env.meal ?? env, saved),
    onChange: () => onChange(),
  })
  const unwrap = (x) => (x ? { ...x, kind: x.record.kind || 'create', client_meal_id: x.record.client_meal_id ?? x.record.meal?.client_meal_id, record: x.record.meal ?? null, update: x.record.kind === 'update' ? x.record : null } : null)
  return {
    save: (meal) => box.save({ client_session_id: meal.client_meal_id, kind: 'create', client_meal_id: meal.client_meal_id, meal }),
    /** Edit a meal: a queued (unsent) meal is replaced; a saved one gets an update entry (latest wins). */
    saveUpdate(serverId, clientMealId, data) {
      const queued = box.get(clientMealId)
      if (queued && queued.record.kind !== 'update' && queued.status !== 'failed') {
        const meal = { ...queued.record.meal, items: data.items, meal_type: data.meal_type ?? queued.record.meal.meal_type, note: data.note ?? queued.record.meal.note }
        return box.save({ client_session_id: clientMealId, kind: 'create', client_meal_id: clientMealId, meal })
      }
      return box.save({ client_session_id: `upd:${clientMealId}`, kind: 'update', id: serverId, client_meal_id: clientMealId, data })
    },
    flush: () => box.flush(),
    pending: () => box.pending().map(unwrap),
    creates: () => box.pending().map(unwrap).filter((x) => x.kind === 'create'),
    updates: () => box.pending().map(unwrap).filter((x) => x.kind === 'update'),
    get: (id) => unwrap(box.get(id)),
    discard: (id) => box.discard(id),
    subscribe: (fn) => box.subscribe(() => fn()),
  }
}

/** Feedback events (prediction + choice only): one event per outbox entry, keyed by client_event_id. */
export function createFeedbackOutbox({ send, storage, storageKey, now }) {
  const box = createSessionOutbox({
    send: (env) => send([env.event]),
    storage, storageKey, now,
  })
  return {
    save: (event) => box.save({ client_session_id: event.client_event_id, event }),
    flush: () => box.flush(),
    pending: () => box.pending(),
  }
}

/** Apply this device's unsent edits to a list of server meals (marked syncing). */
export function applyPendingEdits(meals, updates) {
  const byMeal = new Map(updates.map((u) => [u.client_meal_id, u]))
  return meals.map((m) => {
    const u = byMeal.get(m.client_meal_id)
    if (!u) return m
    const items = u.update.data.items
    return { ...m, items, meal_type: u.update.data.meal_type ?? m.meal_type, totals: totals(items), syncing: true, status: u.status }
  })
}

