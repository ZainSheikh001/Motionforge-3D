// Injury Risk page (utils/injuryRiskReport.js): empty state, region mapping, level thresholds
// below / at / above, trend, window and session filters. Pure — saved-session shapes only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildInjuryReport, faultRegion, faultLabel, repFaults, riskLevelFor, trendFor } from '../src/utils/injuryRiskReport.js'
import { INJURY_RISK_REPORT as R } from '../src/utils/constants.js'

const NOW = Date.parse('2026-10-18T12:00:00Z')
const daysAgo = (d) => new Date(NOW - d * 24 * 3600 * 1000).toISOString()
const rep = (errors = [], rejected = null) => ({ valid: !rejected, rejected_reason: rejected, errors: errors.map((key) => ({ key })) })
const session = (d, reps, extra = {}) => ({ started_at: daysAgo(d), active_seconds: 60, exercise_type: 'squat', reps, ...extra })
const clean = (n) => Array.from({ length: n }, () => rep())

test('no sessions / no reps → empty (never invented numbers)', () => {
  assert.equal(buildInjuryReport([], NOW).empty, true)
  assert.equal(buildInjuryReport(undefined, NOW).empty, true)
  const r = buildInjuryReport([session(1, [])], NOW)
  assert.equal(r.empty, true)
  assert.equal(r.regions, null)
})

test('sessions under 20 s active, older than 14 days, or posture analysis are skipped', () => {
  const faulty = Array.from({ length: 10 }, () => rep(['knee_valgus']))
  assert.equal(buildInjuryReport([session(1, faulty, { active_seconds: R.MIN_ACTIVE_S - 1 })], NOW).empty, true)
  assert.equal(buildInjuryReport([session(R.WINDOW_DAYS + 0.1, faulty)], NOW).empty, true)
  assert.equal(buildInjuryReport([session(1, faulty, { exercise_type: 'posture_analysis' })], NOW).empty, true)
  const ok = buildInjuryReport([session(1, faulty, { active_seconds: R.MIN_ACTIVE_S })], NOW)
  assert.equal(ok.empty, false)
  assert.equal(ok.sessionsUsed, 1)
})

test('region mapping: stored keys (with side suffix) and rejection reasons', () => {
  assert.equal(faultRegion('knee_valgus'), 'knee')
  assert.equal(faultRegion('heel_lift_left'), 'knee')
  assert.equal(faultRegion('heels_lifted'), 'knee')
  assert.equal(faultRegion('back_moved'), 'spine')
  assert.equal(faultRegion('hip_sag'), 'spine')
  assert.equal(faultRegion('torso_swing'), 'spine')
  assert.equal(faultRegion('elbow_drift_right'), 'shoulder')
  assert.equal(faultRegion('arm_swing'), 'shoulder')
  assert.equal(faultRegion('forearm_path_left'), 'shoulder')
  for (const none of ['partial_range', 'range_body', 'range_left', 'different_movement', 'exercise_mismatch', 'too_fast', 'knees_down', 'arm_raise_left'])
    assert.equal(faultRegion(none), null, none)
  assert.deepEqual(repFaults(rep(['heel_lift_left', 'heel_lift_right'], 'heels_lifted')).sort(), ['heel_lift', 'heels_lifted'])
  assert.equal(faultLabel('knee_valgus'), 'Knees caving in')
  assert.equal(faultLabel('arm_swing'), 'Arm swinging')
})

test('a rep counts once per region; different-movement attempts are left out', () => {
  const reps = [rep(['knee_valgus', 'heel_lift_left'], 'knee_valgus'), rep(['forward_lean']), rep([], 'different_movement'), rep([], 'partial_range')]
  const r = buildInjuryReport([session(1, reps)], NOW)
  assert.equal(r.reps, 3)                                     // the different-movement attempt isn't a rep of the exercise
  assert.equal(r.regions.knee.count, 1)
  assert.equal(r.regions.spine.count, 1)
  assert.equal(r.regions.shoulder.count, 0)
  assert.equal(r.regions.knee.topFault.key, 'knee_valgus')
  assert.equal(r.regions.shoulder.topFault, null)
})

test('level thresholds: below / at / above Medium and High, and the minimum fault reps', () => {
  assert.equal(riskLevelFor(R.MEDIUM_SHARE - 0.001, 10), 'Low')
  assert.equal(riskLevelFor(R.MEDIUM_SHARE, 10), 'Medium')
  assert.equal(riskLevelFor(R.MEDIUM_SHARE + 0.001, 10), 'Medium')
  assert.equal(riskLevelFor(R.HIGH_SHARE - 0.001, 10), 'Medium')
  assert.equal(riskLevelFor(R.HIGH_SHARE, 10), 'High')
  assert.equal(riskLevelFor(R.HIGH_SHARE + 0.001, 10), 'High')
  assert.equal(riskLevelFor(1, R.MIN_FAULT_REPS - 1), 'Low')         // 1 bad rep out of 1 isn't a pattern
  assert.equal(riskLevelFor(1, R.MIN_FAULT_REPS), 'High')
  // through the report: 20 reps, 2 / 5 faulty knees → 10 % Medium, 25 % High; 1 → Low
  const knees = (n) => buildInjuryReport([session(1, [...Array.from({ length: n }, () => rep(['knee_valgus'])), ...clean(20 - n)])], NOW).regions.knee
  assert.equal(knees(1).level, 'Low')
  assert.equal(knees(2).level, 'Medium')
  assert.equal(knees(4).level, 'Medium')
  assert.equal(knees(5).level, 'High')
  assert.equal(knees(5).share, 0.25)
})

test('overall = the worst region', () => {
  const reps = [...Array.from({ length: 3 }, () => rep(['elbow_drift_left'])), ...Array.from({ length: 6 }, () => rep(['hip_sag'])), ...clean(11)]
  const r = buildInjuryReport([session(1, reps)], NOW)
  assert.equal(r.regions.shoulder.level, 'Medium')
  assert.equal(r.regions.spine.level, 'High')
  assert.deepEqual([r.overall.level, r.overall.region], ['High', 'spine'])
  const allClean = buildInjuryReport([session(1, clean(10))], NOW)
  assert.equal(allClean.overall.level, 'Low')
})

test('trend: last 7 days vs the 7 before', () => {
  assert.equal(trendFor(0.30, 0.10).dir, 'worse')
  assert.equal(trendFor(0.10, 0.30).dir, 'better')
  assert.equal(trendFor(0.12, 0.10).dir, 'same')
  assert.equal(trendFor(0.10 + R.TREND_DELTA, 0.10).dir, 'worse')
  assert.equal(trendFor(0.10, null).dir, 'none')
  const recent = session(2, [...Array.from({ length: 4 }, () => rep(['knee_valgus'])), ...clean(6)])     // 40 %
  const before = session(10, [rep(['knee_valgus']), ...clean(9)])                                          // 10 %
  const r = buildInjuryReport([recent, before], NOW)
  assert.equal(r.regions.knee.trend.dir, 'worse')
  assert.equal(r.regions.knee.trend.current, 0.4)
  assert.equal(r.regions.knee.trend.previous, 0.1)
  assert.equal(r.sessionsUsed, 2)
  assert.equal(buildInjuryReport([recent], NOW).regions.knee.trend.dir, 'none')   // nothing before → no trend
})
