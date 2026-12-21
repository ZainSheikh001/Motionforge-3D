// Part A (5.1) — workout logic that needs no video: rep / session scoring, session outcome,
// set tracker (one set = one session), custom-target validation, athlete metrics, the record's
// completion rule and the landmark stabilizer.
import { qaTable, fmt } from '../harness.mjs'
import { repScore, scoreSession, sessionOutcome, shownScore, xpEligibility } from '../../../src/utils/sessionScoring.js'
import { SESSION_SCORING } from '../../../src/utils/constants.js'
import {
  createSetTracker, validateCustom, setupChoices, readSessionSpec, setSummary, mergePendingProgress, SET_TARGET,
} from '../../../src/utils/setTracker.js'
import {
  repsPerMinute, consistencyPct, fatigueCheck, computeAthleteMetrics, challengeResult, challengeRemaining, ATHLETE_METRICS,
} from '../../../src/utils/athleteMetrics.js'
import { isCompleted } from '../../../src/utils/sessionRecord.js'
import { createLandmarkStabilizer } from '../../../src/utils/landmarkStabilizer.js'

const F = import.meta.url

// ── repScore ─────────────────────────────────────────────────────────────────────────────
const RS = qaTable(F, 'UF-rep-score', {
  level: 'unit', unit: 'repScore', file: 'src/utils/sessionScoring.js',
  title: 'repScore() a rep attempt’s contribution to the session score',
  objective: `To verify that a valid rep scores its accuracy, a rejected rep at most REJECTED_REP_MAX (${SESSION_SCORING.REJECTED_REP_MAX}) and a different-movement rep 0.`,
})
for (const [name, rep, want] of [
  ['Valid rep keeps its accuracy', { valid: true, accuracy_score: 92 }, 92],
  ['Valid rep 100', { valid: true, accuracy_score: 100 }, 100],
  ['Rejected rep above the cap', { valid: false, rejected_reason: 'partial_range', accuracy_score: 92 }, 50],
  ['Rejected rep exactly at the cap', { valid: false, rejected_reason: 'arm_swing', accuracy_score: 50 }, 50],
  ['Rejected rep below the cap', { valid: false, rejected_reason: 'arm_swing', accuracy_score: 30 }, 30],
  ['Different movement scores 0', { valid: false, rejected_reason: 'different_movement', accuracy_score: 88 }, 0],
  ['Missing accuracy → 0', { valid: true }, 0],
  ['Non-numeric accuracy → 0', { valid: true, accuracy_score: '95' }, 0],
]) RS.case({ name, attr: JSON.stringify(rep), expected: String(want), run: () => repScore(rep), pass: (v) => v === want })

// ── scoreSession ─────────────────────────────────────────────────────────────────────────
const SS = qaTable(F, 'UF-score-session', {
  level: 'unit', unit: 'scoreSession', file: 'src/utils/sessionScoring.js',
  title: 'scoreSession() overall form score',
  objective: 'To verify the score is the mean rep score over ALL attempts, null (never 100 or 0) without attempts, and capped at 100 × (1 − share) when wrong-exercise time exceeds 25 %.',
})
const reps = (spec) => spec.flatMap(([n, valid, acc, reason]) => Array.from({ length: n }, () => ({ valid, accuracy_score: acc, rejected_reason: reason })))
for (const [name, input, check, expected] of [
  ['No attempts → null, never a default', { reps: [], activeSeconds: 60 }, (r) => r.score === null && r.reason === 'no_attempts', 'score null, reason no_attempts'],
  ['All valid 90', { reps: reps([[8, true, 90]]), activeSeconds: 60 }, (r) => r.score === 90, '90'],
  ['8 valid at 90 + 2 rejected at 30 (every attempt counts)', { reps: reps([[8, true, 90], [2, false, 30, 'partial_range']]), activeSeconds: 60 }, (r) => r.score === 78, '78'],
  ['Rejected rep capped at 50 inside the mean', { reps: reps([[1, true, 100], [1, false, 95, 'partial_range']]), activeSeconds: 60 }, (r) => r.score === 75, '75 (100 + 50) / 2'],
  ['Different movement counts as 0', { reps: reps([[1, true, 90], [1, false, 90, 'different_movement']]), activeSeconds: 60 }, (r) => r.score === 45, '45'],
  ['Mismatch share exactly 25 % → no cap', { reps: reps([[5, true, 95]]), activeSeconds: 100, mismatchSeconds: 25 }, (r) => r.score === 95 && !r.capped, '95, not capped'],
  ['Mismatch share 60 % → capped at 40', { reps: reps([[5, true, 95]]), activeSeconds: 100, mismatchSeconds: 60 }, (r) => r.score === 40 && r.capped, '40, capped'],
  ['Mismatch longer than active time → share 1, score 0', { reps: reps([[2, true, 80]]), activeSeconds: 10, mismatchSeconds: 99 }, (r) => r.score === 0 && r.mismatchShare === 1, '0, share 1'],
  ['Zero active time → share 0', { reps: reps([[2, true, 80]]), activeSeconds: 0, mismatchSeconds: 5 }, (r) => r.score === 80 && r.mismatchShare === 0, '80, share 0'],
  ['Rounded to one decimal', { reps: [{ valid: true, accuracy_score: 90 }, { valid: true, accuracy_score: 91 }, { valid: true, accuracy_score: 91 }], activeSeconds: 60 }, (r) => r.score === 90.7, '90.7'],
]) SS.case({ name, attr: `${input.reps.length} attempts, active ${input.activeSeconds} s${input.mismatchSeconds ? `, mismatch ${input.mismatchSeconds} s` : ''}`, expected, run: () => scoreSession(input), pass: check, show: (r) => `score ${fmt(r.score)}${r.capped ? ' (capped)' : ''}, share ${fmt(r.mismatchShare)}` })

