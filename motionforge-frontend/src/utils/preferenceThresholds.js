import { THRESHOLDS } from './constants'

const EXERCISE_KEYS = {
  squat:                   'SQUAT',
  pushup:                  'PUSHUP',
  lunge:                   'LUNGE',
  deadlift:                'DEADLIFT',
  dumbbell_shoulder_press: 'DUMBBELL_SHOULDER_PRESS',
  dumbbell_bicep_curl:     'DUMBBELL_BICEP_CURL',
  dumbbell_hammer_curl:    'DUMBBELL_HAMMER_CURL',
  dumbbell_lateral_raise:  'DUMBBELL_LATERAL_RAISE',
  jumping_jacks:           'JUMPING_JACKS',
  high_knees:              'HIGH_KNEES',
  posture_analysis:        'POSTURE_ANALYSIS',
}

/**
 * Returns the universal thresholds for an exercise.
 * All exercises use the base THRESHOLDS values — no scaling by user preferences.
 */
export function getExerciseThresholds(exerciseType) {
  const key = EXERCISE_KEYS[exerciseType]
  const raw = key ? THRESHOLDS[key] : THRESHOLDS.SQUAT
  return { ...raw }
}
