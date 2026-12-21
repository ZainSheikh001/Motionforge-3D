// Bridge for Part C integration tests: runs REAL frontend modules on data the backend returned,
// so pytest can check the interface between them (no reimplementation in Python).
//   node --import ./scripts/esm-loader.mjs tests/qa/tools/bridge.mjs <command> <json-file>
// Prints one JSON object on stdout.
import { readFileSync } from 'node:fs'
import { getExercisesForMode } from '../../../src/utils/exerciseCatalog.js'
import { planDays, getTodayScheduleFromLocalPlan } from '../../../src/utils/workoutPlanGenerator.js'
import { buildCompletionMap, sessionLocalDate } from '../../../src/utils/planCompletion.js'
import { createSessionOutbox } from '../../../src/services/sessionOutbox.js'

const [cmd, file] = process.argv.slice(2)
const input = file ? JSON.parse(readFileSync(file, 'utf8')) : {}
const out = (o) => process.stdout.write(JSON.stringify(o))

const weekOf = (dateStr) => {
  const d = new Date(`${dateStr}T12:00:00Z`)
  const sun = new Date(d.getTime() - d.getUTCDay() * 86400000)
  return Array.from({ length: 7 }, (_, i) => new Date(sun.getTime() + i * 86400000).toISOString().slice(0, 10))
}

async function main() {
  if (cmd === 'exercises') return out({ keys: getExercisesForMode(input.mode).map((e) => e.key) })
  if (cmd === 'planDays') return out({ days: planDays(input.mode, input.goal) })
  if (cmd === 'completion') {
    // rows = GET /sessions items; find prefs whose plan has `exercise` on the sessions' local weekday
    const date = sessionLocalDate(input.rows[0].started_at, input.rows[0].timezone)
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay()
    let prefs = null
    for (const goal of ['strength', 'weight', 'muscle', 'active']) for (const days of [5, 4, 3]) {
      const p = { fitness_level: input.level ?? 'beginner', workout_goal: goal, days_per_week: days }
      const s = getTodayScheduleFromLocalPlan(input.mode, p, wd)
      if (!prefs && s && !s.isRest && s.exercises.some((e) => e.key === input.exercise)) prefs = p
    }
    if (!prefs) return out({ error: `no ${input.mode} plan has ${input.exercise} on weekday ${wd}` })
    const map = buildCompletionMap(input.rows, { mode: input.mode, prefs, weekDates: weekOf(date) })
    return out({ date, prefs, entry: map[date]?.[input.exercise] ?? null })
  }
  if (cmd === 'outbox') {
    // finish offline → reconnect → flush; then a "lost response" retry (server stored it, the
    // app never heard back) → the retry must not create a second session
    const mem = new Map()
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }
    const log = []
    let mode = 'offline'
    const post = async (record) => {
      const r = await fetch(`${input.base}/api/v1/sessions/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.token}` }, body: JSON.stringify(record) })
      log.push({ cid: record.client_session_id.slice(0, 8), status: r.status })
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { response: { status: r.status, data: await r.json().catch(() => null) } })
      return r.json()
    }
    const send = async (record) => {
      if (mode === 'offline') throw new Error('Network Error')
      if (mode === 'lost') { await post(record); throw new Error('Network Error (response lost)') }
      return post(record)
    }
    const ob = createSessionOutbox({ send, storage, storageKey: () => 'mf_outbox:tester' })
    const steps = {}
    const a = await ob.save(input.records[0])
    steps.offline_save = { synced: a.synced, pending: ob.pending().length }
    mode = 'online'
    steps.reconnect_flush = { left: await ob.flush(), pending: ob.pending().length }
    steps.second_flush = { left: await ob.flush() }
    mode = 'lost'
    const b = await ob.save(input.records[1])
    steps.lost_response_save = { synced: b.synced, pending: ob.pending().length }
    mode = 'online'
    steps.retry_flush = { left: await ob.flush(), pending: ob.pending().length }
    return out({ steps, http: log })
  }
  out({ error: `unknown command ${cmd}` })
}
main().catch((e) => { out({ error: String(e?.stack ?? e) }); process.exitCode = 1 })