// ── sessionOutcome ───────────────────────────────────────────────────────────────────────
const SO = qaTable(F, 'UF-session-outcome', {
  level: 'unit', unit: 'sessionOutcome', file: 'src/utils/sessionScoring.js',
  title: 'sessionOutcome() what happened in the session',
  objective: 'To verify the outcome rules in order: no_movement (out of frame) → too_short (< 20 s) → completed (≥ 1 valid) → wrong_exercise → no_movement (still) → needs_work.',
})
for (const [name, input, want, reason] of [
  ['1 valid rep, 20 s active → completed', { attempts: 1, valid: 1, score: 80, activeSeconds: 20 }, 'completed', null],
  ['19 s active → too_short', { attempts: 5, valid: 5, score: 95, activeSeconds: 19 }, 'too_short', null],
  ['Completed with a low score keeps counting (low_score)', { attempts: 5, valid: 3, score: 52, activeSeconds: 60 }, 'completed', 'low_score'],
  ['Score exactly 60 is not low', { attempts: 5, valid: 3, score: 60, activeSeconds: 60 }, 'completed', null],
  ['0 valid, mismatch 51 % → wrong_exercise', { attempts: 0, valid: 0, score: null, activeSeconds: 60, mismatchShare: 0.51 }, 'wrong_exercise', null],
  ['0 attempts, moving 10 % → no_movement (still)', { attempts: 0, valid: 0, score: null, activeSeconds: 60, movingShare: 0.1 }, 'no_movement', 'still'],
  ['0 attempts, moving 60 % → wrong_exercise (no_attempts)', { attempts: 0, valid: 0, score: null, activeSeconds: 60, movingShare: 0.6 }, 'wrong_exercise', 'no_attempts'],
  ['Out of frame 70 % with 0 attempts → no_movement', { attempts: 0, valid: 0, score: null, activeSeconds: 10, durationSeconds: 60, outOfFrameShare: 0.7 }, 'no_movement', 'out_of_frame'],
  ['Attempts but 0 valid → needs_work', { attempts: 6, valid: 0, score: 40, activeSeconds: 60 }, 'needs_work', 'no_valid_reps'],
]) SO.case({ name, attr: JSON.stringify(input), expected: `${want}${reason ? ` / ${reason}` : ''}`, run: () => sessionOutcome(input), pass: (o) => o.outcome === want && (reason == null ? o.reason == null || want === 'needs_work' : o.reason === reason), show: (o) => `${o.outcome}${o.reason ? ` / ${o.reason}` : ''}` })

