/**
 * One SET = one workout session. A target (plan or custom: sets × reps, recommended rest) is
 * worked through across several sessions: each session runs ONLY the next unfinished set and
 * ends itself when that set's reps are reached. This module only READS the engine's valid-rep
 * count — it never judges a rep.
 *
 *   const st = createSetTracker({ reps: 10 })     // null = no set (60-s challenge)
 *   st.update(validRepCount, tMs) → { events, state }   // 'set_complete', then 'finish' ONCE
 *
 * Which set is next comes from the backend (GET /sessions/set-progress: today's saved sessions,
 * per user + exercise + local day + source + target), plus records still in the outbox.
 */
export const SET_TARGET = {
  SETS: [1, 5], REPS: [5, 50],           // custom sets & reps (at least 5 reps per set)
  REST_S: { gym: 90, athlete: 60 },      // custom rest = the mode's default (not editable)
  COMPLETE_MS: 2000,                     // "Set 1 complete ✓" before the session ends
}
const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi

/**
 * Workout Setup's choices, in display order, and the active one: Today's plan (only when the
 * exercise is in today's plan — then the default) · Custom · Max reps in 60 s (Athlete only, shown
 * directly above the custom card; Gym never offers it, whatever was stored).
 */
export function setupChoices({ mode, hasPlan, choice }) {
  const athlete = mode === 'athlete'
  const options = [...(hasPlan ? ['plan'] : []), ...(athlete ? ['challenge'] : []), 'custom']
  const active = options.includes(choice) ? choice : hasPlan ? 'plan' : 'custom'
  return { options, active }
}

/** Errors for custom sets & reps ([] = valid). */
export function validateCustom(t) {
  const errors = []
  if (!t || !inRange(t.sets, SET_TARGET.SETS)) errors.push('Sets must be 1–5')
  if (!t || !inRange(t.reps, SET_TARGET.REPS)) errors.push('Reps per set must be 5–50')
  return errors
}

export const customTarget = (mode, sets, reps) => ({ sets, reps, rest_s: SET_TARGET.REST_S[mode === 'athlete' ? 'athlete' : 'gym'] })

export function createSetTracker(set) {
  const reps = set && Number.isInteger(set.reps) && set.reps >= 1 ? set.reps : null
  let phase = reps ? 'work' : 'free'
  let count = 0, completeAt = null, finished = false

  function state() {
    return { phase, reps, repsInSet: reps ? Math.min(reps, count) : count, counting: phase === 'work' || phase === 'free', finished }
  }

  function update(validCount, now) {
    const events = []
    const v = Math.max(0, validCount | 0)
    if (phase === 'work' || phase === 'free') count = v           // revoked reps follow the engine down
    if (phase === 'work' && count >= reps) {
      phase = 'complete'; completeAt = now
      events.push({ type: 'set_complete' })
    }
    if (phase === 'complete' && now - completeAt >= SET_TARGET.COMPLETE_MS && !finished) {
      phase = 'done'; finished = true
      events.push({ type: 'finish' })
    }
    return { events, state: state() }
  }

  return { update, state, reached: () => phase === 'complete' || phase === 'done' }
}

// ── the session spec: Workout Setup / "Start Set N" → live page (survives a refresh) ──────────
export const SESSION_SPEC_KEY = 'mf_session_spec'
/** spec = { source: 'plan' | 'custom' | 'challenge', target: { sets, reps, rest_s } | null,
 *  set_number, group_id } */
export function writeSessionSpec(storage, spec) {
  try { storage.setItem(SESSION_SPEC_KEY, JSON.stringify(spec ?? null)) } catch { /* storage unavailable */ }
}
export function readSessionSpec(storage) {
  try {
    const s = JSON.parse(storage.getItem(SESSION_SPEC_KEY) ?? 'null')
    if (!s || !['plan', 'custom', 'challenge'].includes(s.source)) return null
    if (s.source === 'challenge') return { source: 'challenge', target: null, set_number: null, group_id: null }
    const t = s.target
    if (!t || !Number.isInteger(t.sets) || !Number.isInteger(t.reps) || !Number.isInteger(s.set_number) || s.set_number < 1 || s.set_number > t.sets) return null
    return { source: s.source, target: { sets: t.sets, reps: t.reps, rest_s: t.rest_s ?? 60 }, set_number: s.set_number, group_id: s.group_id ?? null }
  } catch { return null }
}

/** The record's part: { target, source, set_number, target_reached, group_id }. */
export function setRecordFields(spec, reached) {
  if (!spec) return { target: null, source: null, set_number: null, target_reached: null, group_id: null }
  if (spec.source === 'challenge') return { target: null, source: 'challenge', set_number: null, target_reached: null, group_id: null }
  return { target: spec.target, source: spec.source, set_number: spec.set_number, target_reached: !!reached, group_id: spec.group_id }
}

/**
 * The backend's progress plus records still waiting in the outbox (offline): a reached set of
 * the same exercise / source / target on the same local day moves the next set on.
 * @param progress { next_set, sets_done, done, group_id } from GET /sessions/set-progress (or null offline)
 * @param pending  outbox records (started_at, timezone, exercise_type, source, target, set_number, target_reached, group_id)
 * @param localDate (record) → its local "YYYY-MM-DD"
 */
export function mergePendingProgress(progress, pending, { exercise, source, target, today, localDate }) {
  const reached = new Set()
  let groupId = progress?.group_id ?? null
  for (let n = 1; n <= (progress?.sets_done ?? 0); n++) reached.add(n)
  for (const r of pending ?? []) {
    if (r.exercise_type !== exercise || r.source !== source || !r.target) continue
    if (r.target.sets !== target.sets || r.target.reps !== target.reps) continue
    if (localDate(r) !== today) continue
    groupId = groupId ?? r.group_id ?? null
    if (r.target_reached && r.set_number) reached.add(r.set_number)
  }
  let next = 1
  while (reached.has(next)) next++
  return { next_set: next <= target.sets ? next : null, sets_done: Math.min(next - 1, target.sets), done: next > target.sets, group_id: groupId }
}

/** History row text: "Set 2 of 3 · Plan" (or Custom); 60-s challenge / older sessions: null. */
export function setLabel(record) {
  if (!record?.target || !record.set_number || !['plan', 'custom'].includes(record.source)) return null
  return `Set ${record.set_number} of ${record.target.sets} · ${record.source === 'plan' ? 'Plan' : 'Custom'}`
}

/** The summary's set card: what happened and what's next. */
export function setSummary(record) {
  if (!setLabel(record)) return null
  const { set_number: n, target: t, target_reached: reached } = record
  if (!reached) return { kind: 'repeat', title: `Set ${n} of ${t.sets} not completed`, detail: `Next start repeats Set ${n} (${t.reps} reps)`, nextSet: n }
  if (n >= t.sets) return { kind: 'done', title: `All ${t.sets} sets done 🎉 – exercise complete for today`, detail: null, nextSet: null }
  return { kind: 'next', title: `Set ${n} of ${t.sets} done`, detail: `Next: Set ${n + 1} (rest ${t.rest_s} s recommended)`, nextSet: n + 1 }
}
