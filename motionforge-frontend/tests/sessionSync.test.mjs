// Session record + outbox + analytics cache: offline save → shows as pending → flush when the
// connection is back → sent once, no duplicates; the analytics cache is cleared after a save.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSessionOutbox } from '../src/services/sessionOutbox.js'
import useAnalyticsStore from '../src/store/analyticsStore.js'
import { buildSessionRecord, isCompleted, injuryForRecord, newClientSessionId } from '../src/utils/sessionRecord.js'
import { mergeSessions } from '../src/utils/sessionDisplay.js'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'

const memoryStorage = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }
}

/** A fake backend that stores by client_session_id (idempotent like POST /sessions/complete). */
function fakeServer() {
  const rows = new Map()
  let online = false
  const calls = []
  return {
    rows, calls,
    setOnline: (v) => { online = v },
    async send(record) {
      calls.push(record.client_session_id)
      if (!online) { const e = new Error('Network Error'); throw e }
      if (!rows.has(record.client_session_id)) rows.set(record.client_session_id, { id: `srv-${rows.size + 1}`, ...record })
      return rows.get(record.client_session_id)
    },
  }
}

function record(overrides = {}) {
  return {
    client_session_id: newClientSessionId(), started_at: new Date().toISOString(), ended_at: new Date().toISOString(),
    timezone: 'Asia/Karachi', duration_seconds: 120, active_seconds: 90, mode: 'gym', exercise_type: 'dumbbell_bicep_curl',
    camera_view: 'front', plan: null, reps_valid: 8, reps_rejected: 1, rejected_reasons: { partial_range: 1 },
    accuracy_avg: 84.2, accuracy_best_rep: 97, reps: [], error_counts: {}, mismatch_episodes: [], injury: null, app_version: 't',
    ...overrides,
  }
}

test('offline save is kept, shows as pending, and syncs exactly once when back online', async () => {
  const server = fakeServer()
  const storage = memoryStorage()
  const synced = []
  const outbox = createSessionOutbox({ send: server.send, storage, storageKey: () => 'outbox:user-1', onSynced: (r) => synced.push(r.client_session_id) })
  const rec = record()

  const res = await outbox.save(rec)                          // offline
  assert.equal(res.synced, false)
  assert.equal(outbox.pending().length, 1)
  assert.equal(outbox.pending()[0].status, 'pending')
  const rows = mergeSessions([], outbox.pending(), 5)          // Recent Sessions while offline
  assert.equal(rows.length, 1)
  assert.equal(rows[0].sync, 'pending')
  assert.equal(rows[0].reps_valid, 8)

  server.setOnline(true)                                      // `online` event → flushOutbox()
  const [a, b] = await Promise.all([outbox.flush(), outbox.flush()])   // concurrent flushes share one run
  assert.equal(a, 0); assert.equal(b, 0)
  assert.equal(outbox.pending().length, 0)
  assert.equal(server.rows.size, 1)
  assert.deepEqual(synced, [rec.client_session_id])
  await outbox.flush()                                        // nothing left to send
  assert.equal(server.calls.filter((c) => c === rec.client_session_id).length, 2)   // 1 failed + 1 ok
  // the synced server row replaces the outbox row — no duplicate in the list
  assert.equal(mergeSessions([{ ...server.rows.get(rec.client_session_id), sync: undefined }], outbox.pending()).length, 1)
})

test('a retry of an already-saved record never creates a second session', async () => {
  const server = fakeServer()
  server.setOnline(true)
  const outbox = createSessionOutbox({ send: server.send, storage: memoryStorage(), storageKey: () => 'k' })
  const rec = record()
  await outbox.save(rec)
  await outbox.save(rec)                                      // e.g. the app retried after a timeout
  assert.equal(server.rows.size, 1)
  assert.equal(outbox.pending().length, 0)
})

test('a refused record (422) is kept as failed and not retried; network errors stay pending', async () => {
  const storage = memoryStorage()
  let attempts = 0
  const outbox = createSessionOutbox({
    send: async () => { attempts++; const e = new Error('Unprocessable'); e.response = { status: 422, data: { detail: 'bad' } }; throw e },
    storage, storageKey: () => 'k',
  })
  await outbox.save(record())
  assert.equal(outbox.pending()[0].status, 'failed')
  await outbox.flush()
  assert.equal(attempts, 1)
  assert.equal(mergeSessions([], outbox.pending())[0].sync, 'failed')
})

test('outboxes are per user', async () => {
  const storage = memoryStorage()
  let user = 'a'
  const outbox = createSessionOutbox({ send: async () => { throw new Error('offline') }, storage, storageKey: () => `outbox:${user}` })
  await outbox.save(record())
  user = 'b'
  assert.equal(outbox.pending().length, 0)
  user = 'a'
  assert.equal(outbox.pending().length, 1)
})

test('the analytics cache is cleared after a session is saved', async () => {
  const store = useAnalyticsStore
  let fetches = 0
  const fetcher = async () => { fetches++; return { data: { total_sessions: fetches } } }
  assert.equal((await store.getState().load('overview?tz=UTC', fetcher)).total_sessions, 1)
  assert.equal((await store.getState().load('overview?tz=UTC', fetcher)).total_sessions, 1)   // cached
  const v0 = store.getState().version
  const server = fakeServer(); server.setOnline(true)
  const outbox = createSessionOutbox({ send: server.send, storage: memoryStorage(), storageKey: () => 'k',
    onSynced: () => store.getState().invalidate() })
  await outbox.save(record())
  assert.equal(store.getState().version, v0 + 1)
  assert.deepEqual(store.getState().entries, {})
  assert.equal((await store.getState().load('overview?tz=UTC', fetcher)).total_sessions, 2)   // refetched
})

test('the session record from a real workout: summaries only, accuracy over every attempt', () => {
  const frames = simulate([{ exercise: 'squat', reps: 4, restMs: 300 }, { exercise: 'squat', reps: 2, depth: 0.55, restMs: 300 }])
  const s = createMovementSession('squat')
  for (const f of frames) f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
  const summary = s.summary(frames.at(-1).t)
  const start = new Date('2026-10-13T05:00:00Z')
  const rec = buildSessionRecord({
    clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + 90_000),
    activeMs: 60_000, mode: 'gym', exerciseType: 'squat', summary, sessionStartPerf: 0,
    injury: injuryForRecord(20, summary.errorCounts), timezone: 'Asia/Karachi',
  })
  assert.equal(rec.reps_valid, 4)
  assert.ok(rec.reps_rejected >= 1)
  assert.equal(rec.reps_valid + rec.reps_rejected, rec.reps.length)
  const mean = rec.reps.reduce((a, r) => a + r.accuracy_score, 0) / rec.reps.length
  assert.equal(rec.accuracy_avg, Math.round(mean * 10) / 10)          // rejected reps count with their score
  assert.ok(rec.reps.filter((r) => r.valid).every((r) => typeof r.key_metric === 'number' && r.key_metric < 115))
  assert.ok(rec.reps.every((r) => r.extra?.min_hip_angle == null || typeof r.extra.min_hip_angle === 'number'))
  assert.equal(rec.duration_seconds, 90)
  assert.equal(rec.active_seconds, 60)
  assert.ok(isCompleted(rec))
  assert.ok(JSON.stringify(rec).length < 200 * 1024)
  // nothing that looks like pose data anywhere in the payload
  assert.doesNotMatch(JSON.stringify(rec), /landmark|keypoint|"frames"|video|"angles"/i)
  assert.equal(isCompleted({ ...rec, active_seconds: 19 }), false)
  assert.equal(isCompleted({ ...rec, reps_valid: 0 }), false)
})