// ── shownScore / xpEligibility ───────────────────────────────────────────────────────────
const SH = qaTable(F, 'UF-shown-score', {
  level: 'unit', unit: 'shownScore / xpEligibility', file: 'src/utils/sessionScoring.js',
  title: 'shownScore() / xpEligibility() what lists show and who earns XP',
  objective: 'To verify that too_short / no_movement / wrong_exercise sessions show "No score" in lists and that only completed sessions with valid reps are XP-eligible.',
})
for (const outcome of ['too_short', 'no_movement', 'wrong_exercise']) {
  SH.case({ name: `${outcome}: stored score hidden`, attr: `{outcome:'${outcome}', accuracy_avg: 70}`, expected: 'null', run: () => shownScore({ outcome, accuracy_avg: 70 }), pass: (v) => v == null })
}
SH.case({ name: 'completed: score shown', attr: "{outcome:'completed', accuracy_avg: 82}", expected: '82', run: () => shownScore({ outcome: 'completed', accuracy_avg: 82 }), pass: (v) => v === 82 })
SH.case({ name: 'Completed with valid reps is XP-eligible', attr: "{outcome:'completed', reps_valid: 3}", expected: 'eligible', run: () => xpEligibility({ outcome: 'completed', reps_valid: 3 }), pass: (v) => v.eligible === true, show: (v) => (v.eligible ? 'eligible' : v.message) })
SH.case({ name: 'needs_work is not XP-eligible', attr: "{outcome:'needs_work', reps_valid: 0}", expected: '"No XP: no valid reps this session"', run: () => xpEligibility({ outcome: 'needs_work', reps_valid: 0 }), pass: (v) => !v.eligible && v.message === 'No XP: no valid reps this session', show: (v) => (v.eligible ? 'eligible' : v.message) })

// ── createSetTracker ─────────────────────────────────────────────────────────────────────
const ST = qaTable(F, 'UF-set-tracker', {
  level: 'unit', unit: 'createSetTracker', file: 'src/utils/setTracker.js',
  title: 'createSetTracker() one set per session: counting and auto-end',
  objective: `To verify that only valid reps advance the set, revoked reps follow the engine down, the set completes at its target and "finish" fires exactly once after ${SET_TARGET.COMPLETE_MS} ms.`,
})
const drive = (target, steps) => {
  const st = createSetTracker(target)
  const ev = []
  let last
  for (const [valid, t] of steps) { const o = st.update(valid, t); ev.push(...o.events.map((e) => `${e.type}@${t}`)); last = o.state }
  return { ev, last }
}
ST.case({ name: 'Valid reps advance the set', attr: 'target 10; valid 0→3', expected: 'repsInSet 3, no events', run: () => drive({ reps: 10 }, [[0, 0], [1, 1000], [2, 2000], [3, 3000]]), pass: (r) => r.last.repsInSet === 3 && r.ev.length === 0, show: (r) => `repsInSet ${r.last.repsInSet}, events ${fmt(r.ev)}` })
ST.case({ name: 'Rejected reps do not advance (count unchanged)', attr: 'target 10; valid stays 2 while 3 rejected', expected: 'repsInSet 2', run: () => drive({ reps: 10 }, [[2, 0], [2, 1000], [2, 2000], [2, 3000]]), pass: (r) => r.last.repsInSet === 2, show: (r) => `repsInSet ${r.last.repsInSet}` })
ST.case({ name: 'Revoked rep follows the engine down', attr: 'valid 4 → 3 (mismatch revoked one)', expected: 'repsInSet 3', run: () => drive({ reps: 10 }, [[4, 0], [3, 500]]), pass: (r) => r.last.repsInSet === 3, show: (r) => `repsInSet ${r.last.repsInSet}` })
ST.case({ name: 'Set completes at the target', attr: 'target 5; valid reaches 5 at t=5000', expected: 'set_complete@5000, counting false', run: () => drive({ reps: 5 }, [[4, 4000], [5, 5000]]), pass: (r) => r.ev.includes('set_complete@5000') && r.last.counting === false, show: (r) => `events ${fmt(r.ev)}, counting ${r.last.counting}` })
ST.case({ name: 'Finish fires once, after 2 s', attr: 'complete at 5000; updates at 6999, 7000, 9000, 12000', expected: 'finish@7000 only', run: () => drive({ reps: 5 }, [[5, 5000], [5, 6999], [5, 7000], [5, 9000], [6, 12000]]), pass: (r) => r.ev.filter((e) => e.startsWith('finish')).join() === 'finish@7000', show: (r) => fmt(r.ev) })
ST.case({ name: 'Extra reps after the target are not counted in the set', attr: 'target 5; valid 7', expected: 'repsInSet 5', run: () => drive({ reps: 5 }, [[7, 1000]]), pass: (r) => r.last.repsInSet === 5, show: (r) => `repsInSet ${r.last.repsInSet}` })
ST.case({ name: 'No target (60 s challenge) never auto-ends', attr: 'target null; valid 0→40', expected: 'phase free, no events', run: () => drive(null, [[0, 0], [20, 30000], [40, 60000]]), pass: (r) => r.last.phase === 'free' && r.ev.length === 0, show: (r) => `phase ${r.last.phase}, events ${fmt(r.ev)}` })
ST.case({ name: 'Invalid target (0 reps) behaves as free', attr: 'target {reps: 0}', expected: 'phase free', run: () => drive({ reps: 0 }, [[3, 1000]]), pass: (r) => r.last.phase === 'free', show: (r) => `phase ${r.last.phase}` })
ST.case({ name: 'Negative / fractional engine counts are sanitised', attr: 'valid -3 then 2.9', expected: 'repsInSet 0 then 2', run: () => [drive({ reps: 10 }, [[-3, 0]]).last.repsInSet, drive({ reps: 10 }, [[2.9, 0]]).last.repsInSet], pass: (v) => v[0] === 0 && v[1] === 2 })

