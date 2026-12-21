/**
 * Joint Health load rules — SIMPLE version (2026-12-09). Pure, except the small device-note helpers at the bottom
 * (localStorage, per user). The engine, setTracker, the joint risk SCORE and the saved plan never change.
 *
 * Per joint (knee, spine, shoulder — INJURY_EXERCISE_REGIONS, the one exercise → joint map), by its SCORE level
 * (14 days, 7-day half-life; Low ≤ 30 < Medium ≤ 60 < High):
 *   Low / no data   the default plan, no pop-up
 *   Medium          its exercises get the Medium load rule: same sets, −2 reps (min 5) (constants INJURY_LOAD)
 *   High            its exercises are paused, with alternatives that don't load it; the pause ends when the score
 *                   drops below High (backend app/injury/coaching.paused_regions: `ends` = the latest day by itself)
 * Outside a session (Today's Workout, My Plan, Workout Setup before Start) the plan shows the SCORE level.
 *
 * Start check-in (StartCheckin): for the joints at Medium / High that the exercise loads, once per joint when the
 * exercise's first set of the day starts — "Your <joint> risk is <level>. How does it feel today?" Low / Medium / High.
 * The answer decides TODAY's session only (planLevel):
 *   the answer sets the level (score reset to the band start, 2026-12-09): Low → default · Medium → Medium rule ·
 *   High → paused until the score drops below High (or a later Start answers Low / Medium)
 *   skipped:       the score level (Medium → Medium rule, High → paused)
 * The target is locked for the day at the first set (later sets keep it; set progress depends on the target) — until a
 * saved session moves a loaded joint's score across a band: then the plan changes at once (lockHolds).
 */
import { INJURY_EXERCISE_REGIONS, INJURY_LOAD as L } from './constants'
import { exerciseWord, REGION_TITLE } from './injuryLibrary'

const RANK = { Low: 0, Medium: 1, High: 2 }
const PART = { knee: 'Knee', spine: 'Back', shoulder: 'Shoulder / elbow' }
const WORD = { knee: 'knee', spine: 'back', shoulder: 'shoulder' }
export const regionPart = (r) => PART[r] ?? r
export const regionWordOf = (r) => WORD[r] ?? r
export const FEELS = ['Low', 'Medium', 'High']
const above = (lv) => lv === 'Medium' || lv === 'High'

/** The worst score level among the joints this exercise loads: { level, region } (level null = no data). */
export function worstRegion(exercise, regions = {}) {
  let out = { level: null, region: null }
  for (const r of INJURY_EXERCISE_REGIONS[exercise] ?? []) {
    const lv = regions?.[r]?.level
    if (lv && (out.level == null || RANK[lv] > RANK[out.level])) out = { level: lv, region: r }
  }
  return out
}

const cutReps = (reps, n) => Math.max(Math.min(L.MIN_REPS, reps), reps - n)
const cutSets = (sets, n) => Math.max(Math.min(L.MIN_SETS, sets), sets - n)

/** The Medium load rule: same sets, −2 reps (min 5). */
export const mediumTarget = (t) => ({ ...t, reps: cutReps(t.reps, L.MEDIUM_REPS_CUT) })

/** "Track it as <exercise>" (a safer version of a paused planned exercise): −1 set and −2 reps (min 2 × 5). An approved
 *  Coach set cut already in the target counts as that set (the larger cut wins, they never add up). */
export function lighterTarget(t, approvedSetCut = 0) {
  const already = Math.abs(Math.min(0, approvedSetCut || 0))
  return { ...t, sets: cutSets(t.sets, Math.max(0, L.HIGH_SETS_CUT - already)), reps: cutReps(t.reps, L.HIGH_REPS_CUT) }
}

/**
 * Rule 3: a joint's level for TODAY's session from its score level and the Start answer ('Low' | 'Medium' | 'High' |
 * 'skipped' | null = not asked). Score reset (2026-12-09): an answer sets the joint's score to its band (backend
 * tracker.reset_of: another level → the band start; the same level keeps the score), so the level IS the answer — the
 * same before and after the body check reloads. Not asked / skipped → the score level; Low / no score → 'Low'.
 */
export function planLevel(score, answer = null) {
  if (!above(score)) return 'Low'
  return FEELS.includes(answer) ? answer : score
}

/** The joints to ask about at Start: loaded by the exercise, score Medium / High, not answered yet. */
export function askJoints(exercise, regions = {}, answers = {}) {
  return (INJURY_EXERCISE_REGIONS[exercise] ?? []).filter((r) => above(regions?.[r]?.level) && answers[r] == null)
}

