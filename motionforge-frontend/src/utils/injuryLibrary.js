/**
 * Injury module wording + recommendations — the ONE library file for the body check screens (Part B, I3).
 * General training guidance only: form cues repeat the app's own live cues, drills carry no invented doses,
 * safer alternatives are SUPPORTED exercises that don't load the region (INJURY_EXERCISE_REGIONS; tested).
 * Wording rule: "form risk" / "body check"; never "injury detected".
 */
import { INJURY_EXERCISE_REGIONS } from './constants'
import { VISIBLE_EXERCISES } from './exerciseCatalog'

export const DISCLAIMER = 'General training guidance, not medical advice. Stop and consult a professional if you feel pain.'
export const REGION_TITLE = { knee: 'Knee', spine: 'Back', shoulder: 'Shoulder / elbow', other: 'Other' }
export const LEVEL_COLORS = { Low: '#C8FF1A', Medium: '#F59E0B', High: '#FF4D4D' }
const NAME = { squat: 'squat', pushup: 'push-up', dumbbell_bicep_curl: 'curl', dumbbell_bent_over_row: 'row',
  dumbbell_side_bend: 'side bend', deadlift: 'deadlift', hip_thrust: 'hip thrust', dumbbell_shoulder_press: 'shoulder press' }

/** Every region key (INJURY_REGION_OF_KEY) → past tense for summaries, present for the live banner. */
export const ERROR_WORDS = {
  knee_valgus: { past: 'knee caved in', live: 'Knee caving' },
  knee_asymmetry: { past: 'knees bent unevenly', live: 'Uneven knees' },
  asymmetry: { past: 'knees bent unevenly', live: 'Uneven knees' },
  heel_lift_left: { past: 'left heel lifted', live: 'Heel lifting' },
  heel_lift_right: { past: 'right heel lifted', live: 'Heel lifting' },
  heel_lift: { past: 'heels lifted', live: 'Heels lifting' },
  heels_lifted: { past: 'heels lifted', live: 'Heels lifting' },
  forward_lean: { past: 'leaned too far forward', live: 'Leaning forward' },
  forward_lean_abs: { past: 'leaned forward', live: 'Leaning forward' },
  back_moved: { past: 'back position slipped', live: 'Back moving' },
  too_upright: { past: 'stood up out of the hinge', live: 'Standing up' },
  too_low: { past: 'torso dropped too low', live: 'Torso too low' },
  torso_swing: { past: 'torso swung', live: 'Torso swinging' },
  body_swing: { past: 'body swung', live: 'Body swinging' },
  hips_moving: { past: 'hips moved', live: 'Hips moving' },
  hip_sag: { past: 'hips sagged', live: 'Hips sagging' },
  hip_pike: { past: 'hips piked up', live: 'Hips piking' },
  head_drop: { past: 'head dropped', live: 'Head dropping' },
  over_bend: { past: 'bent too far', live: 'Bending too far' },
  twist: { past: 'torso twisted', live: 'Twisting' },
  rotated: { past: 'torso twisted', live: 'Twisting' },
  upper_arm_swing: { past: 'upper arm swung', live: 'Upper arm swinging' },
  elbow_flare: { past: 'elbows flared out', live: 'Elbows flaring' },
  elbows_in: { past: 'elbows caved in', live: 'Elbows caving in' },
  elbow_drift: { past: 'elbow drifted forward', live: 'Elbow drifting' },
  arm_swing: { past: 'arm swung', live: 'Arm swinging' },
  shrug: { past: 'shoulders shrugged', live: 'Shoulders shrugging' },
  back_arch: { past: 'leaned back / arched the back', live: 'Leaning back' },
  elbow_wide: { past: 'elbow went wide', live: 'Elbow going wide' },
  forearm_path: { past: 'forearm tilted', live: 'Forearm tilting' },
  arm_path: { past: 'elbow path drifted', live: 'Elbow path drifting' },
  arm_drift: { past: 'arm drifted', live: 'Arm drifting' },
}
const words = (key) => ERROR_WORDS[key] ?? ERROR_WORDS[String(key).replace(/_(left|right|body)$/, '')] ?? { past: String(key).replace(/_/g, ' '), live: String(key).replace(/_/g, ' ') }
export const exerciseWord = (ex) => NAME[ex] ?? String(ex).replace(/_/g, ' ')

