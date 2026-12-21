/**
 * Weekly levels (Checkpoint 6b) — mirrors motionforge-backend/app/coach/levels.py (the backend decides; this only
 * shows them and applies the sets to the plan). DESIGN CHOICES:
 *   start 3 sessions / week, 2 sets, a rest day between · build 4 sessions, 3 sets · strong 5 sessions, 3–4 sets
 * Only for users with the nutrition layer ON and the Guided style (preferences.levels_active).
 */
export const LEVELS = {
  start: { n: 1, sessions: 3, sets: [2, 2], label: 'Start' },
  build: { n: 2, sessions: 4, sets: [3, 3], label: 'Build' },
  strong: { n: 3, sessions: 5, sets: [3, 4], label: 'Strong' },
}
export const LEVEL_BY_N = { 1: 'start', 2: 'build', 3: 'strong' }

export const levelSets = (level, planSets) => {
  const l = LEVELS[level]
  return l ? Math.min(Math.max(planSets, l.sets[0]), l.sets[1]) : planSets
}

/** The plan's volume with the level's sets (reps and rest unchanged). */
export function applyLevel(vol, level) {
  if (!vol || !LEVELS[level]) return vol
  const sets = levelSets(level, vol.sets)
  return sets === vol.sets ? vol : { ...vol, sets, label: `${sets} × ${vol.reps}`, levelSets: { level, base: vol.sets } }
}

export const levelText = (level) => {
  const l = LEVELS[level]
  // training days (2026-12-09): the level changes the sets only; the user's own workout days stay
  return l ? `${l.label} · ${l.sets[0] === l.sets[1] ? l.sets[0] : `${l.sets[0]}–${l.sets[1]}`} sets per exercise` : ''
}

/** "Level 2 → 3" values of a level change → names. */
export const levelName = (n) => LEVELS[LEVEL_BY_N[n]]?.label ?? String(n)

/** The weekly review's outcomes (labels for the card). */
export const OUTCOME = {
  reduce: { label: 'Ease off', tone: 'neutral' },
  simplify: { label: 'Simplify', tone: 'neutral' },
  calories: { label: 'Calories', tone: 'neutral' },
  progress: { label: 'Progress', tone: 'lime' },
  keep: { label: 'Keep going', tone: 'neutral' },
}
export const WHY = [['time', 'No time'], ['tired', 'Too tired'], ['pain', 'Something hurt'], ['motivation', 'Motivation'], ['other', 'Other']]

/** The weekly review before the user's first full plan week (backend `first_review_on`, local "YYYY-MM-DD"):
 *  no suggestion yet — never a judgement of a week before the account existed. */
export function firstReviewText(isoDate) {
  const d = isoDate ? new Date(`${isoDate}T12:00:00`) : null
  const day = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }) : null
  return day
    ? `Your first weekly review is on ${day}, after your first full week. Do your plan workouts until then.`
    : 'Your first weekly review comes after your first full week. Do your plan workouts until then.'
}