// ── validateCustom / setupChoices / readSessionSpec / setSummary ─────────────────────────
const VC = qaTable(F, 'UF-validate-custom', {
  level: 'unit', unit: 'validateCustom', file: 'src/utils/setTracker.js',
  title: 'validateCustom() custom sets 1–5 and reps 5–50',
  objective: 'To verify the custom target limits at every boundary and that invalid types are rejected.',
})
for (const [sets, reps, ok] of [[1, 5, true], [5, 50, true], [3, 10, true], [0, 10, false], [6, 10, false], [3, 4, false], [3, 51, false], [-1, 10, false], [2.5, 10, false], ['3', 10, false], [3, NaN, false], [null, null, false]]) {
  VC.case({ name: `${fmt(sets)} × ${fmt(reps)}`, attr: `sets=${fmt(sets)}, reps=${fmt(reps)}`, expected: ok ? 'valid (no errors)' : 'rejected', run: () => validateCustom({ sets, reps }), pass: (e) => (ok ? e.length === 0 : e.length > 0), show: (e) => (e.length ? e.join('; ') : 'valid') })
}
VC.case({ name: 'Missing target object', attr: 'validateCustom(undefined)', expected: 'rejected (2 errors)', run: () => validateCustom(undefined), pass: (e) => e.length === 2, show: (e) => e.join('; ') })

