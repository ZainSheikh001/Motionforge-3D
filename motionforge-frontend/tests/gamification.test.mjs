// Gamification frontend: the store is invalidated (and the session's events kept) after a save
// syncs; the summary renders level-up / badges / challenges from gamification_events; pending
// sync message; empty / new-user states; ranking preview + rank card rules; toasts honour the
// notification settings. The backend computes every number — these only check rendering.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createGamificationStore, applySessionSynced } from '../src/store/gamificationStore.js'
import { createSessionOutbox } from '../src/services/sessionOutbox.js'
import {
  summaryXp, rankingPreview, leaderboardRows, rankCardText, gamificationToasts, levelProgressLabel, toNextLevelLabel,
  badgeProgressLabel, endsInLabel, periodXpLabel, PERIOD_TABS,
} from '../src/utils/gamificationDisplay.js'
import { summaryView } from '../src/utils/sessionScoring.js'
import SessionSummaryContent from '../src/components/workout/SessionSummaryContent.jsx'
import { LevelCard, RankingList, BadgeCard, ChallengeCard } from '../src/components/gamification/GamificationParts.jsx'
import NextGoalCard from '../src/components/ui/NextGoalCard.jsx'

const memStorage = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
}
const html = (el) => renderToString(createElement(MemoryRouter, null, el))
const text = (h) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const EVENTS = {
  eligible: true, status: 'awarded', source: 'session', xp_earned: 190, total_xp_earned: 590,
  breakdown: { base: 50, rep_xp: 40, perfect_set_xp: 0, perfect_session_xp: 100 },
  level_before: 1, level_after: 2, leveled_up: true, level_title: 'Beginner',
  new_badges: [{ key: 'first_session', name: 'First Session', description: 'Complete your first workout', icon: 'star', xp_reward: 100 }],
  completed_challenges: [{ key: 'volume_150', title: 'Volume Week', xp_reward: 300 }],
}

// ── store ────────────────────────────────────────────────────────────────────
test('store: cached for 60 s, invalidated after a session syncs, events kept per session', async () => {
  const storage = memStorage()
  const store = createGamificationStore(storage)
  let calls = 0
  const fetcher = async () => { calls++; return { data: { level: 1 } } }
  await store.getState().load('me?tz=UTC', fetcher)
  await store.getState().load('me?tz=UTC', fetcher)
  assert.equal(calls, 1)                                   // cached

  // the real outbox, with the same onSynced wiring as services/sessionService.js
  const outbox = createSessionOutbox({
    send: async () => ({ id: 'srv-1', gamification_events: EVENTS }),
    storage: memStorage(), storageKey: () => 'outbox',
    onSynced: (record, session) => applySessionSynced(store, record, session),
  })
  const v0 = store.getState().version
  const res = await outbox.save({ client_session_id: 'cid-1', exercise_type: 'squat' })
  assert.equal(res.synced, true)
  assert.equal(store.getState().version, v0 + 1)
  assert.deepEqual(store.getState().entries, {})
  assert.equal(store.getState().events['cid-1'].xp_earned, 190)
  await store.getState().load('me?tz=UTC', fetcher)
  assert.equal(calls, 2)                                   // refetched after the save
  // survives a reload (persisted)
  assert.equal(createGamificationStore(storage).getState().events['cid-1'].total_xp_earned, 590)
})

test('store: a failed send does not invalidate or record anything', async () => {
  const store = createGamificationStore(memStorage())
  const outbox = createSessionOutbox({
    send: async () => { throw Object.assign(new Error('offline'), {}) },
    storage: memStorage(), storageKey: () => 'outbox',
    onSynced: (record, session) => applySessionSynced(store, record, session),
  })
  await outbox.save({ client_session_id: 'cid-2' })
  assert.equal(store.getState().version, 0)
  assert.equal(store.getState().events['cid-2'], undefined)
})

