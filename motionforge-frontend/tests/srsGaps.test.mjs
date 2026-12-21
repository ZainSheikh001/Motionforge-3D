// SRS gaps (docs/srs_gaps_check.md): A · FE-1 calories per session, B · FE-2 calories on Analytics, C · FE-3 safer
// alternatives + visible load reduction.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { MET_RANGE, DEFAULT_WEIGHT_KG, metFor, sessionKcal, summaryCalories } from '../src/utils/calories.js'
import { summaryView } from '../src/utils/sessionScoring.js'
import SessionSummaryContent from '../src/components/workout/SessionSummaryContent.jsx'

const root = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const html = (el) => renderToString(createElement(MemoryRouter, null, el)).replace(/<!-- -->/g, '')

// ── A · FE-1 ─────────────────────────────────────────────────────────────────
test('A: MET follows the pace inside the Compendium range (general → high, linear, clamped)', () => {
  assert.equal(metFor('squat', 0, 120), 3.0)                       // no valid reps → general
  assert.equal(metFor('squat', 10, 60), 3.0)                       // 10 / min = general pace
  assert.equal(metFor('squat', 20, 60), 4.75)                      // halfway 10 → 30: 3.0 + 3.5 / 2
  assert.equal(metFor('squat', 60, 60), 6.5)                       // ≥ 30 / min → high, clamped
  assert.equal(metFor('dumbbell_bicep_curl', 14, 60), 4.75)        // halfway 8 → 20: 3.5 + 2.5 / 2
  assert.equal(metFor('posture_analysis', 10, 60), null)
})

test('A: kcal = MET × kg × active hours; 70 kg when no weight is saved', () => {
  assert.deepEqual(sessionKcal('pushup', 10, 600, 80), { kcal: 40, met: 3, weightKg: 80, defaultWeight: false })   // 3.0 × 80 × 1/6
  const d = sessionKcal('pushup', 10, 600, null)
  assert.equal(DEFAULT_WEIGHT_KG, 70)
  assert.equal(d.kcal, 35)
  assert.equal(d.defaultWeight, true)
  assert.equal(sessionKcal('squat', 5, 0, 70), null)               // no active time → nothing
})

const REC = (over = {}) => ({ exercise_type: 'squat', outcome: 'completed', reps_valid: 6, reps_rejected: 0, accuracy_avg: 88, active_seconds: 120,
  duration_seconds: 130, rejected_reasons: {}, error_counts: {}, mismatch_episodes: [], reps: [], started_at: '2026-12-02T10:00:00Z', injury: null, ...over })

test('A: the Session Summary shows "≈ N kcal burned (estimate)" for completed sessions only', () => {
  const s = summaryCalories(REC(), 75)
  assert.equal(s.text, `≈ ${Math.round(s.kcal)} kcal burned (estimate)`)
  assert.equal(summaryCalories(REC({ outcome: 'too_short' }), 75), null)
  assert.equal(summaryCalories(REC({ outcome: 'needs_work', reps_valid: 0 }), 75), null)
  assert.match(summaryCalories(REC(), null).note, /^Based on 70 kg; add your weight in Profile for accuracy\./)
  const render = (record, weightKg) => html(createElement(SessionSummaryContent, {
    record, view: summaryView(record), exerciseName: 'Squat', planEntry: null, syncState: 'synced', xp: { state: 'none' }, weightKg }))
  const out = render(REC(), 75)
  assert.match(out, /data-testid="summary-calories"/)
  assert.match(out, /≈ \d+ kcal burned \(estimate\)/)
  assert.doesNotMatch(render(REC({ outcome: 'too_short', active_seconds: 12 }), 75), /kcal burned/)
  assert.match(render(REC(), null), /Based on 70 kg; add your weight in Profile for accuracy/)   // no weight saved
  assert.match(render(REC(), undefined), /Based on 70 kg; add your weight in Profile for accuracy/)   // no weight prop: 70 kg too
})

test('A: frontend and backend use the same METs, codes, paces and default weight (parity)', () => {
  const py = root('motionforge-backend/app/analytics/calories.py')
  assert.match(py, /BODYWEIGHT = \{"met": \(3\.0, 6\.5\), "codes": \("02056", "02057"\), "pace": \(10\.0, 30\.0\)\}/)
  assert.match(py, /DUMBBELL = \{"met": \(3\.5, 6\.0\), "codes": \("02054", "02050"\), "pace": \(8\.0, 20\.0\)\}/)
  assert.match(py, /DEFAULT_WEIGHT_KG = 70\.0/)
  assert.deepEqual(MET_RANGE.squat, { met: [3.0, 6.5], codes: ['02056', '02057'], pace: [10, 30] })
  assert.deepEqual(MET_RANGE.dumbbell_side_bend, { met: [3.5, 6.0], codes: ['02054', '02050'], pace: [8, 20] })
  for (const ex of Object.keys(MET_RANGE)) assert.match(py, new RegExp(`"${ex}": (BODYWEIGHT|DUMBBELL)`), ex)
})