const SC = qaTable(F, 'UF-setup-choices', {
  level: 'unit', unit: 'setupChoices / readSessionSpec / setSummary', file: 'src/utils/setTracker.js',
  title: 'setupChoices() / readSessionSpec() / setSummary() workout setup options and set results',
  objective: 'To verify that Gym never offers the 60 s challenge, the stored session spec is validated, and the summary describes the set result (next set, repeat, all done).',
})
SC.case({ name: 'Gym, exercise in plan', attr: "mode gym, hasPlan true", expected: "options [plan, custom], active plan", run: () => setupChoices({ mode: 'gym', hasPlan: true, choice: null }), pass: (c) => c.options.join() === 'plan,custom' && c.active === 'plan' })
SC.case({ name: 'Gym ignores a stored challenge choice', attr: "mode gym, choice 'challenge'", expected: 'active plan (no challenge in Gym)', run: () => setupChoices({ mode: 'gym', hasPlan: true, choice: 'challenge' }), pass: (c) => !c.options.includes('challenge') && c.active === 'plan' })
SC.case({ name: 'Athlete, not in plan', attr: 'mode athlete, hasPlan false', expected: 'options [challenge, custom], active custom', run: () => setupChoices({ mode: 'athlete', hasPlan: false, choice: null }), pass: (c) => c.options.join() === 'challenge,custom' && c.active === 'custom' })
const mem = (v) => ({ getItem: () => v })
SC.case({ name: 'Valid stored spec', attr: "{source:'custom', target 2×5, set 2}", expected: 'accepted', run: () => readSessionSpec(mem(JSON.stringify({ source: 'custom', target: { sets: 2, reps: 5, rest_s: 60 }, set_number: 2, group_id: 'g' }))), pass: (s) => s && s.set_number === 2 && s.target.sets === 2 })
SC.case({ name: 'Set number beyond the target', attr: 'set 4 of 3', expected: 'null (rejected)', run: () => readSessionSpec(mem(JSON.stringify({ source: 'plan', target: { sets: 3, reps: 10 }, set_number: 4 }))), pass: (s) => s === null })
SC.case({ name: 'Corrupt JSON', attr: "'{not json'", expected: 'null', run: () => readSessionSpec(mem('{not json')), pass: (s) => s === null })
SC.case({ name: 'Unknown source', attr: "source 'hack'", expected: 'null', run: () => readSessionSpec(mem(JSON.stringify({ source: 'hack' }))), pass: (s) => s === null })
const rec = (n, reached, sets = 3) => ({ target: { sets, reps: 10, rest_s: 90 }, source: 'plan', set_number: n, target_reached: reached })
SC.case({ name: 'Set 1 of 3 reached', attr: 'set 1, reached', expected: 'kind next, nextSet 2, rest 90 s', run: () => setSummary(rec(1, true)), pass: (s) => s.kind === 'next' && s.nextSet === 2 && s.detail.includes('90 s') })
SC.case({ name: 'Ended early → repeat the set', attr: 'set 2, not reached', expected: 'kind repeat, nextSet 2', run: () => setSummary(rec(2, false)), pass: (s) => s.kind === 'repeat' && s.nextSet === 2 })
SC.case({ name: 'Last set reached → all done', attr: 'set 3 of 3, reached', expected: 'kind done, no next set', run: () => setSummary(rec(3, true)), pass: (s) => s.kind === 'done' && s.nextSet === null })
SC.case({ name: '60 s challenge has no set card', attr: "source 'challenge'", expected: 'null', run: () => setSummary({ source: 'challenge', target: null }), pass: (s) => s === null })
SC.case({ name: 'Offline reached set moves the next set on', attr: 'server sets_done 1 + outbox set 2 reached', expected: 'next_set 3', run: () => mergePendingProgress({ next_set: 2, sets_done: 1, done: false, group_id: 'g' }, [{ exercise_type: 'squat', source: 'plan', target: { sets: 3, reps: 10 }, set_number: 2, target_reached: true, group_id: 'g' }], { exercise: 'squat', source: 'plan', target: { sets: 3, reps: 10 }, today: 'D', localDate: () => 'D' }), pass: (p) => p.next_set === 3 && p.sets_done === 2 })
SC.case({ name: 'Outbox record of another day is ignored', attr: 'outbox set 2 on yesterday', expected: 'next_set 2', run: () => mergePendingProgress({ next_set: 2, sets_done: 1, done: false, group_id: 'g' }, [{ exercise_type: 'squat', source: 'plan', target: { sets: 3, reps: 10 }, set_number: 2, target_reached: true }], { exercise: 'squat', source: 'plan', target: { sets: 3, reps: 10 }, today: 'D', localDate: () => 'Y' }), pass: (p) => p.next_set === 2 })

