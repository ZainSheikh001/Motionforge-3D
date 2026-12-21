import { MODES } from './constants'

/**
 * Exercises with live pose evaluation implemented today — each backed by a measured
 * real-data accuracy number:
 *   squat, deadlift, dumbbell_bicep_curl, hip_thrust — ≥80% classifier accuracy
 *     (ml-pipeline/export_classifier.py)
 *   pushup, dumbbell_side_bend, dumbbell_bent_over_row — trained and validated on the
 *     Multi-View Fitness Exercise dataset, 26 subjects (ml-pipeline/fitness7/README.md)
 *   dumbbell_shoulder_press — same dataset, added 2026-12-05 (classifier 94.8%, front / 45° only)
 * Lunge, Lateral Raise, Jumping Jacks, High Knees and Leg Raises stay
 * out until they have a real-data accuracy number to the same standard.
 */
export const IMPLEMENTED_EXERCISE_KEYS = new Set([
  'squat',
  'deadlift',
  'dumbbell_bicep_curl',
  'hip_thrust',
  'pushup',
  'dumbbell_side_bend',
  'dumbbell_bent_over_row',
  'dumbbell_shoulder_press',
  'posture_analysis',
])

/** Performed standing (incl. hinged) — LiveWorkoutPage warns if the body reads horizontal. */
export const UPRIGHT_EXERCISE_SET = new Set([
  'squat', 'deadlift', 'dumbbell_bicep_curl', 'dumbbell_side_bend', 'dumbbell_bent_over_row', 'dumbbell_shoulder_press',
])

/** Performed lying down / prone — LiveWorkoutPage warns if the body reads upright. */
export const HORIZONTAL_EXERCISE_SET = new Set(['hip_thrust', 'pushup'])

/** Exercises with dedicated form checks in errorDetection3D.detectErrors(); the rest fall
 *  back to generic phase-tolerance cues. Shared with ml-pipeline/fitness7/validate_app.mjs. */
export const RICH_ERROR_EXERCISES = new Set([
  'squat', 'deadlift', 'dumbbell_bicep_curl',
  'pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row',
])

/**
 * The exercises users can pick — the picker, the History filter, workout plans and the
 * wrong-exercise names all follow this list. Deadlift and hip thrust are HIDDEN for now:
 * uncomment their two lines to bring them back. The bent-over row is HIDDEN since 2026-12-05 (the shoulder press takes
 * its place in the plans): old row sessions stay in History, Analytics, calories and the injury check (their movement specs, form checks, classifier
 * classes and backend support are all still in place).
 */
export const VISIBLE_EXERCISES = [
  'squat',
  // 'deadlift',
  'dumbbell_bicep_curl',
  // 'hip_thrust',
  'pushup',
  'dumbbell_side_bend',
  // 'dumbbell_bent_over_row',   // hidden 2026-12-05 (spec, checks, classifier class and backend support kept)
  'dumbbell_shoulder_press',    // added 2026-12-05 (front / 45° camera only)
]
export const isVisibleExercise = (key) => VISIBLE_EXERCISES.includes(key) || key === 'posture_analysis'

export const EXERCISE_DISPLAY = {
  squat: 'Squat',
  deadlift: 'Deadlift',
  dumbbell_bicep_curl: 'Dumbbell Bicep Curl',
  hip_thrust: 'Hip Thrust',
  pushup: 'Push-up',
  dumbbell_side_bend: 'Dumbbell Side Bend',
  dumbbell_bent_over_row: 'Bent-over Dumbbell Row',
  dumbbell_shoulder_press: 'Dumbbell Shoulder Press',
  posture_analysis: 'Posture Analysis',
}

const meta = (key, overrides = {}) => ({
  key,
  name: EXERCISE_DISPLAY[key] || key,
  implemented: IMPLEMENTED_EXERCISE_KEYS.has(key),
  threshold: 'Pose tracking active',
  focus: 'Full body',
  icon: 'dumbbell',
  color: 'text-slate-300',
  bg: 'bg-slate-800/50',
  ...overrides,
})

/** Every exercise's metadata, defined ONCE. Camera hints follow the measured per-view
 *  rep-count accuracy. */
