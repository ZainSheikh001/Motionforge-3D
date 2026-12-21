/** Injury module Part B (I3): library, wording, body check lines, live banner flag reading, exercise regions parity. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { INJURY_EXERCISE_REGIONS, INJURY_REGION_OF_KEY } from '../src/utils/constants.js'
import { VISIBLE_EXERCISES } from '../src/utils/exerciseCatalog.js'
import { sessionInjury } from '../src/utils/injuryRisk.js'
import { historyRegions, sessionBodyCheck, topErrors } from '../src/utils/injuryTracker.js'
import { DISCLAIMER, ERROR_WORDS, RECOMMENDATIONS, bannerText, loads, reasonText } from '../src/utils/injuryLibrary.js'

const root = new URL('../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
// code without comments (doc comments may name the rules they follow)
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
const visible = VISIBLE_EXERCISES.map((e) => (typeof e === 'string' ? e : e.key))

test('Roman Urdu words (and spelling variants) in the injury history', () => {
  assert.deepEqual(historyRegions('ghutna'), ['knee'])
  assert.deepEqual(historyRegions('Ghutnay mein dard, gutna'), ['knee'])
  assert.deepEqual(historyRegions('kamar dard'), ['spine'])
  assert.deepEqual(historyRegions('kammar'), ['spine'])
  assert.deepEqual(historyRegions('gardan / gerdan'), ['spine'])
  assert.deepEqual(historyRegions('kandha, khandhay'), ['shoulder'])
  assert.deepEqual(historyRegions('Qamar Ali'), [])                        // a name, not "kamar"
  assert.deepEqual(historyRegions('kamra, gardener'), [])
})

test('the backend mirrors the exercise → region table', () => {
  const py = read('motionforge-backend/app/injury/catalog.py')
  const block = py.slice(py.indexOf('EXERCISE_REGIONS = {'), py.indexOf('RECOVERY_WEEKS'))
  const got = Object.fromEntries([...block.matchAll(/"([a-z_]+)": \[([^\]]*)\]/g)].map(([, ex, l]) => [ex, [...l.matchAll(/"([a-z]+)"/g)].map((m) => m[1])]))
  assert.deepEqual(got, INJURY_EXERCISE_REGIONS)
  for (const ex of visible) assert.ok(INJURY_EXERCISE_REGIONS[ex]?.length, ex)
})

test('recommendations: one library, safer alternatives are SUPPORTED and do not load the region', () => {
  for (const [region, rec] of Object.entries(RECOMMENDATIONS)) {
    assert.ok(rec.cue && rec.drills.length && rec.load, region)
    for (const ex of rec.alternatives) {
      assert.ok(visible.includes(ex), `${ex} is not a supported exercise`)
      assert.equal(loads(ex, region), false, `${ex} loads the ${region}`)
    }
  }
})

test('every region key has plain words; reasons read like the spec', () => {
  for (const [k, r] of Object.entries(INJURY_REGION_OF_KEY)) if (r) assert.ok(ERROR_WORDS[k], k)
  assert.equal(reasonText({ key: 'knee_valgus', exercise: 'squat', reps: 9, of: 30, period: 'week' }), 'knee caved in on 9 of 30 squat reps this week')
  assert.equal(bannerText('knee_valgus', 3), 'Knee caving on 3 reps: slow down or end the set')
})

test('wording: "form risk" / "body check", never "injury detected"; the exact footer', () => {
  assert.equal(DISCLAIMER, 'General training guidance, not medical advice. Stop and consult a professional if you feel pain.')
  const files = ['motionforge-frontend/src/utils/injuryLibrary.js', 'motionforge-frontend/src/pages/injury/InjuryAnalysisPage.jsx',
    'motionforge-frontend/src/pages/injury/RecommendationsPage.jsx',
    ...readdirSync(new URL('motionforge-frontend/src/components/injury/', root)).map((f) => `motionforge-frontend/src/components/injury/${f}`)]
  for (const f of files) assert.doesNotMatch(code(f), /injury detected/i, f)
})

test('summary line and top errors come from the saved record only', () => {
  const rep = (keys) => ({ valid: true, duration_ms: 2000, errors: keys.map((key) => ({ key, duration_ms: 1500 })) })
  const reps = [...Array(5)].map(() => rep(['knee_valgus'])).concat([...Array(19)].map(() => rep([])))
  const rec = { exercise_type: 'squat', active_seconds: 60, started_at: '2026-11-29T10:00:00Z', reps }
  const b = sessionBodyCheck(rec)
  assert.equal(b.region, 'knee')
  assert.deepEqual([b.top.key, b.top.reps, b.top.of], ['knee_valgus', 5, 24])
  // knee: 100·7500/60000 + 50·7500/60000 + 20 (one streak) = 38.75 → 38.8 Medium
  assert.deepEqual([b.score, b.level], [38.8, 'Medium'])
  assert.equal(sessionBodyCheck({ ...rec, exercise_type: 'posture_analysis' }), null)
  const t = topErrors([rec], Date.parse('2026-12-20T00:00:00Z'))
  assert.equal(t.knee.period, 'window')
})

test('the live banner reads the engine\'s own flags (injuryRisk.sessionInjury wording)', () => {
  const src = read('motionforge-frontend/src/utils/injuryRisk.js')
  assert.match(src, /description: `\$\{f\.key\.replace\(\/_\/g, ' '\)\} in \$\{INJURY\.CONSECUTIVE_REPS_THRESHOLD\} reps in a row`/)
  const reps = [...Array(3)].map(() => ({ errors_detected: ['knee_valgus'] }))
  const flags = sessionInjury({ exercise: 'squat', reps }).flags
  assert.equal(flags[0].description, 'knee valgus in 3 reps in a row')
  const banner = code('motionforge-frontend/src/components/injury/LiveFlagBanner.jsx')
  assert.doesNotMatch(banner, /backdrop-filter|backdrop-blur|className="[^"]*\bglass\b(?!-solid)/)
})

test('the live page change is only placing the banner', () => {
  const page = read('motionforge-frontend/src/pages/workout/LiveWorkoutPage.jsx')
  const uses = page.split('\n').filter((l) => l.includes('LiveFlagBanner'))
  assert.equal(uses.length, 2)                                   // the import + the placement
  assert.match(uses[1], /<LiveFlagBanner reps=\{sessionReps\} exercise=\{exerciseType\} onEndSet=\{handleEnd\} \/>/)
})