/** Every loaded joint with its score level, the answer and today's plan level. */
export function jointsToday(exercise, regions = {}, answers = {}) {
  return (INJURY_EXERCISE_REGIONS[exercise] ?? []).map((r) => {
    const score = regions?.[r]?.level ?? null
    const answer = FEELS.includes(answers[r]) ? answers[r] : null
    return { region: r, score, answer, plan: planLevel(score, answers[r] ?? null) }
  })
}

export const shortDate = (d) => day(d)

/** "Set to Medium (31) by your check-in today (it was 67); workouts since then move it." — a score reset (r.reset). */
export function resetText(reset, todayStr = new Date().toLocaleDateString('en-CA')) {
  if (!reset) return ''
  const local = new Date(reset.at).toLocaleDateString('en-CA')
  const when = local === todayStr ? 'today' : `on ${day(local)}`
  return `Set to ${reset.feel} (${Math.round(reset.score)}) by your check-in ${when} (it was ${Math.round(reset.from_score)}); workouts since then move it.`
}
const day = (d) => { try { return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) } catch { return d } }

/** "form score 64 from your squat sessions" ('' when there is no score). */
export function causeText(g = {}) {
  if (!Number.isFinite(g?.score)) return ''
  return `form score ${Math.round(g.score)}${g.top_error?.exercise ? ` from your ${exerciseWord(g.top_error.exercise)} sessions` : ''}`
}

/** "Knee is Medium (form score 45 from your squat sessions)". */
export function levelWhy(regions, region) {
  const g = regions?.[region] ?? {}
  const cause = causeText(g)
  return `${regionPart(region)} is ${g.level}${cause ? ` (${cause})` : ''}`
}

/** What a joint's SCORE level does to the plan (Joint Health page): "Low: no change", "Medium: 2 fewer reps on …". */
export function planEffectText(region, level, exercises = []) {
  const on = exercises.filter((e) => (INJURY_EXERCISE_REGIONS[e] ?? []).includes(region)).map(exerciseWord)
  const list = on.length ? ` (${orList(on).replace(/ or /, ' and ')})` : ''
  if (level === 'High') return `High: ${regionWordOf(region)} exercises paused${list}`
  if (level === 'Medium') return `Medium: ${L.MEDIUM_REPS_CUT} fewer reps on ${regionWordOf(region)} exercises${list}`
  if (level === 'Low') return 'Low: no change to your plan'
  return null
}

/** The short tag on an affected exercise: "Lighter · shoulder Medium" / "Paused · shoulder High" (null = default). */
export function loadTag(load) {
  if (!load?.region) return null
  const lv = load.scoreLevel ?? load.level
  if (load.action === 'paused') return `Paused · ${regionWordOf(load.region)} ${lv}`
  if (load.action === 'medium' || (load.action === 'locked' && load.lockAction === 'medium')) return `Lighter · ${regionWordOf(load.region)} ${lv}`
  return null
}

/** The exercises (selectable) a pause key stops: a region → every exercise loading it. */
export const pausedExercises = (key, exercises) => exercises.filter((e) => (INJURY_EXERCISE_REGIONS[e] ?? []).includes(key))

/** The pause (if any) that stops an exercise: a joint it loads at High (backend `paused`, by score). */
export function pauseOf(paused, exercise) {
  if (!paused) return null
  const hit = (INJURY_EXERCISE_REGIONS[exercise] ?? []).find((r) => paused[r])
  return hit ? { key: hit, ...paused[hit] } : null
}

/**
 * Why a pause is on and how it ends:
 *   score:  "your knee form risk is High (form score 72); it ends when the score drops below High (a session with good
 *            form lowers it), at the latest on 22 Dec"
 *   answer: "your knee form risk is High (set by your check-in today); it ends when …"
 */
export function pauseWhy(pause) {
  if (!pause) return ''
  return pausesWhy([pause])
}

/** Every paused joint an exercise loads, in one sentence (score reset 2026-12-09: a High answer makes the score High):
 *  "your knee form risk is High (form score 67) and your back is High (set by your check-in today); it ends when the
 *  score drops below High or when you answer Low or Medium at a later Start, at the latest on 22 Dec". */
export function pausesWhy(pauses = []) {
  const ps = pauses.filter(Boolean)
  if (!ps.length) return ''
  const one = (p, i) => {
    const w = regionWordOf(p.key)
    const src = p.today || p.reset ? 'set by your check-in today' : Number.isFinite(p.score) ? `form score ${Math.round(p.score)}` : ''
    return `${i === 0 ? `your ${w} form risk` : `your ${w}`} is High${src ? ` (${src})` : ''}`
  }
  const ends = ps.map((p) => p.ends).filter(Boolean).sort().at(-1)
  const it = ps.length > 1 ? 'the pause ends when both scores drop' : 'it ends when the score drops'
  const list = ps.length < 2 ? one(ps[0], 0) : `${ps.slice(0, -1).map(one).join(', ')} and ${one(ps.at(-1), ps.length - 1)}`
  return `${list}; ${it} below High or when you answer Low or Medium at a later Start${ends ? `, at the latest on ${day(ends)}` : ''}`
}