export const EXERCISE_META = {
  squat: meta('squat', {
    threshold: 'Knee angle depth · spine · knees',
    focus: 'Knee · Hip · Spine',
    color: 'text-blue-400',
    bg: 'bg-blue-950/30',
    cameraHint: 'Face the camera directly for best knee and spine tracking',
  }),
  dumbbell_bicep_curl: meta('dumbbell_bicep_curl', {
    threshold: 'Peak <50° · full extension >160° · upper-arm still',
    focus: 'Elbows · Wrists · Torso',
    color: 'text-cyan-400',
    bg: 'bg-cyan-950/25',
    cameraHint: 'Face the camera — keep elbows and wrists in frame throughout',
  }),
  deadlift: meta('deadlift', {
    threshold: 'Hip hinge · spine neutrality',
    focus: 'Spine · Hip · Knee',
    color: 'text-amber-400',
    bg: 'bg-amber-950/20',
    cameraHint: 'Stand sideways or at a 45° angle for clearest hip-hinge and spine view',
  }),
  hip_thrust: meta('hip_thrust', {
    implemented: true,
    threshold: 'Hip angle · glute lockout at top',
    focus: 'Glutes · Hips',
    icon: 'activity',
    color: 'text-fuchsia-400',
    bg: 'bg-fuchsia-950/25',
    cameraHint: 'Film from the side with shoulders on a bench, full hip-to-knee line visible',
  }),
  dumbbell_bent_over_row: meta('dumbbell_bent_over_row', {
    threshold: 'Elbow pull · hinged torso · steady back',
    focus: 'Upper back · Lats · Hinge',
    color: 'text-emerald-400',
    bg: 'bg-emerald-950/25',
    // Rep counting: 45° view 89%, side 87%, front 75% (elbow bend is foreshortened front-on).
    cameraHint: 'For rows, stand side-on or at 45° to the camera.',
  }),
  dumbbell_side_bend: meta('dumbbell_side_bend', {
    threshold: 'Side bend ≥12° each side · no forward lean · dumbbell close',
    focus: 'Obliques · Core',
    icon: 'activity',
    color: 'text-orange-400',
    bg: 'bg-orange-950/25',
    // Front view only: side-on the bend runs along the camera depth axis, and at 45°
    // one side's bends read too small to count.
    cameraHint: 'Face the camera directly — side bends can only be tracked from the front',
  }),
  dumbbell_shoulder_press: meta('dumbbell_shoulder_press', {
    threshold: 'Elbow ≤110° → ≥148° overhead · elbows forward · ribs down',
    focus: 'Shoulders · Triceps · Core',
    color: 'text-violet-400',
    bg: 'bg-violet-950/25',
    // Front / 45° only: side-on the far arm is hidden and the form checks can't tell good from bad reps
    // (ml-pipeline/fitness7/README.md, "Dumbbell shoulder press").
    cameraHint: 'Face the camera or stand at 45° — shoulder presses can’t be tracked side-on',
  }),
  pushup: meta('pushup', {
    threshold: 'Elbow ≤128° at bottom · straight body line · elbows tucked',
    focus: 'Chest · Triceps · Core',
    icon: 'activity',
    color: 'text-sky-400',
    bg: 'bg-sky-950/25',
    // Rep counting: 45° view 90%, side 82%, front 79%.
    cameraHint: 'Place the camera at floor level, side-on or at 45° — head to feet in frame',
  }),
  posture_analysis: meta('posture_analysis', {
    implemented: true,
    threshold: 'Forward head · Rounded shoulders · Forward lean · Lateral tilt · Shoulder level',
    focus: 'Head · Neck · Shoulders · Upper back',
    icon: 'activity',
    color: 'text-teal-400',
    bg: 'bg-teal-950/25',
    cameraHint: 'Sit at your desk 0.5–1 m from the camera — head, neck, shoulders and torso must be in frame (legs not required)',
  }),
}

/**
 * Exercise keys per training mode. Modes SHARE the validated exercises (an exercise can be in
 * several modes) and differ by training style, main exercises and plan volumes. The session's
 * mode is always the user's selected / profile mode — never derived from the exercise.
 * Hidden exercises (deadlift, hip thrust) are in no list: add them back here and in
 * VISIBLE_EXERCISES to restore them.
 */
export const MODE_EXERCISE_KEYS = {
  // the shoulder press takes the hidden row's place (2026-12-05)
  [MODES.GYM]: ['squat', 'dumbbell_bicep_curl', 'dumbbell_shoulder_press', 'dumbbell_side_bend', 'pushup'],
  [MODES.ATHLETE]: ['pushup', 'squat', 'dumbbell_shoulder_press', 'dumbbell_side_bend'],
  [MODES.POSTURE]: ['posture_analysis'],
}

/** Per mode: the shared metadata objects in that mode's order. */
export const EXERCISES_BY_MODE = Object.fromEntries(
  Object.entries(MODE_EXERCISE_KEYS).map(([mode, keys]) => [mode, keys.map((k) => EXERCISE_META[k])]),
)

/** The picker's list for a mode — hidden exercises (see VISIBLE_EXERCISES) left out. */
export function getExercisesForMode(preferredMode) {
  const list = !preferredMode || !(preferredMode in EXERCISES_BY_MODE)
    ? EXERCISES_BY_MODE[MODES.GYM]
    // Posture mode uses []; do not fall back to gym ([] is falsy with ||).
    : EXERCISES_BY_MODE[preferredMode]
  return list.filter((e) => isVisibleExercise(e.key))
}

/** Dashboard / subtitles — human-readable exercise names for current mode. */
export function getModeExerciseNames(mode) {
  return getExercisesForMode(mode).map((e) => e.name)
}
