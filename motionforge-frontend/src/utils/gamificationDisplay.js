/**
 * Formatting for gamification data from the backend (no React, no XP maths — the backend
 * computes every number; these only turn them into labels).
 */
import { GAMIFICATION } from './constants'
import { relativeTime, parseTime } from './sessionDisplay'

export const PERIOD_TABS = [
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All Time' },
]
const PERIOD_WORD = { week: 'this week', month: 'this month', all: 'yet' }
export const periodXpLabel = (period) => ({ week: 'XP this week', month: 'XP this month', all: 'Total XP' }[period] ?? 'XP')

export const fmtXp = (n) => (n ?? 0).toLocaleString('en-US')

/** "296 / 900 XP" — progress WITHIN the current level (the bar uses level_progress_percent). */
export const levelProgressLabel = (g) => `${fmtXp(g.xp_into_level)} / ${fmtXp(g.xp_level_span)} XP`
export const toNextLevelLabel = (g) => `${fmtXp(g.xp_to_next_level)} XP to Level ${g.level + 1}`

/** Locked badge progress line, e.g. "32/50 clean squats", "Best 89% / 95%". */
export function badgeProgressLabel(b) {
  if (b.key === 'perfect_form') return `Best ${b.progress}% / ${b.target}%`
  return `${b.progress}/${b.target} ${b.unit}`
}

export const earnedLabel = (iso, now = new Date()) => (iso ? `Earned ${relativeTime(iso, now).replace(/^Just now$/, 'just now')}` : '')

/** "Ends in 3 days" / "Ends in 5 hours" / "Ends soon". */
export function endsInLabel(iso, now = new Date()) {
  const ms = parseTime(iso) - now
  if (!(ms > 0)) return 'Ended'
  const h = ms / 3_600_000
  if (h < 1) return 'Ends soon'
  if (h < 24) return `Ends in ${Math.ceil(h)} ${Math.ceil(h) === 1 ? 'hour' : 'hours'}`
  const d = Math.ceil(h / 24)
  return `Ends in ${d} ${d === 1 ? 'day' : 'days'}`
}

/** What the rank card says for the selected tab. */
export function rankCardText(me, period) {
  if (!me) return ''
  if (me.hidden) return "You're hidden from the leaderboard. Turn on to see your rank"
  if (me.rank == null) return period === 'all' ? 'Not ranked yet: complete a workout to join' : `No XP ${PERIOD_WORD[period]} yet: complete a workout to get ranked`
  if (me.percentile == null || me.ranked_users < GAMIFICATION.PERCENTILE_MIN_USERS) return `#${me.rank} of ${me.ranked_users} athletes`
  return `Top ${me.percentile}% of all users`
}

/** The user's own row, built from `me` (for pinning below the visible rows). */
export const meRow = (me) => ({
  rank: me.rank, display_name: me.display_name, initials: me.initials, level: me.level, xp: me.xp,
  trend: me.trend, is_you: true,
})

/**
 * Ranking preview (Gamification page): top 5; if you're ranked below them → top 4, "…", your
 * row with your real rank. Hidden → top 5 + note. Not ranked → top 5 + note.
 * → { rows: [row | { gap: true }], note: null | 'hidden' | 'not_ranked' }
 */
export function rankingPreview(data, n = GAMIFICATION.PREVIEW_ROWS) {
  const rows = data?.rows ?? []
  const me = data?.me
  if (!me) return { rows: rows.slice(0, n), note: null }
  if (me.hidden) return { rows: rows.slice(0, n), note: 'hidden' }
  if (me.rank == null) return { rows: rows.slice(0, n), note: 'not_ranked' }
  const top = rows.slice(0, n)
  if (top.some((r) => r.is_you)) return { rows: top, note: null }
  return { rows: [...rows.slice(0, n - 1), { gap: true }, meRow(me)], note: null }
}

/** Full list: loaded rows, plus your row pinned at the bottom when it isn't loaded. */
export function leaderboardRows(rows, me) {
  if (!me || me.hidden || me.rank == null || rows.some((r) => r.is_you)) return rows
  return [...rows, { gap: true }, meRow(me)]
}

/** In-app toasts after a session sync, honouring the Notification settings. */
export function gamificationToasts(events, settings = {}) {
  if (!events || events.status !== 'awarded') return []
  const on = (k) => settings[k] !== false
  const out = []
  if (events.leveled_up && on('level_up')) {
    out.push({ kind: 'level', title: `Level ${events.level_after}!`, text: `You're now ${events.level_title}` })
  }
  if (on('badge_unlocked')) {
    for (const b of events.new_badges ?? []) out.push({ kind: 'badge', title: `Badge unlocked: ${b.name}`, text: `+${b.xp_reward} XP` })
  }
  if (on('challenge_completed')) {
    for (const c of events.completed_challenges ?? []) out.push({ kind: 'challenge', title: `Challenge complete: ${c.title}`, text: `+${c.xp_reward} XP` })
  }
  return out
}

const PART_LABELS = [['base', 'Base'], ['rep_xp', 'Reps ≥ 90%'], ['perfect_set_xp', 'Clean set'], ['perfect_session_xp', 'Perfect session']]

/**
 * The summary's XP state, from the session's gamification_events (backend) and sync state.
 * → { state: 'not_eligible' | 'pending' | 'failed' | 'awarded' | 'unavailable', ... }
 */
export function summaryXp({ eligible, events, syncState }) {
  if (!eligible) return { state: 'not_eligible', headline: 'No XP', text: 'No XP: no valid reps this session' }
  if (syncState === 'failed') return { state: 'failed', headline: 'No XP yet', text: "This session couldn't be saved to your account, so it can't earn XP" }
  if (syncState === 'pending' || !events || events.status === 'pending') {
    return { state: 'pending', headline: 'XP pending', text: 'XP will be added when your session syncs' }
  }
  if (events.status !== 'awarded') return { state: 'unavailable', headline: 'No XP', text: 'No XP was awarded for this session' }
  const bd = events.breakdown ?? {}
  const parts = PART_LABELS.filter(([k]) => bd[k]).map(([k, label]) => `${label} ${bd[k]}`)
  return {
    state: 'awarded', headline: `+${fmtXp(events.xp_earned)} XP`, total: events.total_xp_earned,
    text: parts.join(' + ') + (bd.capped ? ' (daily XP cap reached)' : ''),
    levelUp: events.leveled_up ? { level: events.level_after, title: events.level_title } : null,
    badges: events.new_badges ?? [], challenges: events.completed_challenges ?? [],
  }
}