// ── summary XP ───────────────────────────────────────────────────────────────
const record = {
  client_session_id: 'cid-1', exercise_type: 'squat', outcome: 'completed', reps_valid: 8, reps_rejected: 0,
  accuracy_avg: 92, active_seconds: 60, duration_seconds: 70, rejected_reasons: {}, error_counts: {},
  mismatch_episodes: [], reps: [], injury: null, started_at: '2026-10-14T10:00:00Z',
}
const renderSummary = (rec, xp) => {
  const view = summaryView(rec)
  return html(createElement(SessionSummaryContent, { record: rec, view, exerciseName: 'Squat', planEntry: null, syncState: null, xp }))
}

test('summary renders level-up, new badges and completed challenges from gamification_events', () => {
  const xp = summaryXp({ eligible: true, events: EVENTS, syncState: null })
  const h = renderSummary(record, xp)
  const t = text(h)
  assert.ok(h.includes('data-testid="level-up"') && t.includes('You reached Level 2'))
  assert.ok(t.includes('+190 XP'))
  // the backend's breakdown, one row per part
  for (const part of ['Base +50', 'Reps ≥ 90% +40', 'Perfect session +100']) assert.ok(t.includes(part), part)
  assert.ok(h.includes('data-testid="badge"') && t.includes('New badge: First Session'))
  assert.ok(h.includes('data-testid="challenge-done"') && t.includes('Challenge complete: Volume Week'))
  assert.equal(text(h.split('data-testid="stat-XP Earned"')[1].split('</p>')[0].replace(/^[^>]*>/, '')).trim(), '+590')
  // XP, badges and challenges are never shown as an estimate: the only "estimate" on the summary is the calorie line
  assert.match(t, /≈ \d+ kcal burned \(estimate\)/)
  assert.ok(!t.replace(/≈ \d+ kcal burned \(estimate\)/g, '').includes('estimate'))
})

test('summary: pending sync → "XP will be added when your session syncs", no numbers', () => {
  for (const [events, syncState] of [[null, 'pending'], [null, null], [{ status: 'pending' }, null]]) {
    const xp = summaryXp({ eligible: true, events, syncState })
    assert.equal(xp.state, 'pending')
    const t = text(renderSummary(record, xp))
    assert.ok(t.includes('XP will be added when your session syncs'))
    assert.ok(!/\+\d+ XP/.test(t))
  }
  assert.equal(summaryXp({ eligible: true, events: null, syncState: 'failed' }).state, 'failed')
})

test('summary: not completed → "No XP: no valid reps", even if events exist', () => {
  const xp = summaryXp({ eligible: false, events: EVENTS, syncState: null })
  const h = renderSummary({ ...record, outcome: 'needs_work', reps_valid: 0, reps_rejected: 5, accuracy_avg: 40 }, xp)
  assert.ok(text(h).includes('No XP: no valid reps this session'))
  assert.ok(!h.includes('data-testid="level-up"') && !h.includes('data-testid="badge"'))
})

// ── new user / empty states ──────────────────────────────────────────────────
const NEW_USER = {
  xp_points: 0, level: 1, level_title: 'Beginner', current_level_xp: 0, next_level_xp: 500, xp_into_level: 0,
  xp_level_span: 500, xp_to_next_level: 500, level_progress_percent: 0, current_streak: 0, best_streak: 0,
}

test('level card: progress within the level, numbers from the API', () => {
  const t = text(html(createElement(LevelCard, { g: NEW_USER })))
  assert.ok(t.includes('Beginner') && t.includes('0 / 500 XP') && t.includes('500 XP to Level 2'))
  const g = { ...NEW_USER, xp_points: 2896, level: 5, level_title: 'Active Mover', current_level_xp: 2600, next_level_xp: 3500,
    xp_into_level: 296, xp_level_span: 900, xp_to_next_level: 604, level_progress_percent: 32.9, current_streak: 4 }
  assert.equal(levelProgressLabel(g), '296 / 900 XP')
  assert.equal(toNextLevelLabel(g), '604 XP to Level 6')
  const t2 = text(html(createElement(LevelCard, { g })))
  assert.ok(t2.includes('2,896') && t2.includes('Level 5') && t2.includes('296 / 900 XP') && !t2.includes('Level 52896'))
  // loading → skeleton, no numbers
  assert.ok(!/\d+ XP to Level/.test(text(html(createElement(LevelCard, { g: null, loading: true })))))
})

