// AI Coach (utils/coachKnowledge.js): every intent, its answer built from the app's own content
// (specs, plan volumes, the user's saved session), and the fallback. No network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchIntent, buildAnswer, SUGGESTED_QUESTIONS, CAN_ANSWER, sessionNotCountedLine, detectExercise } from '../src/utils/coachKnowledge.js'
import { MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'
import { planVolume, volumeText } from '../src/utils/workoutPlanGenerator.js'

const SESSION = { exercise_type: 'squat', started_at: '2026-10-17T10:00:00Z', reps_valid: 7, reps_rejected: 3,
  accuracy_avg: 81.4, rejected_reasons: { partial_range: 2, knee_valgus: 1 } }

test('the suggested questions hit their intents', () => {
  assert.deepEqual(SUGGESTED_QUESTIONS.map((q) => matchIntent(q).intent), ['exercise', 'not_counted', 'term', 'xp', 'sets'])
  assert.equal(matchIntent('How do I do a proper squat?').exercise, 'squat')
  assert.equal(matchIntent('What does knee valgus mean?').term, 'knee valgus')
})

test('exercise detection: only selectable exercises', () => {
  assert.equal(detectExercise('tips for push ups'), 'pushup')
  assert.equal(detectExercise('my bicep curls'), 'dumbbell_bicep_curl')
  assert.equal(detectExercise('bent-over row form'), null)            // hidden since 2026-12-05
  assert.equal(detectExercise('side bends'), 'dumbbell_side_bend')
  assert.equal(detectExercise('how to deadlift'), null)
})

test('exercise: cues come from the live movement spec', () => {
  const a = buildAnswer(matchIntent('How do I do a proper squat?'))
  assert.match(a, /^Squat/)
  const cue = MOVEMENT_SPECS.squat.stabilizers.find((c) => c.id === 'knee_valgus').cue
  assert.ok(a.includes(cue))
  assert.ok(a.includes(MOVEMENT_SPECS.squat.rangeCue))
  assert.match(buildAnswer(matchIntent('push-up technique')), /^Push-up/)
})

test('not counted: the user\'s own last session, or a clear "no sessions"', () => {
  const m = matchIntent('Why was my rep not counted?')
  const a = buildAnswer(m, { session: SESSION })
  assert.ok(a.startsWith('In your last squat session (17 Oct) 3 reps were not counted: partial range'))
  assert.match(a, /×2, knees caving in ×1\./)
  assert.match(buildAnswer(m, { session: null }), /no saved sessions yet/)
  assert.match(sessionNotCountedLine({ ...SESSION, reps_rejected: 0, rejected_reasons: {} }), /every rep attempt was counted \(7 valid\)/)
  assert.match(buildAnswer(matchIntent('why were my curls rejected'), { session: null }), /no saved dumbbell bicep curl session yet/)
})

test('term: definition plus the live cue', () => {
  const a = buildAnswer(matchIntent('What does knee valgus mean?'))
  assert.match(a, /collapse inwards/)
  assert.ok(a.includes(MOVEMENT_SPECS.squat.stabilizers.find((c) => c.id === 'knee_valgus').cue))
  assert.equal(matchIntent('what is hip sag').intent, 'term')
})

test('xp: the documented rules', () => {
  const a = buildAnswer(matchIntent('How is XP calculated?'))
  for (const s of ['50 base XP', '+5 XP', '+20', '+100', '1,500', '500 + (N−1) × 100', '8,100']) assert.ok(a.includes(s), s)
})

test('sets: the user\'s own plan volume', () => {
  const m = matchIntent('How many sets should I do?')
  const gym = buildAnswer(m, { profile: { preferred_mode: 'gym', fitness_level: 'beginner' }, planWeek: 1 })
  assert.ok(gym.includes(volumeText(planVolume('gym', 'beginner', 1))))
  const ath = buildAnswer(m, { profile: { preferred_mode: 'athlete', fitness_level: 'advanced' }, planWeek: 2 })
  assert.ok(ath.includes(volumeText(planVolume('athlete', 'advanced', 2))))
  assert.match(ath, /Athlete mode, advanced, week 2/)
})

test('last session summary and greeting', () => {
  const a = buildAnswer(matchIntent('how did I do in my last workout?'), { session: SESSION })
  assert.match(a, /Squat on 17 Oct — 7 valid reps, score 81 %/)
  assert.equal(matchIntent('hello').intent, 'greeting')
})

test('unknown question → polite fallback listing what it can answer', () => {
  for (const q of ['What is the weather today?', 'tell me a joke', '', '   ']) {
    const m = matchIntent(q)
    assert.equal(m.intent, 'fallback', q)
    const a = buildAnswer(m)
    assert.match(a, /can’t answer that one yet/)
    for (const c of CAN_ANSWER) assert.ok(a.includes(c))
  }
})