// ── B · FE-2: Calories burned on Analytics ───────────────────────────────────
import CaloriesCard from '../src/components/analytics/CaloriesCard.jsx'

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
const CAL = { period: 'week', sessions: 3, total_kcal: 120, total_text: 'This week: 120 kcal', delta_kcal: 30, delta_text: '+30 kcal vs last week',
  default_weight: false, weight_kg: 80, buckets: [{ key: '2026-11-30', label: 'Mon', kcal: 120, sessions: 3 }] }

test('B: the card shows the total and the real change vs the previous period', () => {
  const out = html(createElement(CaloriesCard, { data: CAL, loading: false, error: null, none: 'this week' }))
  assert.match(out, /Calories Burned/)
  assert.match(out, /This week: 120 kcal/)
  assert.match(out, /\+30 kcal vs last week/)
  assert.match(out, /Based on 80 kg/)
})

test('B: no previous data → "First week"; no sessions → empty state, never fake bars', () => {
  const first = html(createElement(CaloriesCard, { data: { ...CAL, delta_kcal: null, delta_text: 'First week' }, loading: false, error: null, none: 'this week' }))
  assert.match(first, /First week/)
  const empty = html(createElement(CaloriesCard, { data: { ...CAL, sessions: 0, total_kcal: 0, buckets: [] }, loading: false, error: null, none: 'this week' }))
  assert.match(empty, /data-testid="calories-empty"/)
  assert.doesNotMatch(empty, /This week: /)
  assert.match(html(createElement(CaloriesCard, { data: { ...CAL, default_weight: true, weight_kg: 70 }, loading: false, error: null, none: 'this week' })),
    /Based on 70 kg: add your weight in Profile for accuracy/)
})