test('next goal card renders the API goal; no sample data without one', () => {
  const goal = { key: 'no_knee_valgus', name: 'No Knee Valgus', xp_reward: 500, progress_percent: 64 }
  const t = text(html(createElement(NextGoalCard, { goal, message: 'Complete 18 more clean squats to earn the No Knee Valgus badge and 500 XP' })))
  assert.ok(t.includes('No Knee Valgus') && t.includes('+500 XP') && t.includes('64%') && t.includes('18 more clean squats'))
  const first = text(html(createElement(NextGoalCard, { goal: null, message: 'Complete your first workout to earn 100 XP and your first badge' })))
  assert.ok(first.includes('first workout') && !first.includes('No Knee Valgus') && !first.includes('64%'))
})

test('badges: locked progress label, earned date', () => {
  const locked = { key: 'no_knee_valgus', name: 'No Knee Valgus', description: 'x', icon: 'shield', xp_reward: 500, earned: false,
    progress: 32, target: 50, progress_percent: 64, unit: 'clean squats' }
  assert.equal(badgeProgressLabel(locked), '32/50 clean squats')
  assert.equal(badgeProgressLabel({ ...locked, key: 'perfect_form', progress: 89, target: 95 }), 'Best 89% / 95%')
  const now = new Date('2026-10-14T12:00:00Z')
  const earned = text(html(createElement(BadgeCard, { b: { ...locked, earned: true, earned_at: '2026-10-11T12:00:00Z' }, now })))
  assert.ok(earned.includes('Earned 3 days ago'))
  assert.ok(text(html(createElement(BadgeCard, { b: locked }))).includes('32/50 clean squats'))
})

test('challenge card: hint, progress and "Ends in"', () => {
  const c = { id: '1', key: 'clean_knees_30', title: 'Clean Knees', description: 'Valid squat reps with no knees caving in',
    xp_reward: 300, progress: 24, target: 30, progress_percent: 80, status: 'active', hint: 'Almost there — 6 more to go',
    ends_at: '2026-10-18T19:00:00Z' }
  const t = text(html(createElement(ChallengeCard, { c, big: true, now: new Date('2026-10-15T19:00:00Z') })))
  assert.ok(t.includes('Clean Knees') && t.includes('Almost there — 6 more to go') && t.includes('24/30') && t.includes('Ends in 3 days'))
  assert.equal(endsInLabel('2026-10-15T20:30:00Z', new Date('2026-10-15T19:00:00Z')), 'Ends in 2 hours')
})

// ── rankings ─────────────────────────────────────────────────────────────────
const row = (rank, name, xp, extra = {}) => ({ rank, display_name: name, initials: name.slice(0, 2).toUpperCase(), level: 1, xp, trend: 'same', is_you: false, ...extra })
const ME = (o = {}) => ({ rank: 9, xp: 120, level: 1, display_name: 'Zain H.', initials: 'ZH', hidden: false, percentile: null, ranked_users: 12, trend: 'up', ...o })

test('ranking preview: top 5, else top 4 + … + you; hidden / not ranked notes', () => {
  const rows = [row(1, 'Ali R.', 900), row(2, 'Sara K.', 800), row(3, 'Omar', 700), row(4, 'Hira M.', 600), row(5, 'Bilal T.', 500)]
  const inTop = rankingPreview({ rows: [...rows.slice(0, 2), { ...rows[2], is_you: true }, ...rows.slice(3)], me: ME({ rank: 3 }) })
  assert.equal(inTop.rows.length, 5)
  const outside = rankingPreview({ rows, me: ME() })
  assert.deepEqual(outside.rows.map((r) => r.gap ? '…' : r.rank), [1, 2, 3, 4, '…', 9])
  assert.equal(outside.rows.at(-1).display_name, 'Zain H.')
  assert.equal(rankingPreview({ rows, me: ME({ hidden: true, rank: null }) }).note, 'hidden')
  assert.equal(rankingPreview({ rows, me: ME({ rank: null }) }).note, 'not_ranked')
  // the list never says "You (You)" — your display name + "(You)"
  const t = text(html(createElement(RankingList, { rows: outside.rows })))
  assert.ok(t.includes('Zain H. (You)') && !t.includes('You (You)'))
  // full list pins your row when it isn't loaded
  assert.deepEqual(leaderboardRows(rows, ME()).map((r) => r.gap ? '…' : r.rank), [1, 2, 3, 4, 5, '…', 9])
  assert.equal(leaderboardRows(rows, ME({ hidden: true, rank: null })).length, 5)
})