// ── athlete metrics ──────────────────────────────────────────────────────────────────────
const AM = qaTable(F, 'UF-athlete-metrics', {
  level: 'unit', unit: 'repsPerMinute / consistencyPct / fatigueCheck / challenge', file: 'src/utils/athleteMetrics.js',
  title: 'athleteMetrics: reps/min, consistency, fatigue, 60 s challenge',
  objective: 'To verify that reps/min uses active time, consistency is the share of valid reps within ±10 % of the median key metric (≥ 3 reps), fatigue compares the first and last third (≥ 6 reps, drop ≥ 10) and the 60 s personal best.',
})
const r = (acc, km = 100, valid = true) => ({ valid, accuracy_score: acc, key_metric: km })
AM.case({ name: 'Reps per minute over active time', attr: '20 valid, 60 s active', expected: '20', run: () => repsPerMinute(20, 60), pass: (v) => v === 20 })
AM.case({ name: 'Reps per minute rounds to 0.1', attr: '7 valid, 45 s', expected: '9.3', run: () => repsPerMinute(7, 45), pass: (v) => v === 9.3 })
AM.case({ name: 'Zero active time', attr: '5 valid, 0 s', expected: 'null', run: () => repsPerMinute(5, 0), pass: (v) => v === null })
AM.case({ name: 'Negative / NaN active time', attr: '5 valid, -10 s and NaN', expected: 'null, null', run: () => [repsPerMinute(5, -10), repsPerMinute(5, NaN)], pass: (v) => v[0] === null && v[1] === null })
AM.case({ name: 'Consistency ±10 % of the median', attr: 'key metrics 100, 105, 95, 130', expected: '75', run: () => consistencyPct([r(90, 100), r(90, 105), r(90, 95), r(90, 130)]), pass: (v) => v === 75 })
AM.case({ name: 'Exactly on the ±10 % band edge counts', attr: 'key metrics 100, 100, 110, 90', expected: '100', run: () => consistencyPct([r(90, 100), r(90, 100), r(90, 110), r(90, 90)]), pass: (v) => v === 100 })
AM.case({ name: 'Fewer than 3 reps', attr: '2 reps', expected: 'null', run: () => consistencyPct([r(90), r(90)]), pass: (v) => v === null })
AM.case({ name: 'Fatigue: clear drop', attr: 'accuracy 95,94,93,90,85,82,80,79,78', expected: `drop ≥ 10, message shown`, run: () => fatigueCheck([95, 94, 93, 90, 85, 82, 80, 79, 78].map((a) => r(a))), pass: (f) => f.drop >= 10 && f.message === ATHLETE_METRICS.FATIGUE_MESSAGE, show: (f) => `drop ${f.drop}, message ${f.message ? 'shown' : 'none'}` })
AM.case({ name: 'Fatigue: drop exactly 10 shows the message', attr: 'first third 90, last third 80', expected: 'drop 10, message shown', run: () => fatigueCheck([90, 90, 85, 85, 80, 80].map((a) => r(a))), pass: (f) => f.drop === 10 && !!f.message, show: (f) => `drop ${f.drop}, message ${f.message ? 'shown' : 'none'}` })
AM.case({ name: 'Fatigue: steady form', attr: '90,91,89,90,92,88', expected: 'no message', run: () => fatigueCheck([90, 91, 89, 90, 92, 88].map((a) => r(a))), pass: (f) => f.message === null, show: (f) => `drop ${f.drop}, message ${f.message ? 'shown' : 'none'}` })
AM.case({ name: 'Fatigue: fewer than 6 reps', attr: '5 reps', expected: 'null', run: () => fatigueCheck([90, 80, 70, 60, 50].map((a) => r(a))), pass: (v) => v === null })
AM.case({ name: 'Only valid reps are used', attr: '4 valid + 1 rejected, 60 s', expected: 'reps_per_min 4, consistency 100', run: () => computeAthleteMetrics({ mode: 'athlete', active_seconds: 60, reps: [r(90), r(90), r(30, 50, false), r(90), r(90, 101)] }), pass: (m) => m.reps_per_min === 4 && m.consistency_pct === 100, show: (m) => `reps/min ${m.reps_per_min}, consistency ${m.consistency_pct}` })
AM.case({ name: 'Gym sessions get no athlete metrics', attr: "mode 'gym'", expected: 'null', run: () => computeAthleteMetrics({ mode: 'gym', active_seconds: 60, reps: [r(90)] }), pass: (v) => v === null })
AM.case({ name: 'First challenge is a personal best', attr: 'score 18, no previous best', expected: 'new_best true, PB 18', run: () => challengeResult(18, null), pass: (c) => c.new_best && c.personal_best === 18 })
AM.case({ name: 'Equal to the best is not a new best', attr: 'score 18, best 18', expected: 'new_best false', run: () => challengeResult(18, 18), pass: (c) => c.new_best === false && c.personal_best === 18 })
AM.case({ name: 'Countdown at 0 / 59 / 60 / 75 s', attr: 'started 0, now 0, 59 000, 60 000, 75 000 ms', expected: '60, 1, 0, 0', run: () => [0, 59000, 60000, 75000].map((t) => challengeRemaining(0, t)), pass: (v) => v.join() === '60,1,0,0' })

