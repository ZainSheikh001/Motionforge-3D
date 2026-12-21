// E2E findings (2026-12-06, the full-flow test as a real user): the frontend fixes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shareOf, looksShared, MEAL_SHARES } from '../src/utils/nutrition/mealRecord.js'
import { ERROR_LABELS, PASSWORD_RULES } from '../src/utils/constants.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('7: a shared platter — "How much of it did you eat?" scales every item before it is saved', () => {
  const pulao = { ai: true, custom_name: 'pulao', grams: 1200, base_grams: 1200, pieces: null, ai_per100: { kcal: 158, protein: 3, carbs: 26, fat: 4.5, fiber: 1 }, kcal: 1896 }
  const chicken = { ...pulao, custom_name: 'chicken legs', grams: 900, pieces: 7 }
  const q = shareOf([pulao, chicken], 0.25)
  assert.deepEqual(q.map((x) => [x.grams, x.pieces, x.kcal]), [[300, null, 474], [225, 2, 355.5]])
  assert.equal(shareOf([pulao], 1)[0], pulao)                                                   // "All of it" changes nothing
  assert.deepEqual(MEAL_SHARES.map(([, l]) => l), ['All of it', 'Half', 'A third', 'A quarter'])
  assert.ok(looksShared('Shared serving platter (about 40 cm across) estimated as a whole'))
  assert.ok(!looksShared('one plate of rice and chicken'))
  const page = read('src/pages/nutrition/LogMealPage.jsx')
  assert.match(page, /const record = buildMealRecord\(\{ items: eaten, mode, mealType \}\)/)
  assert.match(page, /This looks like a shared dish\. How much of it did you eat\?/)
})

test('6: the photo privacy line tells the truth (the Claude food API sends the photo to the food server)', () => {
  const page = read('src/pages/nutrition/LogMealPage.jsx')
  assert.match(page, /\{viaClaude\s+\? 'Photos are sent to our food server to be analysed, then deleted\. Only the food list is saved\.'\s+: 'Photos are analysed on this device and never uploaded\.'\}/)
})

test('10: the Dashboard follows the loaded profile (a fresh login no longer shows "Set up plan" on a rest day)', () => {
  const d = read('src/pages/dashboard/DashboardPage.jsx')
  assert.match(d, /const prefs {4}= useMemo\(\(\) => prefsFromProfile\(profile\) \|\| getLocalWorkoutPrefs\(\), \[profile\]\)/)
})

test('12 + 15: a wrong-exercise Summary shows no form cues / form tips; "Set done" wording', () => {
  const c = read('src/components/workout/SessionSummaryContent.jsx')
  assert.match(c, /const otherMovement = record\.outcome === 'wrong_exercise'/)
  assert.match(c, /Not judged: most of this session was a different movement/)
  const s = read('src/components/workout/SetResultCard.jsx')
  assert.match(s, /const head = n === 1 \? 'Set done 🎉' : `All \$\{n\} sets done 🎉`/)
  assert.match(s, /return record\?\.source === 'plan' \? `\$\{head\} – exercise complete for today` : head/)
})

test('8: an unplayable video format says why at once (not after the 30 s timeout)', async () => {
  const { videoErrorText } = await import('../src/hooks/usePoseDetection.js').catch(() => ({}))
  const src = read('src/hooks/usePoseDetection.js')
  assert.match(src, /if \(video\.error\) \{ reject\(new Error\(videoErrorText\(video\.error\)\)\); return \}/)
  if (videoErrorText) assert.match(videoErrorText({ code: 4 }), /HEVC/)
})

test('11 / 16 / 17 / 20 / 21: wording and small rules', () => {
  assert.match(read('src/pages/onboarding/WorkoutPlanPage.jsx'), /label: 'Fitness level'/)
  assert.equal(ERROR_LABELS.arm_down, 'Arm lowered (not a press)')
  assert.match(read('src/pages/injury/RecommendationsPage.jsx'), /Every exercise in the app uses this area: rest it, or use the easier moves below\./)
  assert.equal(PASSWORD_RULES.MIN_LENGTH, 8)
  assert.match(read('../motionforge-backend/app/auth/schemas.py'), /PASSWORD_MIN = 8\b/)
  assert.equal((read('src/pages/journey/JourneyPage.jsx').match(/initialDimension=\{\{ width: 320, height: 160 \}\}/g) ?? []).length, 3)
})