test('rank card text per tab: #N of M, Top X%, hidden, no XP yet', () => {
  assert.equal(rankCardText(ME({ rank: 3, ranked_users: 6 }), 'week'), '#3 of 6 athletes')
  assert.equal(rankCardText(ME({ rank: 3, ranked_users: 40, percentile: 8 }), 'month'), 'Top 8% of all users')
  assert.match(rankCardText(ME({ hidden: true, rank: null }), 'week'), /hidden from the leaderboard/)
  assert.equal(rankCardText(ME({ rank: null, xp: 0 }), 'week'), 'No XP this week yet: complete a workout to get ranked')
  assert.deepEqual(PERIOD_TABS.map((t) => t.label), ['This Week', 'This Month', 'All Time'])
  assert.equal(periodXpLabel('all'), 'Total XP')
})

test('toasts follow the notification settings', () => {
  assert.equal(gamificationToasts(EVENTS, {}).length, 3)
  assert.deepEqual(gamificationToasts(EVENTS, { level_up: false, challenge_completed: false }).map((t) => t.kind), ['badge'])
  assert.deepEqual(gamificationToasts(EVENTS, { badge_unlocked: false, level_up: false, challenge_completed: false }), [])
  assert.deepEqual(gamificationToasts({ status: 'pending' }, {}), [])
  assert.deepEqual(gamificationToasts(null, {}), [])
})

// ── bug 7 (e2e 14 Oct): the summary stayed "XP pending" while online ────────
test('summary XP updates in place once the outbox syncs — a timed-out first send included', async () => {
  const store = createGamificationStore(memStorage())
  let calls = 0
  const outbox = createSessionOutbox({
    // the server stored it but the first response was too slow (timeout) — the retry gets it
    send: async () => { calls++; if (calls === 1) throw Object.assign(new Error('timeout of 20000ms exceeded'), { code: 'ECONNABORTED' }); return { id: 's', gamification_events: EVENTS } },
    storage: memStorage(), storageKey: () => 'outbox',
    onSynced: (record, session) => applySessionSynced(store, record, session),
  })
  const xpNow = () => summaryXp({
    eligible: true, events: store.getState().events['cid-7'] ?? null,
    syncState: outbox.get('cid-7') ? 'pending' : null,
  })
  await outbox.save({ client_session_id: 'cid-7' })
  assert.equal(xpNow().state, 'pending')                       // "XP will be added when your session syncs"
  let notified = 0
  store.subscribe(() => notified++)                            // what re-renders the summary
  await outbox.flush()                                         // the summary's online nudge / retry
  assert.equal(xpNow().state, 'awarded')
  assert.equal(xpNow().headline, '+190 XP')
  assert.ok(notified > 0)
})

test('a flush while the save is still in flight never sends the record twice', async () => {
  let calls = 0, release
  const outbox = createSessionOutbox({
    send: () => { calls++; return new Promise((r) => { release = () => r({ id: 's' }) }) },
    storage: memStorage(), storageKey: () => 'outbox',
  })
  const saving = outbox.save({ client_session_id: 'cid-8' })
  await new Promise((r) => setTimeout(r, 0))
  const flushing = outbox.flush()
  await new Promise((r) => setTimeout(r, 0))
  release()
  await Promise.all([saving, flushing])
  assert.equal(calls, 1)
  assert.equal(outbox.pending().length, 0)
})
