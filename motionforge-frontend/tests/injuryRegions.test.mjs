// Bug fix (2026-12-02): one bicep curl session showed "YOUR FIRST SESSION · KNEE LOW". Only the regions a session covers
// (checked in its view AND loaded by its exercise, or with a recorded form error) are shown. Mirrors
// motionforge-backend/tests/test_injury_regions.py on the JS tracker.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildInjurySummary } from '../src/utils/injuryTracker.js'
import { INJURY_EXERCISE_REGIONS } from '../src/utils/constants.js'

const REGIONS = ['knee', 'spine', 'shoulder']
const NOW = '2026-12-02T12:00:00Z'
const rep = (errors = []) => ({ valid: true, rejected_reason: null, accuracy_score: 90, duration_ms: 2000, errors })
const sess = (i, exercise, hoursAgo = 1, o = {}) => ({ id: `s${i}`, started_at: new Date(Date.parse(NOW) - hoursAgo * 3600000).toISOString(),
  active_seconds: 60, exercise_type: exercise, reps: Array.from({ length: 8 }, () => rep()), ...o })
const summary = (sessions) => buildInjurySummary(sessions, { now: NOW, today: '2026-12-02' })

for (const exercise of Object.keys(INJURY_EXERCISE_REGIONS)) {
  test(`one ${exercise} session shows only its regions`, () => {
    const ls = summary([sess(1, exercise)]).latest_session
    const want = REGIONS.filter((r) => INJURY_EXERCISE_REGIONS[exercise].includes(r))
    assert.deepEqual(ls.covered, want)
    assert.ok(want.includes(ls.region))
    for (const r of REGIONS) assert.equal(ls.regions[r].score != null, want.includes(r), `${exercise} ${r}`)
  })
}

test('the reported bug: one curl never shows the knee (curl = shoulder / elbow + back since 2026-12-06)', () => {
  const ls = summary([sess(1, 'dumbbell_bicep_curl')]).latest_session
  assert.ok(['shoulder', 'spine'].includes(ls.region))
  assert.deepEqual(ls.covered, ['spine', 'shoulder'])
  assert.equal(ls.regions.knee.level, null)
})

for (const [a, b] of [['dumbbell_bicep_curl', 'squat'], ['dumbbell_side_bend', 'pushup'], ['hip_thrust', 'dumbbell_bicep_curl'], ['dumbbell_bent_over_row', 'deadlift']]) {
  test(`${a} + ${b} → both sets of regions, nothing else`, () => {
    const s = summary([sess(1, a, 3), sess(2, b, 1)])
    const want = new Set([...INJURY_EXERCISE_REGIONS[a], ...INJURY_EXERCISE_REGIONS[b]])
    assert.deepEqual(new Set(REGIONS.filter((r) => s.regions[r].covered)), want)
    assert.ok(s.overall.region == null || want.has(s.overall.region))
  })
}

test('the page shows only covered regions and "Not enough data yet", never a fallback', () => {
  const page = readFileSync(new URL('../src/pages/injury/InjuryAnalysisPage.jsx', import.meta.url), 'utf8')
  assert.match(page, /const isShown = \(reg\) => !!reg && reg\.covered !== false/)
  assert.match(page, /: 'Not enough data yet'\}/)
  assert.match(page, /REGIONS\.filter\(\(r\) => isShown\(data\.regions\[r\]\)\)\.map\(\(r\) => <RegionCard/)
  assert.match(page, /<BodyFigure regions=\{shownRegions\(data\.regions\)\} \/>/)
  assert.doesNotMatch(page, /'Nothing checked yet'/)
})
