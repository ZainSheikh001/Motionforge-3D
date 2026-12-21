/**
 * Warm-up before a set (Workout Setup): built from the exercises in today's session (utils/warmupLibrary.js), one
 * move per screen with a GIF. Text + pictures only: no camera, no pose, no engine. It doesn't count for XP, calories,
 * analytics or Joint Health; skipping is always allowed; "done today" is kept on this device only (localStorage).
 */
import { MOVES, GENERAL, BY_EXERCISE, PRACTICE_SET, GENTLE_NOTE, WARMUP_TIME } from './warmupLibrary.js'
import { INJURY_EXERCISE_REGIONS } from './constants.js'

const DEV = (() => { try { return !!import.meta.env?.DEV } catch { return false } })()
const GENTLE_LEVELS = new Set(['Medium', 'High'])
const levelOf = (v) => (typeof v === 'string' ? v : v?.level ?? null)

/**
 * The warm-up for a session.
 *   exerciseKeys: the session's exercises in order (today's plan, or the one chosen exercise).
 *   jointLevels:  Joint Health per region — { knee: 'Medium' } or the regions object ({ knee: { level } }).
 * → { moves: [{ id, name, amount, gif, cue, exercise (null = general), note }],
 *     practice: [{ exercise, text, note }], total_s (the moves' countdowns), estMinutes }
 * GENERAL first, then each exercise's moves; a move already shown (by id) isn't repeated. An exercise that loads a
 * Medium / High joint (INJURY_EXERCISE_REGIONS, the one joint map) gets GENTLE_NOTE on its moves and practice set.
 * An exercise with no entry gets the general moves only (dev warning).
 */
export function buildWarmup(exerciseKeys = [], jointLevels = {}) {
  const seen = new Set()
  const moves = []
  const practice = []
  const add = (id, exercise, note) => {
    if (seen.has(id) || !MOVES[id]) return
    seen.add(id)
    moves.push({ id, ...MOVES[id], exercise, note })
  }
  GENERAL.forEach((id) => add(id, null, null))
  for (const ex of [...new Set(exerciseKeys.filter(Boolean))]) {
    if (!BY_EXERCISE[ex]) {
      if (DEV) console.warn(`[warm-up] no warm-up moves for "${ex}": general moves only`)
      continue
    }
    const gentle = (INJURY_EXERCISE_REGIONS[ex] ?? []).some((r) => GENTLE_LEVELS.has(levelOf(jointLevels?.[r])))
    const note = gentle ? GENTLE_NOTE : null
    BY_EXERCISE[ex].forEach((id) => add(id, ex, note))
    if (PRACTICE_SET[ex]) practice.push({ exercise: ex, text: PRACTICE_SET[ex], note })
  }
  const total_s = moves.reduce((a, m) => a + moveSeconds(m.id), 0)
  return { moves, practice, total_s, estMinutes: Math.min(WARMUP_TIME.MAX_MIN, Math.max(1, Math.round(total_s / 60))) }
}

/** The countdown for one move (s). */
export const moveSeconds = (id) => WARMUP_TIME.BY_MOVE[id] ?? WARMUP_TIME.MOVE_S

/**
 * The player's screens in order: each exercise's GIF moves (the general moves first, if any). The practice sets are
 * not screens: the finish screen lists them (warmup.practice).
 * → [{ kind: 'move', seconds, id, name, amount, gif, cue, exercise, note }]
 */
export function warmupSteps(warmup) {
  return warmup.moves.map((m) => ({ kind: 'move', seconds: moveSeconds(m.id), ...m }))
}

// ── the full-screen player's clock (pure; the component keeps the elapsed ms of the current step) ──
/** Seconds left on step `index` after `elapsedMs` on it (never below 0). */
export const stepRemaining = (steps, index, elapsedMs) =>
  Math.max(0, Math.ceil(steps[index].seconds - Math.max(0, elapsedMs) / 1000))
/** Seconds left in the whole warm-up: what's left of this step + every step after it. */
export const totalRemaining = (steps, index, elapsedMs) =>
  stepRemaining(steps, index, elapsedMs) + steps.slice(index + 1).reduce((a, s) => a + s.seconds, 0)
/** "1:05" */
export const formatClock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`

// ── "done today" on this device only (key = the session's exercises) ──
const doneKey = (userId, date) => `mf_warmup_done:${userId ?? 'guest'}:${date}`
export function isWarmupDone(userId, date, sessionKey) {
  try { return (JSON.parse(localStorage.getItem(doneKey(userId, date)) || '[]')).includes(sessionKey) } catch { return false }
}
export function markWarmupDone(userId, date, sessionKey) {
  try {
    const k = doneKey(userId, date)
    const list = JSON.parse(localStorage.getItem(k) || '[]')
    if (!list.includes(sessionKey)) localStorage.setItem(k, JSON.stringify([...list, sessionKey]))
  } catch { /* private mode: the warm-up still works, it just isn't remembered */ }
}