/** "A", "A or B", "A, B, C or D". */
export const orList = (xs = []) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`)

/** Round 2 #7: "Based on 7 sessions in 14 days (1 shorter than 20 s and 1 with no attempt of its exercise left out)". */
export function basedOnText(data) {
  const n = data?.sessions_used ?? 0
  const out = [data?.sessions_skipped ? `${data.sessions_skipped} shorter than 20 s` : null,
    data?.sessions_no_joint ? `${data.sessions_no_joint} with no attempt of its exercise` : null].filter(Boolean)
  return `Based on ${n} session${n === 1 ? '' : 's'} in 14 days${out.length ? ` (${out.join(' and ')} left out)` : ''}`
}

const vol = (t) => `${t.sets} × ${t.reps}`

/**
 * Today's load for one exercise.
 * @param o.exercise  exercise key
 * @param o.target    today's plan target { sets, reps, rest_s } (Coach-approved changes included) | null
 * @param o.regions   body check regions { knee: { level, score, top_error }, … } (levels from the SCORE)
 * @param o.answers   the Start check-in's answers per joint for this session: { knee: 'Low' | 'Medium' | 'High' |
 *                    'skipped' } — none outside a session (the plan then shows the score level)
 * @param o.lock      today's lock for this exercise ({ target, level, region, action, reason }) | null
 * @returns { action: 'normal'|'medium'|'paused'|'locked', level (today's plan level), scoreLevel, region, answer,
 *            target, reason, ask }
 */
export function todayLoad({ exercise, target = null, regions = {}, answers = {}, lock = null }) {
  const joints = jointsToday(exercise, regions, answers)
  // the joint that decides: the highest plan level today, then the highest score level
  const worst = joints.reduce((a, j) => (a == null || RANK[j.plan] > RANK[a.plan]
    || (RANK[j.plan] === RANK[a.plan] && RANK[j.score ?? 'Low'] > RANK[a.score ?? 'Low']) ? j : a), null)
  const ask = askJoints(exercise, regions, answers)
  const base = { level: worst?.plan ?? null, scoreLevel: worst?.score ?? null, region: above(worst?.score) ? worst.region : null,
    answer: worst?.answer ?? null, target, reason: null, ask }
  if (lockHolds(lock, joints)) {
    return { ...base, action: 'locked', lockAction: lock.action ?? null, level: lock.level ?? null, region: lock.region ?? null,
      scoreLevel: lock.scoreLevel ?? lock.level ?? null, target: lock.target, reason: lock.reason ?? null }
  }
  if (!worst || !above(worst.score)) return { ...base, action: 'normal' }
  const head = levelWhy(regions, worst.region)
  const said = worst.answer ? `; you said it feels ${worst.answer} today` : ''
  if (worst.plan === 'High') {
    const why = `${head}${said}: paused until the score drops below High`
    return { ...base, action: 'paused', target: null, reason: why }
  }
  if (worst.plan === 'Medium') {
    const t = target ? mediumTarget(target) : null
    return { ...base, action: 'medium', target: t,
      reason: t && vol(t) !== vol(target) ? `${head}${said}: ${vol(t)} today instead of ${vol(target)}` : `${head}${said}: no increases today` }
  }
  return { ...base, action: 'normal', reason: `${head}${said}: the full plan today` }
}

/** A lock holds only while every loaded joint's SCORE level is the one it was made with: a saved session that moves a
 *  score across a band changes the plan at once (a lock from an older app version, without `scores`, never holds). */
export const lockHolds = (lock, joints) => !!lock?.target && !!lock.scores
  && joints.every((j) => (lock.scores[j.region] ?? null) === (j.score ?? null))

/** The score levels a lock is made with: { knee: 'Medium', spine: null } — AFTER today's answers (an answer resets
 *  the joint's score to its band), so the lock still holds once the body check reloads with the reset score. */
export const lockScores = (exercise, regions = {}, answers = {}) => Object.fromEntries((INJURY_EXERCISE_REGIONS[exercise] ?? [])
  .map((r) => [r, FEELS.includes(answers?.[r]) ? answers[r] : regions?.[r]?.level ?? null]))

/**
 * One planned exercise as Today's Workout / My Plan shows it — the SCORE level (no answers) or today's lock, with the
 * same numbers as Workout Setup: { action, target, reason, tag, pause }. `volume` = the exercise's plan volume.
 */
export function todayRow({ exercise, volume = null, regions = {}, paused = {}, today, notes = null }) {
  const target = volume ? { sets: volume.sets, reps: volume.reps, rest_s: volume.rest_s } : null
  const load = todayLoad({ exercise, target, regions, lock: lockFor(notes, today, exercise) })
  const pause = load.action === 'paused' ? pauseOf(paused, exercise) ?? { key: load.region, score: regions?.[load.region]?.score ?? null } : null
  return { ...load, tag: loadTag(load), pause }
}

/** Custom / 60-s targets aren't adjusted: the reason line says so. */
export function customReason(load) {
  if (!above(load?.scoreLevel ?? load?.level)) return null
  return `${regionPart(load.region)} is ${load.scoreLevel ?? load.level}: your custom target isn't changed, so keep it lighter today`
}