/** "knee caved in on 9 of 30 squat reps this week" (top_error from the summary / body check). */
export function reasonText(top) {
  if (!top) return null
  const when = top.period === 'week' ? ' this week' : top.period === 'window' ? ' in the last 14 days' : ''
  return `${words(top.key).past} on ${top.reps} of ${top.of} ${exerciseWord(top.exercise)} reps${when}`
}

/** Live banner: "Knee caving on 3 reps: slow down or end the set". */
export const bannerText = (key, reps) => `${words(key).live} on ${reps} reps: slow down or end the set`

/** Recommendation cards per region (sorted High → Low on the page). */
export const RECOMMENDATIONS = {
  knee: {
    cue: 'Push your knees out over your toes on the way down and up; keep your heels flat.',
    drills: ['Ankle rocks: knee forward over the toes against a wall, slowly, in a pain-free range.',
      'Glute warm-up: side-lying leg raises before squatting.'],
    alternatives: ['pushup', 'dumbbell_bicep_curl', 'dumbbell_side_bend', 'dumbbell_shoulder_press'],   // row hidden, press added 2026-12-05
    load: 'Shorten the depth or cut reps before anything else; add volume only when every rep is clean.',
  },
  spine: {
    cue: 'Keep your back long and your core tight: chest up in squats, a straight line in push-ups, ribs down in presses.',
    drills: ['Cat–camel: slow spine rolls on hands and knees.', 'Hip-hinge practice with a stick along your back (head, upper back, tailbone touching).'],
    alternatives: [],          // every selectable exercise loads the back (curl too, since 2026-12-06): rest / drills instead
    load: 'Lower the weight or the reps until your back stays still through the whole set.',
  },
  shoulder: {
    cue: 'Keep your elbows close and your shoulders down; move only the joint the exercise works.',
    drills: ['Wall slides: forearms on a wall, slide up and down slowly.', 'Doorway chest stretch, gently, without pain.'],
    alternatives: ['squat', 'dumbbell_side_bend'],
    load: 'Use a lighter dumbbell or fewer push-ups until the elbow path stays clean.',
  },
}

/** The library's alternatives never load the region they replace (also asserted in tests). */
export const loads = (exercise, region) => (INJURY_EXERCISE_REGIONS[exercise] ?? []).includes(region)

const SUPPORTED = VISIBLE_EXERCISES                // the selectable (supported) exercises only

/** Supported exercises that are NOT paused (no loaded region paused, not named in an "other" check-in) — R4 / A4. */
export function safeAlternatives(paused = {}) {
  return SUPPORTED.filter((e) => !isPausedExercise(e, paused))
}

/** The exercise is paused: a region it loads is paused, or an "Other" check-in named it. */
export const isPausedExercise = (e, paused = {}) => !!paused[`exercise:${e}`] || (INJURY_EXERCISE_REGIONS[e] ?? []).some((r) => paused[r])

/** B1 (2026-12-05): the Summary check-in question — "How do your knee and back feel?" for the regions a session loaded. */
const REGION_WORD = { knee: 'knee', spine: 'back', shoulder: 'shoulder / elbow' }
export function checkinQuestion(regions = []) {
  const words = regions.map((r) => REGION_WORD[r] ?? r)
  if (!words.length) return null
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
  return `How ${words.length === 1 ? 'does' : 'do'} your ${list} feel?`
}
export const regionWord = (r) => REGION_WORD[r] ?? r
