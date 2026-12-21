// Simple Joint Health (2026-12-09): the joint risk SCORE drives the plan; ONE Start check-in (Low / Medium / High) only
// for joints at Medium / High that the exercise loads, deciding today's session. Replaces the pain check-in rules
// (jointHealthFixes / Round2–4 / startCheckin tests); the tests of those rounds that still describe a valid rule are
// kept here (marked "kept"). Backend side: motionforge-backend/tests/test_joint_health_simple.py.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { buildInjurySummary, covers, sessionScores, sessionJoints } from '../src/utils/injuryTracker.js'
import {
  planLevel, askJoints, todayLoad, todayRow, mediumTarget, loadTag, planEffectText, pauseWhy, pausesWhy, lockHolds, lockScores,
  jointsToday, orList, basedOnText, overallSourceText, customReason,
} from '../src/utils/injuryLoadRules.js'
import { withSessionTarget, todayVolumeText, volumeText, getTodayScheduleFromLocalPlan, prefsFromProfile, deriveCompletionEntry } from '../src/utils/workoutPlanGenerator.js'
import { saferAlternatives, appAlternatives } from '../src/utils/injuryAlternatives.js'
import { RECOMMENDATIONS } from '../src/utils/injuryLibrary.js'
import { addToOutbox, readOutbox } from '../src/utils/injuryOutbox.js'
import { sessionPauses } from '../src/hooks/useInjuryGate.jsx'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const T = '2026-12-14'
const NOW = '2026-12-14T12:00:00Z'
const rep = (errors = [], o = {}) => ({ valid: true, rejected_reason: null, accuracy_score: 90, duration_ms: 2000, errors, ...o })
const sess = (id, day, reps, o = {}) => ({ id, started_at: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`, active_seconds: 60, exercise_type: 'squat', camera_view: 'front', reps, ...o })
const reg = (knee = 'Low', spine = 'Low', shoulder = 'Low') => ({
  knee: { level: knee, score: { Low: 10, Medium: 45, High: 72 }[knee] ?? null, top_error: { exercise: 'squat' } },
  spine: { level: spine, score: { Low: 10, Medium: 45, High: 72 }[spine] ?? null },
  shoulder: { level: shoulder, score: { Low: 10, Medium: 45, High: 72 }[shoulder] ?? null },
})
const target = { sets: 3, reps: 10, rest_s: 90 }
const press = 'dumbbell_shoulder_press'

// ── rule 3: the answer matrix ────────────────────────────────────────────────
test('planLevel: the answer resets the score to its band, so the level today IS the answer (score Medium or High)', () => {
  assert.equal(planLevel('Medium', 'Low'), 'Low')
  assert.equal(planLevel('Medium', 'Medium'), 'Medium')
  assert.equal(planLevel('Medium', 'High'), 'High')
  assert.equal(planLevel('High', 'Low'), 'Low')
  assert.equal(planLevel('High', 'Medium'), 'Medium')
  assert.equal(planLevel('High', 'High'), 'High')
  // skipped / not asked (outside a session) → the score level
  for (const lv of ['Medium', 'High']) { assert.equal(planLevel(lv, 'skipped'), lv); assert.equal(planLevel(lv, null), lv) }
  // Low / no data: the default plan, whatever was answered
  for (const a of [null, 'Low', 'Medium', 'High']) { assert.equal(planLevel('Low', a), 'Low'); assert.equal(planLevel(null, a), 'Low') }
})

// ── rule 2: when the pop-up appears ──────────────────────────────────────────
test('no pop-up when the joint score is Low; only for Medium / High joints the exercise loads, once per joint', () => {
  assert.deepEqual(askJoints('squat', reg()), [])                                          // all Low
  assert.deepEqual(askJoints('squat', {}), [])                                             // no data
  assert.deepEqual(askJoints('squat', reg('Medium')), ['knee'])
  assert.deepEqual(askJoints('squat', reg('High', 'Medium')), ['knee', 'spine'])
  assert.deepEqual(askJoints('dumbbell_bicep_curl', reg('High')), [])                       // a curl doesn't load the knee
  assert.deepEqual(askJoints(press, reg('Low', 'Low', 'Medium')), ['shoulder'])
  assert.deepEqual(askJoints('squat', reg('High', 'Medium'), { knee: 'Low' }), ['spine'])   // answered → not asked again
  assert.deepEqual(askJoints('squat', reg('Medium'), { knee: 'skipped' }), [])              // skipped counts as asked
  assert.deepEqual(todayLoad({ exercise: 'squat', target, regions: reg('Low') }).ask, [])
  assert.deepEqual(todayLoad({ exercise: 'squat', target, regions: reg('Medium') }).ask, ['knee'])
})

// ── rules 1 + 3 + 4: the load ────────────────────────────────────────────────
test('score Medium: + Low → default today, + Medium → lighter, + High → paused today; skip → Medium rule', () => {
  const r = reg('Medium')
  const at = (answers) => todayLoad({ exercise: 'squat', target, regions: r, answers })
  assert.deepEqual([at({ knee: 'Low' }).action, at({ knee: 'Low' }).target], ['normal', target])
  assert.deepEqual([at({ knee: 'Medium' }).action, at({ knee: 'Medium' }).target], ['medium', { sets: 3, reps: 8, rest_s: 90 }])
  assert.deepEqual([at({ knee: 'High' }).action, at({ knee: 'High' }).target], ['paused', null])
  assert.deepEqual([at({ knee: 'skipped' }).action, at({ knee: 'skipped' }).target], ['medium', mediumTarget(target)])
  assert.match(at({ knee: 'Low' }).reason, /Knee is Medium \(form score 45 from your squat sessions\); you said it feels Low today: the full plan today/)
  assert.match(at({ knee: 'Medium' }).reason, /you said it feels Medium today: 3 × 8 today instead of 3 × 10$/)
})

test('score High: + Low → default (score reset to 0), + Medium → lighter (reset to 31), + High → paused; skip → paused', () => {
  const r = reg('High')
  const at = (answers) => todayLoad({ exercise: 'squat', target, regions: r, answers })
  assert.deepEqual([at({ knee: 'Low' }).action, at({ knee: 'Low' }).target], ['normal', target])
  assert.equal(at({ knee: 'Medium' }).action, 'medium')
  assert.deepEqual(at({ knee: 'Medium' }).target, { sets: 3, reps: 8, rest_s: 90 })
  assert.doesNotMatch(at({ knee: 'Medium' }).reason, /never the full plan/)
  assert.equal(at({ knee: 'High' }).action, 'paused')
  assert.equal(at({ knee: 'skipped' }).action, 'paused')
  assert.match(at({ knee: 'High' }).reason, /you said it feels High today: paused until the score drops below High/)
})

test('outside a session the plan shows the SCORE level: Low default, Medium lighter, High paused with alternatives', () => {
  const vol = { sets: 3, reps: 12, rest_s: 90 }
  const row = (r, ex = 'squat', paused = {}) => todayRow({ exercise: ex, volume: vol, regions: r, paused, today: T })
  assert.deepEqual([row(reg()).action, row(reg()).target, row(reg()).tag], ['normal', vol, null])
  assert.deepEqual([row(reg('Medium')).action, row(reg('Medium')).target, row(reg('Medium')).tag], ['medium', { sets: 3, reps: 10, rest_s: 90 }, 'Lighter · knee Medium'])
  const high = row(reg('High'), 'squat', { knee: { rule: 'score_high', score: 72, ends: '2026-12-26' } })
  assert.deepEqual([high.action, high.tag, high.pause.key, high.pause.ends], ['paused', 'Paused · knee High', 'knee', '2026-12-26'])
  assert.equal(row(reg('Low', 'Low', 'Medium'), press).tag, 'Lighter · shoulder Medium')
  assert.equal(row(reg('Low', 'Low', 'High'), press).tag, 'Paused · shoulder High')
  // the same helper on Dashboard and My Plan
  assert.equal(todayVolumeText(row(reg('Medium')), vol), '3 sets × 10 reps · rest 90 s today (plan 3 × 12)')
  assert.equal(todayVolumeText(row(reg('High')), vol), 'Paused today')
  assert.equal(todayVolumeText(row(reg()), vol), volumeText(vol))
  // alternatives that don't load the paused joint, never a paused exercise
  assert.deepEqual(Object.keys(sessionPauses(reg('High'), {}, {})), ['knee'])
  assert.deepEqual(Object.keys(sessionPauses(reg('High'), {}, { knee: 'Low' })), [])            // answered Low: lighter, not paused
  assert.deepEqual(Object.keys(sessionPauses(reg('Medium'), {}, { knee: 'High' })), ['knee'])    // answered High: paused today
  assert.equal(sessionPauses(reg('Medium'), {}, { knee: 'High' }).knee.today, true)
})

test('a score crossing a band after a saved session changes the plan at once (no reload, no manual step)', () => {
  // the score itself: a knee-caving session + a clean one → Low (28.5); one more knee-caving session → Medium
  const clean = [rep(), rep(), rep()]
  const valgus = [...Array(8)].map(() => rep([{ key: 'knee_valgus', duration_ms: 2000 }]))
  const before = buildInjurySummary([sess('a', 12, valgus), sess('b', 13, clean)], { now: NOW, today: T })
  const after = buildInjurySummary([sess('a', 12, valgus), sess('b', 13, clean), sess('c', 14, valgus, { started_at: '2026-12-14T11:00:00Z' })], { now: NOW, today: T })
  assert.equal(before.regions.knee.level, 'Low')
  assert.equal(after.regions.knee.level, 'Medium')
  const vol = { sets: 3, reps: 12, rest_s: 90 }
  assert.equal(todayRow({ exercise: 'squat', volume: vol, regions: before.regions, today: T }).action, 'normal')
  assert.equal(todayRow({ exercise: 'squat', volume: vol, regions: after.regions, today: T }).tag, 'Lighter · knee Medium')
  // today's lock (made at the first set) holds only while the score levels are the ones it was made with
  const lock = { target: vol, action: 'normal', scores: lockScores('squat', before.regions) }
  assert.equal(lockHolds(lock, jointsToday('squat', before.regions)), true)
  assert.equal(lockHolds(lock, jointsToday('squat', after.regions)), false)
  assert.equal(lockHolds({ target: vol }, jointsToday('squat', before.regions)), false)            // an older app's lock
  const notes = { locks: { [T]: { squat: lock } }, moved: [], swaps: {} }
  assert.equal(todayRow({ exercise: 'squat', volume: vol, regions: after.regions, today: T, notes }).action !== 'locked', true)
  // the wiring: a synced / deleted session tells every open page to reload the body check
  const svc = read('src/services/sessionService.js')
  assert.match(svc, /onSynced: \(record, session\) => \{\n\s+useAnalyticsStore\.getState\(\)\.invalidate\(\)\n\s+bodyCheckChanged\(\)/)
  assert.match(svc, /await apiDeleteSession\(id\)\n\s+useAnalyticsStore\.getState\(\)\.invalidate\(\)\n\s+bodyCheckChanged\(\)/)
  assert.match(read('src/services/injuryService.js'), /export function bodyCheckChanged\(\) \{\n\s+cache = null\n\s+inFlight = null\n\s+if \(typeof window !== 'undefined'\) window\.dispatchEvent\(new Event\(STALE\)\)/)
  assert.match(read('src/hooks/useBodyCheck.js'), /useEffect\(\(\) => \(on \? onBodyCheckChanged\(\(\) => setN\(\(x\) => x \+ 1\)\) : undefined\), \[on\]\)/)
  // Dashboard, My Plan and Setup all read useBodyCheck
  for (const p of ['src/pages/dashboard/DashboardPage.jsx', 'src/pages/onboarding/WorkoutPlanPage.jsx', 'src/hooks/useInjuryGate.jsx']) assert.match(read(p), /useBodyCheck\(\)/)
})

test('old pain check-ins no longer change a level: the tracker reads saved sessions only', () => {
  const s = buildInjurySummary([sess('a', 12, [rep(), rep()]), sess('b', 13, [rep(), rep()])], { now: NOW, today: T, checkins: [{ region: 'knee', score: 9, local_date: T, sharp_pain: true }] })
  assert.equal(s.regions.knee.level, 'Low')
  assert.equal(s.regions.knee.level_source, 'tracker')
  for (const k of ['pain', 'advice']) assert.equal(k in s.regions.knee, false)
  for (const k of ['other_pain', 'pain_data', 'advice', 'advice_text']) assert.equal(k in s, false)
  assert.deepEqual(s.overall.source, null)
})

// ── the UI ───────────────────────────────────────────────────────────────────
test('the Start pop-up: "Your <joint> risk is <level>. How does it feel today?" Low / Medium / High, doctor line under High', () => {
  const c = read('src/components/injury/StartCheckin.jsx')
  assert.match(c, /Your \{regionWordOf\(r\)\} risk is \{levels\[r\] \?\? 'Medium'\}\. How does it feel today\?/)
  assert.match(c, /\{FEELS\.map\(\(f\) => \(/)
  assert.match(c, /\{f === 'High' && \(\n\s+<p [^>]*data-testid=\{`start-checkin-\$\{r\}-doctor`\}>\n\s+<AlertTriangle [^>]*\/> Sharp pain or swelling\? Stop and see a doctor\./)
  assert.match(c, /saveCheckins\(\[\{ region, feel \}\]\)/)
  assert.doesNotMatch(c, /0–10|sharp_pain|grid-cols-11/)
  // Workout Setup: before Start AND before the warm-up
  const page = read('src/pages/workout/WorkoutSetupPage.jsx')
  assert.match(page, /onBeforeStart=\{beforeWarmup\} onStartSet=\{onStartClick\} canStartSet=\{startable\}/)
  assert.match(page, /const beforeWarmup = \(open\) => \{\n\s+warmupOpen\.current = open\n\s+if \(!askFirst\('warmup'\)\) open\(\)/)
  assert.match(read('src/components/workout/WarmupCard.jsx'), /const start = \(\) => \(onBeforeStart \? onBeforeStart\(\(\) => setOpen\(true\)\) : setOpen\(true\)\)/)
  assert.match(page, /title="How does it feel today\?"/)
  // a paused exercise (answered High / skipped at High) has no set to start (kept: round 4 #7)
  assert.match(page, /\) : pausedFinal \? \(\s*\/\/.*?<p [^>]*data-testid="setup-next-paused">/s)
  assert.match(page, /Paused today: no set to start\./)
  // Skip at a High score pauses, but Start stays clickable and opens the pop-up again (never a dead end);
  // an answered High keeps Start disabled
  assert.match(page, /const skippedOnly = pausedFinal && Object\.values\(todaysAnswers\)\.includes\('skipped'\)/)
  assert.match(page, /v !== 'skipped' && planLevel\(/)
  assert.match(page, /if \(reAsk\.length\) \{ setStartAsk\(\{ joints: reAsk, then: 'start' \}\); return \}/)
  assert.match(page, /disabled=\{!canStart \|\| \(pausedFinal && !reAsk\.length\)\}/)
  assert.match(page, /Paused: you skipped the check-in\. Tap Start Session to answer it\./)
})

test('Joint Health page: no manual check-in; one plan line per joint; the old sheet and pain helpers are gone', () => {
  const page = read('src/pages/injury/InjuryAnalysisPage.jsx')
  assert.doesNotMatch(page, /PainCheckinSheet|Check in<|setSheet|daily-prompt|no-pain-data|raised-/)
  assert.match(page, /data-testid=\{`plan-effect-\$\{region\}`\}/)
  assert.equal(existsSync(new URL('../src/components/injury/PainCheckinSheet.jsx', import.meta.url)), false)
  assert.equal(existsSync(new URL('../src/utils/painCheckin.js', import.meta.url)), false)
  const ex = ['squat', 'pushup', 'dumbbell_bicep_curl', 'dumbbell_side_bend', press]
  assert.equal(planEffectText('knee', 'Low', ex), 'Low: no change to your plan')
  assert.equal(planEffectText('knee', 'Medium', ex), 'Medium: 2 fewer reps on knee exercises (squat)')
  assert.equal(planEffectText('shoulder', 'High', ex), 'High: shoulder exercises paused (push-up, curl and shoulder press)')
  assert.equal(planEffectText('knee', null, ex), null)
  assert.equal(overallSourceText({ overall: { source: { region: 'knee' } }, regions: reg('High') }), 'Knee: form score 72 from your squat sessions')
})

test('pause wording: score pause ends when the score drops (latest date); an answered High is today only', () => {
  assert.equal(pauseWhy({ key: 'knee', score: 72.4, ends: '2026-12-26' }), 'your knee form risk is High (form score 72); it ends when the score drops below High or when you answer Low or Medium at a later Start, at the latest on 26 Dec')
  assert.equal(pauseWhy({ key: 'shoulder', today: true }), 'your shoulder form risk is High (set by your check-in today); it ends when the score drops below High or when you answer Low or Medium at a later Start')
  // knee AND back paused (both loaded by a squat): one sentence names both
  assert.equal(pausesWhy([{ key: 'knee', score: 67, ends: '2026-12-22' }, { key: 'spine', score: 61, today: true, ends: '2026-12-23' }]),
    'your knee form risk is High (form score 67) and your back is High (set by your check-in today); the pause ends when both scores drop below High or when you answer Low or Medium at a later Start, at the latest on 23 Dec')
  assert.match(read('src/hooks/useInjuryGate.jsx'), /Paused · \{pausedNames\.length \? pausedNames\.join\(' and '\)/)
  assert.doesNotMatch(read('src/hooks/useInjuryGate.jsx'), /PainCheckinSheet|Check in|pain-free|pain 5/)
  assert.doesNotMatch(read('src/components/injury/PausedChip.jsx'), /pain-free|Check in/)
})

test('loadTag + custom targets', () => {
  assert.equal(loadTag({ action: 'normal', region: null }), null)
  assert.equal(loadTag({ action: 'medium', region: 'spine', scoreLevel: 'High' }), 'Lighter · back High')
  assert.equal(customReason({ scoreLevel: 'Medium', region: 'knee' }), "Knee is Medium: your custom target isn't changed, so keep it lighter today")
  assert.equal(customReason({ scoreLevel: 'Low', region: 'knee' }), null)
})

test('the outbox keeps the LATEST answer of a joint and day (no "keep the worse one")', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  addToOutbox(storage, 'k', { body: { region: 'knee', feel: 'High', local_date: T } })
  addToOutbox(storage, 'k', { body: { region: 'knee', feel: 'Low', local_date: T } })
  assert.deepEqual(readOutbox(storage, 'k').map((e) => e.body.feel), ['Low'])
})

test('Coach / chatbot texts match the new rules (no pain check-in rules left)', () => {
  const be = (p) => readFileSync(new URL(`../../motionforge-backend/${p}`, import.meta.url), 'utf8')
  const kn = be('app/chatbot/knowledge.py')
  assert.match(kn, /There is no manual pain check-in any more/)
  assert.match(kn, /How does it feel today\?' Low \/ Medium \/ High/)
  assert.doesNotMatch(kn, /pain-free check-in|Two check-ins of 3\+|keeps the worse/)
  assert.doesNotMatch(be('app/chatbot/retrieval.py'), /pain_text|pain-free|warning sign/)
  assert.doesNotMatch(be('app/injury/coaching.py'), /pain-free|red_flag|pain_5_plus/)
  assert.doesNotMatch(be('app/coach/weekly.py'), /check in pain-free|Low for 2 weeks with no pain/)
})

// ── kept from the earlier rounds (still valid rules) ─────────────────────────
test('kept (#8): a session with no attempt of the exercise does not count towards its joints', () => {
  const lean = [1, 2, 3].map(() => rep([{ key: 'forward_lean', duration_ms: 1800 }]))
  const zero = sess('z', 7, [], { exercise_type: 'dumbbell_side_bend', active_seconds: 109 })
  const other = sess('o', 7, [rep([], { valid: false, rejected_reason: 'different_movement' })], { exercise_type: 'dumbbell_side_bend' })
  assert.equal(covers(zero, sessionScores(zero), 'spine'), false)
  assert.equal(covers(other, sessionScores(other), 'spine'), false)
  assert.deepEqual(sessionJoints(zero).joints, [])
  const s = buildInjurySummary([sess('a', 6, lean, { exercise_type: 'dumbbell_side_bend', active_seconds: 20 }), zero, other], { now: NOW, today: T })
  const alone = buildInjurySummary([sess('a', 6, lean, { exercise_type: 'dumbbell_side_bend', active_seconds: 20 }), sess('a2', 6, lean, { exercise_type: 'dumbbell_side_bend', active_seconds: 20 })], { now: NOW, today: T })
  assert.equal(s.regions.spine.score, alone.regions.spine.score)
})

test('kept (#9 / round 2 #3): Dashboard, My Plan and Setup share the same rules and numbers', () => {
  const vol = { sets: 3, reps: 12, rest_s: 90 }
  const regions = { spine: { level: 'Medium', score: 41, level_source: 'tracker', top_error: { exercise: 'pushup' } } }
  const row = todayRow({ exercise: 'pushup', volume: vol, regions, paused: {}, today: T })
  const setup = todayLoad({ exercise: 'pushup', target: vol, regions })
  assert.deepEqual([row.action, row.target, row.reason], [setup.action, setup.target, setup.reason])
  assert.deepEqual(row.target, { sets: 3, reps: 10, rest_s: 90 })
  const dash = read('src/pages/dashboard/DashboardPage.jsx')
  assert.match(dash, /todayRow\(\{ exercise: ex\.key, volume: ex\.volume \?\? today\?\.volume \?\? null,/)
  assert.match(dash, /<PausedChip exercise=\{ex\.key\} paused=\{paused\} \/>/)
  assert.match(dash, /<LighterChip exercise=\{ex\.key\} load=\{load\} \/>/)
  assert.match(dash, /\{todayVolumeText\(load, volume\)\} · \{volume\?\.duration\}/)
  const plan = read('src/pages/onboarding/WorkoutPlanPage.jsx')
  assert.match(plan, /todayRow\(\{ exercise: key, volume: exVol\(key\), regions: bodyCheck\.data\.regions \?\? \{\},/)
  assert.match(plan, /<LighterChip exercise=\{ex\.key\} load=\{todayLoadOf\(ex\.key\)\} \/>/)
  assert.match(plan, /data-testid=\{`plan-today-volume-\$\{ex\.key\}`\}>\{todayVolumeText\(todayLoadOf\(ex\.key\), exVol\(ex\.key\)\)\}/)
})

test('kept (round 2 #2 / round 3 #6): the Summary plan bar uses the target the session ran, also on a cold deep link', () => {
  const entry = { status: 'partial', exercise: press, reps_done: 10, reps_target: 36, sets_done: 1, sets_total: 3 }
  const rec = { source: 'plan', target: { sets: 3, reps: 10, rest_s: 90 } }
  assert.deepEqual(withSessionTarget(entry, rec), { ...entry, reps_target: 30 })
  assert.equal(withSessionTarget(entry, { ...rec, source: 'custom' }), entry)
  const profile = { workout_goal: 'strength', days_per_week: 4, fitness_level: 'intermediate', preferred_mode: 'gym' }
  const monday = getTodayScheduleFromLocalPlan('gym', prefsFromProfile(profile), 1)
  const e = deriveCompletionEntry({ exerciseType: press, repCount: 10, accuracy: 100, durationMs: 25000 }, monday)
  assert.equal(withSessionTarget(e, { source: 'plan', target: { sets: 3, reps: 10 } }).reps_target, 30)
})

test('kept (round 2 #4 / round 4 #1 #6): never offer a paused exercise; nothing left → only the rest day; "A, B or C"', () => {
  const paused = saferAlternatives('shoulder', { shoulder: { rule: 'score_high' } })
  assert.deepEqual(paused.items.filter((a) => a.tracked), [])
  assert.equal(paused.restDay, true)
  assert.equal(appAlternatives(RECOMMENDATIONS.knee.alternatives, { knee: {} }).includes('squat'), false)
  const gate = read('src/hooks/useInjuryGate.jsx')
  assert.match(gate, /alternatives\.length \? 'Everything in today’s plan is paused\. Take a rest day, or train an exercise that doesn’t load the paused joint:' : 'Everything in today’s plan is paused, and every other exercise is paused too: take a rest day\.'/)
  assert.equal(orList(['Push-up', 'Curl', 'Side Bend', 'Press']), 'Push-up, Curl, Side Bend or Press')
  assert.match(read('src/pages/injury/RecommendationsPage.jsx'), /or train \$\{orList\(apps\.map/)
})

test('kept (round 2 #7): "Based on N sessions" leaves out sessions that cover no joint', () => {
  const ok = (id, day) => sess(id, day, [rep(), rep()], { exercise_type: 'dumbbell_side_bend' })
  const zero = sess('z', 13, [], { exercise_type: 'dumbbell_side_bend', active_seconds: 109 })
  const short = sess('s', 13, [rep()], { active_seconds: 8 })
  const s = buildInjurySummary([ok('a', 10), ok('b', 11), zero, short], { now: NOW, today: T })
  assert.equal(basedOnText(s), 'Based on 2 sessions in 14 days (1 shorter than 20 s and 1 with no attempt of its exercise left out)')
})

test('kept (joint scope): only the joints the exercise loads change its load', () => {
  const t = (ex, r) => todayLoad({ exercise: ex, target, regions: r })
  // knee Medium: squat −2 reps; curl, push-up, side bend unchanged
  assert.equal(t('squat', reg('Medium')).action, 'medium')
  for (const ex of ['dumbbell_bicep_curl', 'pushup', 'dumbbell_side_bend']) assert.equal(t(ex, reg('Medium')).action, 'normal')
  // shoulder Medium: push-up, curl and press affected; squat and side bend not
  for (const ex of ['pushup', 'dumbbell_bicep_curl', press]) assert.equal(t(ex, reg('Low', 'Low', 'Medium')).action, 'medium')
  for (const ex of ['squat', 'dumbbell_side_bend']) assert.equal(t(ex, reg('Low', 'Low', 'Medium')).action, 'normal')
})

// ── score reset (2026-12-09): an answer at another level resets the joint's score to the band start ──────────────
test('reset: the tracker sets the band start, the same level keeps the score, later sessions count from there', async () => {
  const { resetOf, levelOf } = await import('../src/utils/injuryTracker.js')
  const DAY = 86400000, now = Date.parse('2026-12-09T12:00:00Z')
  const items = [[now - 5 * DAY, 70], [now - 4 * DAY, 64]]
  const at = (d) => new Date(now - d * DAY).toISOString()
  assert.deepEqual(resetOf(items, [{ at: at(2), feel: 'Medium' }], 14 * DAY, now)?.score, 31)
  assert.equal(resetOf(items, [{ at: at(2), feel: 'High' }], 14 * DAY, now), null)                  // same level
  assert.equal(resetOf(items, [{ at: at(6), feel: 'Low' }], 14 * DAY, now), null)                   // before any session
  assert.equal(resetOf(items, [{ at: at(2), feel: 'Low' }], 14 * DAY, now).score, 0)
  assert.equal(levelOf(31), 'Medium'); assert.equal(levelOf(61), 'High'); assert.equal(levelOf(0), 'Low')
})

test('reset: a lock records the levels AFTER the answers, so it still holds once the body check reloads', async () => {
  const { lockScores, lockHolds, jointsToday } = await import('../src/utils/injuryLoadRules.js')
  const before = { knee: { level: 'High', score: 67 }, spine: { level: 'Medium', score: 45.8 } }
  const scores = lockScores('squat', before, { knee: 'Medium', spine: 'skipped' })
  assert.deepEqual(scores, { knee: 'Medium', spine: 'Medium' })
  const reloaded = { knee: { level: 'Medium', score: 31 }, spine: { level: 'Medium', score: 45.8 } }
  assert.equal(lockHolds({ target: { sets: 3, reps: 6 }, scores }, jointsToday('squat', reloaded)), true)
})

test('reset: Joint Health names the reset; a sent check-in reloads the plan at once', async () => {
  const { resetText } = await import('../src/utils/injuryLoadRules.js')
  const today = new Date().toLocaleDateString('en-CA')
  assert.equal(resetText({ at: new Date().toISOString(), feel: 'Medium', score: 31, from_score: 67 }, today),
    'Set to Medium (31) by your check-in today (it was 67); workouts since then move it.')
  assert.match(read('src/pages/injury/InjuryAnalysisPage.jsx'), /\{r\.reset && <p [^>]*data-testid=\{`reset-\$\{region\}`\}>\{resetText\(r\.reset\)\}/)
  assert.match(read('src/services/injuryService.js'), /if \(sent\) bodyCheckChanged\(\)/)
  assert.doesNotMatch(read('src/components/injury/ConsentView.jsx'), /never changes your joint risk score/)
})

test('answered High → paused, with "Change my answer": re-opens the pop-up, never starts by itself, closing keeps the old answers', () => {
  const page = read('src/pages/workout/WorkoutSetupPage.jsx')
  assert.match(page, /const answeredHigh = pausedFinal && !skippedOnly && Object\.values\(todaysAnswers\)\.includes\('High'\)/)
  assert.match(page, /const changeAnswer = \(\) => setStartAsk\(\{ joints: Object\.keys\(todaysAnswers\), then: 'change' \}\)/)
  assert.match(page, /\{answeredHigh && \(\s*<button type="button" onClick=\{changeAnswer\}[^>]*data-testid="change-answer">\s*Change my answer/)
  assert.match(page, /else if \(then !== 'change'\) pendingStart\.current = true/)
  assert.match(page, /then === 'change' \? Object\.entries\(got\)\.filter\(\(\[, v\]\) => v !== 'skipped'\)/)
  assert.match(page, /disabled=\{!canStart \|\| \(pausedFinal && !reAsk\.length\)\}/)          // Start stays disabled meanwhile
})

// Recovery tips (2026-12-09): only for a joint at High; shoulder region adds Elbow when its top error is an elbow fault
test('recovery tips: High only, knee / back / shoulder mapping, elbow added for an elbow top error', async () => {
  const { recoveryTipsFor, RECOVERY_TIPS, RECOVERY_NOTE } = await import('../src/utils/recoveryTips.js')
  assert.deepEqual(recoveryTipsFor('knee', { level: 'Medium' }), [])
  assert.deepEqual(recoveryTipsFor('knee', { level: 'Low' }), [])
  assert.deepEqual(recoveryTipsFor('knee', { level: 'High' }), [RECOVERY_TIPS.knee])
  assert.deepEqual(recoveryTipsFor('spine', { level: 'High' }), [RECOVERY_TIPS.back])
  assert.deepEqual(recoveryTipsFor('shoulder', { level: 'High', top_error: { key: 'shrug' } }), [RECOVERY_TIPS.shoulder])
  assert.deepEqual(recoveryTipsFor('shoulder', { level: 'High', top_error: { key: 'elbow_flare' } }), [RECOVERY_TIPS.shoulder, RECOVERY_TIPS.elbow])
  assert.deepEqual(recoveryTipsFor('shoulder', { level: 'Medium', top_error: { key: 'elbow_flare' } }), [])
  assert.equal(RECOVERY_NOTE, "Food supports recovery but doesn't replace treatment. Sharp pain or swelling? See a doctor.")
  const page = read('src/pages/injury/InjuryAnalysisPage.jsx')
  assert.match(page, /<RecoveryTips regions=\{data\.regions\} \/>/)
})

test('onboarding Preferences no longer asks the fitness level (asked once on the Profile step)', () => {
  const page = read('src/pages/onboarding/PreferencesPage.jsx')
  assert.doesNotMatch(page, /label="Fitness Level"/)
  assert.match(read('src/pages/onboarding/ProfileSetupPage.jsx'), /Fitness Level/)
})