// ── isCompleted (record) vs backend status_of ────────────────────────────────────────────
const IC = qaTable(F, 'UF-is-completed', {
  level: 'unit', unit: 'isCompleted', file: 'src/utils/sessionRecord.js',
  title: 'isCompleted() completed-session rule for local (outbox) records',
  objective: 'To verify the completed rule (outcome completed AND ≥ 20 s active AND ≥ 1 valid rep), and that it matches the backend rule (sessions.service.status_of) for a reached set shorter than 20 s.',
})
for (const [name, rec2, want] of [
  ['Completed, 20 s, 1 valid', { outcome: 'completed', active_seconds: 20, reps_valid: 1 }, true],
  ['19 s active', { outcome: 'completed', active_seconds: 19, reps_valid: 5 }, false],
  ['0 valid reps', { outcome: 'completed', active_seconds: 60, reps_valid: 0 }, false],
  ['Outcome needs_work', { outcome: 'needs_work', active_seconds: 60, reps_valid: 2 }, false],
  ['Old record without an outcome', { active_seconds: 30, reps_valid: 3 }, true],
  ['Reached set of 8 reps in 12 s (backend: completed)', { outcome: 'completed', active_seconds: 12, reps_valid: 8, target: { sets: 3, reps: 8 }, set_number: 1, target_reached: true }, true],
]) IC.case({ name, attr: JSON.stringify(rec2), expected: String(want), run: () => isCompleted(rec2), pass: (v) => v === want })

// ── landmark stabilizer ──────────────────────────────────────────────────────────────────
const LS = qaTable(F, 'UF-stabilizer', {
  level: 'unit', unit: 'createLandmarkStabilizer', file: 'src/utils/landmarkStabilizer.js',
  title: 'createLandmarkStabilizer() per-joint hold of unreliable landmarks',
  objective: 'To verify that a low-visibility landmark keeps its last good position for ≤ 200 ms and is then marked missing (visibility 0), and that a pose gap > 500 ms starts fresh.',
})
const body = (vis, x = 0.5) => Array.from({ length: 33 }, (_, i) => ({ x: i === 13 ? x : 0.3 + (i % 5) * 0.05, y: 0.2 + Math.floor(i / 5) * 0.08, z: 0, visibility: i === 13 ? vis : 0.99 }))
const runStab = (frames) => { const s = createLandmarkStabilizer(); return frames.map(([vis, t, x]) => s.process(body(vis, x), null, t, 30).image[13]) }
LS.case({ name: 'Visible landmark passes through', attr: 'elbow vis 0.9', expected: 'same position, visible', run: () => runStab([[0.9, 0, 0.5]]).at(-1), pass: (p) => p.x === 0.5 && p.visibility === 0.9, show: (p) => `x ${p.x}, vis ${p.visibility}` })
LS.case({ name: 'Low visibility within 200 ms → last good position held', attr: 'good at 0 ms (x 0.5); vis 0.2 at 100 ms (x 0.9)', expected: 'x 0.5 held', run: () => runStab([[0.9, 0, 0.5], [0.2, 100, 0.9]]).at(-1), pass: (p) => p.x === 0.5 && p.visibility > 0, show: (p) => `x ${p.x}, vis ${p.visibility}` })
LS.case({ name: 'Exactly 200 ms → still held', attr: 'good at 0; vis 0.2 at 200 ms', expected: 'held', run: () => runStab([[0.9, 0, 0.5], [0.2, 200, 0.9]]).at(-1), pass: (p) => p.x === 0.5 && p.visibility > 0, show: (p) => `x ${p.x}, vis ${p.visibility}` })
LS.case({ name: 'After 200 ms → missing (visibility 0)', attr: 'good at 0; vis 0.2 at 100, 233 ms', expected: 'visibility 0', run: () => runStab([[0.9, 0, 0.5], [0.2, 100, 0.9], [0.2, 233, 0.9]]).at(-1), pass: (p) => p.visibility === 0, show: (p) => `x ${p.x}, vis ${p.visibility}` })
LS.case({ name: 'Pose gap > 500 ms starts fresh', attr: 'good at 0 (x 0.5); next frame at 700 ms vis 0.2', expected: 'nothing held → visibility 0', run: () => runStab([[0.9, 0, 0.5], [0.2, 700, 0.9]]).at(-1), pass: (p) => p.visibility === 0, show: (p) => `x ${p.x}, vis ${p.visibility}` })
LS.case({ name: 'No pose (null) is returned unchanged', attr: 'process(null)', expected: 'image null', run: () => createLandmarkStabilizer().process(null, null, 0, 30).image, pass: (v) => v === null })