// ── days ──────────────────────────────────────────────────────────────────────
export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// ── device notes (this device only; no migration) ─────────────────────────────
//   { locks: { date: { exercise: { target, level, region, action, reason, answers } } },
//     moved: [{ exercise, from, to }] (read only: older app versions moved a painful exercise to tomorrow),
//     swaps: { group_id: { from, to, date } } }
export const emptyNotes = () => ({ locks: {}, moved: [], swaps: {} })

/** Exercises moved to this day. */
export const movedTo = (notes, date) => (notes?.moved ?? []).filter((m) => m.to === date).map((m) => m.exercise)

/** Today's schedule plus the exercises moved to it ("Moved from yesterday"). A rest day becomes a workout day for them. */
export function withMoved(schedule, moved = [], names = {}) {
  if (!schedule || !moved.length) return schedule
  const have = new Set(schedule.isRest ? [] : schedule.exercises.map((e) => e.key))
  const extra = moved.filter((k) => !have.has(k)).map((k) => ({ key: k, name: names[k] ?? k, volume: schedule.volume, moved: true }))
  if (!extra.length) return schedule
  return schedule.isRest
    ? { ...schedule, isRest: false, dayName: 'Moved from yesterday', exercises: extra }
    : { ...schedule, exercises: [...schedule.exercises, ...extra] }
}

export const lockFor = (notes, date, exercise) => notes?.locks?.[date]?.[exercise] ?? null
export function addLock(notes, date, exercise, lock) {
  const n = notes ?? emptyNotes()
  if (lockFor(n, date, exercise)) return n                     // locked once, at the first set
  return { ...n, locks: { ...n.locks, [date]: { ...(n.locks[date] ?? {}), [exercise]: lock } } }
}
export function addSwap(notes, groupId, swap) {
  const n = notes ?? emptyNotes()
  return { ...n, swaps: { ...n.swaps, [groupId]: swap } }
}
/** The swap of a saved session (by its group id), else null. */
export const swapOf = (notes, groupId) => (groupId && notes?.swaps?.[groupId]) || null

/** Drop notes older than NOTES_KEEP_DAYS. */
export function prune(notes, today) {
  const n = notes ?? emptyNotes()
  const lo = addDays(today, -L.NOTES_KEEP_DAYS)
  return {
    locks: Object.fromEntries(Object.entries(n.locks ?? {}).filter(([d]) => d >= lo)),
    moved: (n.moved ?? []).filter((m) => m.to >= lo),
    swaps: Object.fromEntries(Object.entries(n.swaps ?? {}).filter(([, s]) => (s.date ?? '') >= lo)),
  }
}

const userId = (storage) => {
  try { return JSON.parse(storage.getItem('motionforge_user') || 'null')?.id ?? 'anon' } catch { return 'anon' }
}
export const notesKey = (storage) => `mf_injury_today:${userId(storage)}`
export function readLoadNotes(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return emptyNotes()
  try { return { ...emptyNotes(), ...(JSON.parse(storage.getItem(notesKey(storage)) || 'null') ?? {}) } } catch { return emptyNotes() }
}
export function writeLoadNotes(notes, today, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return
  try { storage.setItem(notesKey(storage), JSON.stringify(prune(notes, today))) } catch { /* storage unavailable */ }
}

/** "Knee: form score 64 from your squat sessions" — where the overall level comes from (null at Low / no data). */
export function overallSourceText(data) {
  const src = data?.overall?.source
  if (!src || !data.regions?.[src.region]) return null
  return `${REGION_TITLE[src.region]}: ${causeText(data.regions[src.region])}`
}