test('B: Analytics shows the card for every user, same period and mode as the charts', () => {
  const page = src('pages/analytics/PerformanceDashboardPage.jsx')
  assert.match(page, /useAnalytics\(\(opts\) => loadCalories\(period, opts, modeParam\), \[period, modeParam\]\)/)
  assert.match(page, /<CaloriesCard data=\{calories\.data\?\.period === period \? calories\.data : null\}/)
  assert.doesNotMatch(page, /nutritionOn && <CaloriesCard|showModeUi\(nutritionOn\) && <CaloriesCard/)   // not nutrition-only
  assert.match(src('services/api.js'), /api\.get\('\/analytics\/calories'/)
})

// ── C · FE-3: safer alternatives + visible load reduction ────────────────────
import { SAFER_ALTERNATIVES, SOURCES, highRiskLine, setCutReason } from '../src/utils/injuryAlternatives.js'

const R = (lv) => ({ knee: { level: lv.knee ?? 'Low' }, spine: { level: lv.spine ?? 'Low' }, shoulder: { level: lv.shoulder ?? 'Low' } })

test('C: one fixed list per region; every suggestion has a real source; tracked links only for the same movement', () => {
  assert.deepEqual(Object.keys(SAFER_ALTERNATIVES).sort(), ['knee', 'shoulder', 'spine'])
  for (const [region, list] of Object.entries(SAFER_ALTERNATIVES)) {
    assert.ok(list.length >= 3, region)
    for (const a of list) {
      assert.ok(SOURCES[a.source]?.url?.startsWith('https://'), `${region}: ${a.name}`)
      assert.ok(a.name && a.how)
    }
  }
  const tracked = Object.values(SAFER_ALTERNATIVES).flat().filter((a) => a.tracked).map((a) => [a.name, a.tracked])
  assert.deepEqual(tracked, [['Partial squat', 'squat'], ['Incline or wall push-up', 'pushup'], ['Lighter dumbbell curls', 'dumbbell_bicep_curl']])
})

test('C: Workout Setup line only when the exercise loads a High region; "1 set less" only when it is approved', () => {
  assert.equal(highRiskLine({ exercise: 'squat', regions: R({ knee: 'Medium' }) }), null)
  assert.equal(highRiskLine({ exercise: 'dumbbell_bicep_curl', regions: R({ knee: 'High' }) }), null)   // curl doesn't load the knee
  const suggested = highRiskLine({ exercise: 'squat', regions: R({ knee: 'High' }) })
  assert.equal(suggested.text, 'Knee risk is high: do 1 set less today (your Coach suggests it on My Plan). Safer options: partial squat, squat to a chair (box squat), wall slide.')
  const applied = highRiskLine({ exercise: 'squat', regions: R({ knee: 'High' }), approvedSetCut: true, sets: 2 })
  assert.match(applied.text, /^Knee risk is high: your plan has 1 set less \(3 → 2\)\. Safer options: /)
  assert.match(highRiskLine({ exercise: 'pushup', regions: R({ shoulder: 'High' }) }).text, /^Shoulder \/ elbow risk is high/)
})

test('C: an approved cut shows its reason; no reason without a High region or without a cut', () => {
  assert.equal(setCutReason({ exercise: 'squat', regions: R({ knee: 'High' }), setsDelta: -1 }), '−1 set: knee risk High')
  assert.equal(setCutReason({ exercise: 'squat', regions: R({ knee: 'Medium' }), setsDelta: -1 }), null)
  assert.equal(setCutReason({ exercise: 'squat', regions: R({ knee: 'High' }), setsDelta: 0 }), null)
  assert.equal(setCutReason({ exercise: 'squat', regions: R({ knee: 'High' }), setsDelta: undefined }), null)
})

test('C: wired for every user (no nutrition condition), display only, Start never waits', () => {
  const gate = src('hooks/useInjuryGate.jsx')
  // simple Joint Health (2026-12-09): High pauses (alternatives offered); Setup's reason line explains the load
  assert.match(gate, /data-testid="setup-paused"/)
  assert.match(gate, /const gate = \(fn\) => fn\(\)/)   // joint scope (2026-12-06): no automatic question; the Start check-in asks
  assert.doesNotMatch(gate, /nutrition/)
  const rec = src('pages/injury/RecommendationsPage.jsx')
  assert.match(rec, /\(r\?\.level === 'Medium' \|\| r\?\.level === 'High'\) && \(/)
  assert.match(rec, /data-testid=\{`safer-\$\{region\}`\}/)
  assert.doesNotMatch(rec, /nutrition/)
  const setup = src('pages/workout/WorkoutSetupPage.jsx')
  assert.match(setup, /setCutReason\(\{ exercise: selected, regions: injuryGate\.regions, setsDelta: exVol\?\.adjusted\?\.sets \}\)/)
  // joint scope: Start asks "How does your <joint> feel today?" first for loaded joints above Low, otherwise the same gate path
  assert.match(setup, /onClick=\{onStartClick\}/)
  assert.match(setup, /    if \(startable\) injuryGate\.gate\(handleStart\)\r?\n  \}/)
})

// ── D: calories per exercise in the Exercise Breakdown ───────────────────────
test('D: each exercise row shows its kcal from the same calories response as the chart', () => {
  const page = src('pages/analytics/PerformanceDashboardPage.jsx')
  assert.match(page, /const exKcal = \(exercise\) => \(calories\.data\?\.period === period \? calories\.data\.by_exercise\?\.\[exercise\]\?\.kcal \?\? null : null\)/)
  assert.match(page, /data-testid=\{`ex-kcal-\$\{exercise_type\}`\}> · ≈ \{exKcal\(exercise_type\)\} kcal/)
  // the backend rounds each session once, half up — the Summary's Math.round of the same 1-decimal value
  assert.match(root('motionforge-backend/app/analytics/calorie_trend.py'), /C\.session_kcal_whole\(/)
  assert.match(root('motionforge-backend/app/analytics/calories.py'), /return int\(k\["kcal"\] \+ 0\.5\) if k else None/)
  assert.equal(Math.round(sessionKcal('squat', 10, 135, 70).kcal), Math.floor(sessionKcal('squat', 10, 135, 70).kcal + 0.5))
})

// ── E: expected calories for the planned workout (a preview) ─────────────────
import { SECONDS_PER_REP, plannedKcal, plannedText, dayPlannedKcal } from '../src/utils/plannedCalories.js'

test('E (fix 2): ACTIVE time only = sets × reps × 3 s (no rest); then the FE-1 formula and the user\'s weight', () => {
  assert.equal(SECONDS_PER_REP, 3)
  const p = plannedKcal({ exercise: 'squat', sets: 3, reps: 10, rest_s: 90 }, 80)
  assert.equal(p.seconds, 3 * 10 * 3)                                             // 90 s: the 2 × 90 s rest is not counted
  assert.equal(p.kcal, Math.round(sessionKcal('squat', 30, 90, 80).kcal))
  assert.equal(plannedText({ sets: 3, reps: 10, rest_s: 90 }, 'squat', 80), `≈ ${p.kcal} kcal (estimate)`)
  assert.equal(plannedKcal({ exercise: 'squat', sets: 1, reps: 10, rest_s: 90 }, 80).seconds, 30)
  // comparable with the Summaries: 3 planned sets = 3 × one set's active time (same pace, same MET)
  assert.equal(p.seconds, 3 * plannedKcal({ exercise: 'squat', sets: 1, reps: 10 }, 80).seconds)
  assert.equal(plannedKcal({ exercise: 'squat', sets: 3, reps: 10, rest_s: 0 }, 80).kcal, p.kcal)   // rest changes nothing
  assert.equal(plannedText(null, 'squat', 80), null)
  assert.ok(plannedKcal({ exercise: 'pushup', sets: 2, reps: 8, rest_s: 60 }, null).defaultWeight)   // 70 kg
})

test('E: the day total sums today\'s plan exercises; rest days / no plan → nothing', () => {
  const ex = [{ key: 'squat', volume: { sets: 3, reps: 10, rest_s: 90 } }, { key: 'pushup', volume: { sets: 3, reps: 12, rest_s: 60 } }]
  assert.equal(dayPlannedKcal(ex, 70), plannedKcal({ exercise: 'squat', ...ex[0].volume }, 70).kcal + plannedKcal({ exercise: 'pushup', ...ex[1].volume }, 70).kcal)
  assert.equal(dayPlannedKcal([], 70), null)
})

test('E: shown under Today\'s plan, on My Plan and on the Dashboard card; never changes the workout', () => {
  const setup = src('pages/workout/WorkoutSetupPage.jsx')
  assert.match(setup, /const planKcal = plannedText\(planTarget, selected, profile\?\.weight_kg \?\? null\)/)
  assert.match(setup, /\$\{planKcal \? ` · \$\{planKcal\}` : ''\}/)
  assert.match(src('pages/onboarding/WorkoutPlanPage.jsx'), /Today's plan ≈ \$\{todayKcal\} kcal \(estimate\)/)
  assert.match(src('pages/dashboard/DashboardPage.jsx'), /Today's plan ≈ \{todayKcal\} kcal \(estimate\)/)
  // planTarget / the set target are never derived from calories
  assert.doesNotMatch(setup, /planTarget = .*kcal|target = .*planKcal/)
})

test('E: wording is neutral: no "burn off", "earn back" or food links in any calorie text', () => {
  const files = ['utils/calories.js', 'utils/plannedCalories.js', 'components/analytics/CaloriesCard.jsx', 'components/workout/SessionSummaryContent.jsx']
  for (const f of files) {
    const s = src(f).toLowerCase()
    for (const bad of ['burn off', 'burn it off', 'earn back', 'earn it back', 'work off', 'make up for', 'cheat meal', 'you ate']) assert.ok(!s.includes(bad), `${f}: ${bad}`)
  }
})

// ── fix 1: Journey uses the same calories-burned calculation ─────────────────
test('fix 1: Journey uses the shared calculation (backend) and shows the 70 kg note', () => {
  const js = root('motionforge-backend/app/nutrition/journey_service.py')
  assert.match(js, /k = calories\.session_kcal_whole\(s\.exercise_type or "", s\.reps_valid, s\.active_seconds or 0, weight_kg\)/)
  assert.match(js, /burn_kg = calories\.profile_weight\(db, user\)/)
  assert.doesNotMatch(js, /journey\.workout_kcal\(/)
  const page = src('pages/journey/JourneyPage.jsx')
  assert.match(page, /data-testid="journey-burn-default">Based on \{DEFAULT_WEIGHT_KG\} kg; add your weight in Profile for accuracy\./)
  assert.match(page, /The same calculation as your Session Summary and Analytics/)
  // the Summary's whole number = the backend's (half up)
  for (const [ex, s] of [['squat', 137], ['pushup', 30], ['dumbbell_bicep_curl', 211]]) {
    assert.equal(Math.round(sessionKcal(ex, 10, s, 82).kcal), Math.floor(sessionKcal(ex, 10, s, 82).kcal + 0.5))
  }
})
