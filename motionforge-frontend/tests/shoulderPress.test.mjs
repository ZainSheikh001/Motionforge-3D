// Shoulder press (2026-12-05): in the app exactly like the other exercises — catalog, both modes, the hidden row's plan
// slot, camera view hint, injury regions / alternatives / check-in, calories, Coach and the classifier.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { VISIBLE_EXERCISES, EXERCISE_META, MODE_EXERCISE_KEYS, getExercisesForMode, isVisibleExercise, UPRIGHT_EXERCISE_SET } from '../src/utils/exerciseCatalog.js'
import { planDays } from '../src/utils/workoutPlanGenerator.js'
import { MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'
import { INJURY_EXERCISE_REGIONS, INJURY_REGION_OF_KEY } from '../src/utils/constants.js'
import { RECOMMENDATIONS, safeAlternatives, loads, exerciseWord, checkinQuestion } from '../src/utils/injuryLibrary.js'
import { INJURY_RECOMMENDATIONS } from '../src/utils/injuryRecommendations.js'
import { MET_RANGE, metFor } from '../src/utils/calories.js'
import { detectExercise } from '../src/utils/coachKnowledge.js'
import { CLASSIFIER_SUPPORTED_EXERCISES } from '../src/utils/exerciseClassifier.js'

const P = 'dumbbell_shoulder_press'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('catalog: visible, in Gym AND Athlete in the row\'s slot, upright, own name / colour / camera hint', () => {
  assert.ok(VISIBLE_EXERCISES.includes(P) && isVisibleExercise(P))
  assert.ok(!VISIBLE_EXERCISES.includes('dumbbell_bent_over_row'))
  assert.equal(EXERCISE_META[P].name, 'Dumbbell Shoulder Press')
  assert.equal(EXERCISE_META[P].color, 'text-violet-400')
  assert.match(EXERCISE_META[P].cameraHint, /45°.*side-on/)
  assert.equal(MODE_EXERCISE_KEYS.gym[2], P)
  assert.equal(MODE_EXERCISE_KEYS.athlete[2], P)
  assert.ok(getExercisesForMode('gym').some((e) => e.key === P) && getExercisesForMode('athlete').some((e) => e.key === P))
  assert.ok(UPRIGHT_EXERCISE_SET.has(P))
})

test('plans: the press replaces the row on the same days (Gym Upper, Athlete B), same volumes', () => {
  for (const goal of ['strength', 'muscle', 'weight', 'active']) {
    const upper = planDays('gym', goal).find((d) => d.exercises.includes('dumbbell_bicep_curl'))
    assert.deepEqual(upper.exercises, ['dumbbell_bicep_curl', P, 'pushup'], goal)
  }
  for (const goal of ['stamina', 'calories', 'agility']) {
    assert.ok(planDays('athlete', goal).some((d) => d.exercises.join() === [P, 'dumbbell_side_bend', 'pushup'].join()), goal)
  }
})

test('views: front / 45° only — the spec and the Workout Setup hint say so', () => {
  assert.deepEqual(MOVEMENT_SPECS[P].views, ['front', 'diagonal'])
  assert.match(MOVEMENT_SPECS[P].viewHint, /45°/)
  assert.match(read('src/pages/workout/WorkoutSetupPage.jsx'), /cameraHint/)
})

test('injury: shoulder / elbow + back regions, knee alternative only, advice cards', () => {
  assert.deepEqual(INJURY_EXERCISE_REGIONS[P], ['shoulder', 'spine'])
  assert.equal(INJURY_REGION_OF_KEY.elbow_flare, 'shoulder')
  assert.equal(INJURY_REGION_OF_KEY.back_arch, 'spine')
  assert.equal(INJURY_REGION_OF_KEY.arm_down, null)
  assert.ok(RECOMMENDATIONS.knee.alternatives.includes(P) && !loads(P, 'knee'))
  assert.ok(!RECOMMENDATIONS.spine.alternatives.includes(P) && !RECOMMENDATIONS.shoulder.alternatives.includes(P))
  assert.ok(!safeAlternatives({ shoulder: true }).includes(P) && !safeAlternatives({ spine: true }).includes(P))
  assert.ok(safeAlternatives({ knee: true }).includes(P))
  assert.equal(exerciseWord(P), 'shoulder press')
  assert.equal(checkinQuestion(INJURY_EXERCISE_REGIONS[P]), 'How do your shoulder / elbow and back feel?')
  assert.ok(INJURY_RECOMMENDATIONS.spine.some((r) => r.exercise === P) && INJURY_RECOMMENDATIONS.shoulder.some((r) => r.exercise === P))
})

test('calories: the 2024 Compendium free-weight range (02054 3.5 → 02050 6.0)', () => {
  assert.deepEqual(MET_RANGE[P].codes, ['02054', '02050'])
  assert.equal(metFor(P, 0, 60), 3.5)
  assert.equal(metFor(P, 20, 60), 6.0)
})

test('Coach recognises it; the classifier names it', () => {
  assert.equal(detectExercise('how do I do a shoulder press'), P)
  assert.equal(detectExercise('overhead presses hurt my back'), P)
  assert.equal(detectExercise('are my squats ok'), 'squat')
  assert.ok(CLASSIFIER_SUPPORTED_EXERCISES.has(P))
  const model = JSON.parse(read('src/utils/exerciseClassifierModel.json'))
  assert.ok(model.classes.includes(P) && model.classes.length === 8)
})
