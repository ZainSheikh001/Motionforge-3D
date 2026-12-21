/**
 * Adaptive Coach overlay: the plan's generated sets × reps per exercise, plus the changes the user
 * APPROVED (backend plan_adjustments), within hard bounds. Pure — the engine never sees it; it only
 * changes the target numbers My Plan shows and Workout Setup's "Today's plan" passes on.
 *
 *   applyDeltas({ sets: 3, reps: 10, … }, { sets: 0, reps: 2 }, [8, 12]) → { sets: 3, reps: 12, adjusted: {…} }
 *
 * Approved changes are cached per user in localStorage (mf_plan_adjustments) by services/coachService
 * so the plan shows them offline too.
 */
export const PLAN_ADJ_KEY = 'mf_plan_adjustments'
export const SETS_RANGE = [2, 5]
export const STEP = { sets: 1, reps: 2 }

/** [min, max] reps over a level's weeks in a volume table (GYM_WEEK_VOLUMES / ATHLETE_WEEK_VOLUMES). */
export function repsBand(table, level) {
  const rows = table[level] || table.intermediate
  const reps = rows.map((r) => r.reps)
  return [Math.min(...reps), Math.max(...reps)]
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** The generated volume with the approved deltas, kept inside sets 2–5 and the reps band. */
export function applyDeltas(vol, deltas, band) {
  if (!vol) return vol
  const ds = deltas?.sets ?? 0
  const dr = deltas?.reps ?? 0
  if (!ds && !dr) return vol
  const sets = clamp(vol.sets + ds, SETS_RANGE[0], Math.max(SETS_RANGE[1], vol.sets))
  const reps = clamp(vol.reps + dr, Math.min(band[0], vol.reps), Math.max(band[1], vol.reps))
  if (sets === vol.sets && reps === vol.reps) return vol
  return { ...vol, sets, reps, label: `${sets} × ${reps}`, adjusted: { sets: sets - vol.sets, reps: reps - vol.reps, base: { sets: vol.sets, reps: vol.reps } } }
}

const userId = (storage) => {
  try { return JSON.parse(storage.getItem('motionforge_user') || 'null')?.id ?? null } catch { return null }
}

/** The weekly level from the cached preferences (Checkpoint 6b): null unless levels are active. */
export function readLevel(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return null
  try {
    const p = JSON.parse(storage.getItem(`mf_preferences:${userId(storage) ?? 'anon'}`) || 'null')
    return p?.levels_active ? p.level : null
  } catch { return null }
}

/** Approved deltas of the signed-in user: { exercise: { sets, reps } } ({} when none / another user). */
export function readPlanDeltas(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {}
  try {
    const c = JSON.parse(storage.getItem(PLAN_ADJ_KEY) || 'null')
    return c && c.uid === userId(storage) ? (c.deltas ?? {}) : {}
  } catch { return {} }
}

export function writePlanDeltas(deltas, storage = typeof localStorage !== 'undefined' ? localStorage : null, holds = undefined) {
  if (!storage) return
  try {
    const prev = JSON.parse(storage.getItem(PLAN_ADJ_KEY) || 'null')
    const keep = holds === undefined && prev?.uid === userId(storage) ? prev.holds : holds
    storage.setItem(PLAN_ADJ_KEY, JSON.stringify({ uid: userId(storage), deltas: deltas ?? {}, holds: keep ?? {} }))
  } catch { /* storage unavailable */ }
}

/** Injury module R1: exercises kept at an earlier level by an approved level up ({ exercise: { level, region } }). */
export function readHolds(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {}
  try {
    const c = JSON.parse(storage.getItem(PLAN_ADJ_KEY) || 'null')
    return c && c.uid === userId(storage) ? (c.holds ?? {}) : {}
  } catch { return {} }
}

/** The body check last seen on this device: { region: level } ({} when none). */
export function readRegionLevels(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {}
  try {
    const b = JSON.parse(storage.getItem(`mf_body_check:${userId(storage) ?? 'anon'}`) || 'null')
    return Object.fromEntries(Object.entries(b?.regions ?? {}).map(([r, v]) => [r, v?.level ?? null]))
  } catch { return {} }
}

/** R1: the level this exercise's volume uses — the held (earlier) level while its region is still Medium or High. */
export function heldLevel(exercise, level, holds, regionLevels) {
  const h = holds?.[exercise]
  return h && ['Medium', 'High'].includes(regionLevels?.[h.region]) ? h.level : level
}

/** "+2 reps" / "−1 set" */
export function deltaText(field, delta) {
  const n = Math.abs(delta)
  const unit = field === 'sets' ? (n === 1 ? 'set' : 'sets') : (n === 1 ? 'rep' : 'reps')
  return `${delta > 0 ? '+' : '−'}${n} ${unit}`
}
