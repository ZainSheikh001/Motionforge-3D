/**
 * SRS FE-3: safer alternatives per body region — ONE fixed, sourced list (docs/srs_gaps_check.md, part C).
 * Text suggestions only (easier versions of the movement), NOT new tracked exercises. `tracked` links to one of our
 * tracked exercises only where it really is the same movement. General training guidance, not medical advice.
 * Regions = the injury module's regions (utils/injuryTracker REGIONS): knee, spine (back), shoulder (shoulder / elbow).
 */
import { INJURY_EXERCISE_REGIONS } from './constants'
import { REGION_TITLE, isPausedExercise } from './injuryLibrary'

export const SOURCES = {
  mgb_pfps: { title: 'Mass General Brigham: Rehabilitation protocol for patellofemoral pain syndrome', url: 'https://www.massgeneralbrigham.org/content/dam/unified-xwalk/pdf/patient-education/english/rehabilitation-protocol-for-patellofemoral-pain-syndrome.pdf' },
  mgb_pfps_peds: { title: 'Mass General Brigham: Pediatric rehabilitation for patellofemoral pain syndrome', url: 'https://www.massgeneralbrigham.org/content/dam/unified-xwalk/pdf/patient-education/english/pediatric-rehabilitation-for-patellofemoral-pain-syndrome.pdf' },
  harvard_spine: { title: 'Harvard Health: Three moves for better spine health', url: 'https://www.health.harvard.edu/pain/three-moves-for-better-spine-health' },
  ace_bird_dog: { title: 'ACE Exercise Library: Bird Dog', url: 'https://www.acefitness.org/resources/everyone/exercise-library/14/bird-dog/' },
  ace_glute_bridge: { title: 'ACE Exercise Library: Glute Bridge', url: 'https://www.acefitness.org/resources/everyone/exercise-library/49/glute-bridge/' },
  ace_brace: { title: 'ACE Certified: Spinal Stability: To Brace or Not to Brace?', url: 'https://www.acefitness.org/continuing-education/certified/special-dec-2018-issue/7147/spinal-stability-to-brace-or-not-to-brace/' },
  ace_chest: { title: 'ACE: Be a Chest Day Champion', url: 'https://www.acefitness.org/resources/pros/expert-articles/8972/be-a-chest-day-champion-an-evidence-based-approach-to-training-the-chest/' },
  ace_pushup: { title: 'ACE Exercise Library: Push-Ups', url: 'https://www.acefitness.org/resources/everyone/exercise-library/41/push-up/' },
  nhs_shoulder: { title: 'NHS: Shoulder pain', url: 'https://www.nhs.uk/conditions/shoulder-pain/' },
  nhs_elbow: { title: 'NHS: Tennis elbow', url: 'https://www.nhs.uk/conditions/tennis-elbow/' },
}

/** region → [{ name, how, source, tracked? }] */
export const SAFER_ALTERNATIVES = {
  knee: [
    { name: 'Partial squat', how: 'Squat only as deep as stays pain-free and your knees track over your toes.', source: 'mgb_pfps', tracked: 'squat' },
    { name: 'Squat to a chair (box squat)', how: 'Sit back to a chair, touch it lightly, stand up.', source: 'mgb_pfps' },
    { name: 'Wall slide', how: 'Back against a wall, slide down a little and back up.', source: 'mgb_pfps' },
    { name: 'Glute bridge', how: 'On your back, knees bent, lift your hips by squeezing your glutes.', source: 'mgb_pfps_peds' },
  ],
  spine: [
    { name: 'Bird-dog', how: 'On hands and knees, reach one arm and the opposite leg out; keep your back still.', source: 'ace_bird_dog' },
    { name: 'Curl-up', how: 'One knee bent, hands under your lower back, lift your head and shoulders slightly.', source: 'harvard_spine' },
    { name: 'Side plank (on the knees)', how: 'On your forearm and knees, lift your hips into a straight line.', source: 'harvard_spine' },
    { name: 'Glute bridge', how: 'Brace your stomach and lift your hips; don\'t arch your lower back.', source: 'ace_glute_bridge' },
    { name: 'Dead bug', how: 'On your back, arms up, lower one arm and the opposite leg slowly; back stays down.', source: 'ace_brace' },
  ],
  shoulder: [
    { name: 'Incline or wall push-up', how: 'Hands on a counter or wall; the higher the hands, the lighter. Elbows close to your sides.', source: 'ace_chest', tracked: 'pushup' },
    { name: 'Lighter dumbbell curls', how: 'A lighter dumbbell and fewer reps; no heavy equipment until it settles.', source: 'nhs_shoulder', tracked: 'dumbbell_bicep_curl' },
    { name: 'Elbow bend and straighten', how: 'Slowly bend and straighten your arm without weight.', source: 'nhs_elbow' },
  ],
}

/**
 * Round 2 #4 (2026-12-08): the region's safer alternatives without a "Track it as" link to an exercise that is itself
 * paused (`tracked` → null, `pausedTracked` keeps the name) → { items, restDay }. restDay = the list had tracked options
 * and none is left: Recommendations shows the rest-day message instead of a dead-end link.
 */
export function saferAlternatives(region, paused = {}) {
  const items = (SAFER_ALTERNATIVES[region] ?? []).map((a) => (a.tracked && isPausedExercise(a.tracked, paused)
    ? { ...a, tracked: null, pausedTracked: a.tracked } : a))
  const had = (SAFER_ALTERNATIVES[region] ?? []).some((a) => a.tracked)
  return { items, restDay: had && !items.some((a) => a.tracked) }
}

/** Round 2 #4: the in-app exercises that don't load `region` and aren't paused themselves. */
export const appAlternatives = (list = [], paused = {}) => list.filter((e) => !isPausedExercise(e, paused))

/** "Knee risk is high: …" line for Workout Setup — null unless the exercise loads a region at High.
 *  `approvedSetCut` = the plan's approved sets change for this exercise is negative (an applied −1 set). */
export function highRiskLine({ exercise, regions, approvedSetCut = false, sets = null }) {
  const high = (INJURY_EXERCISE_REGIONS[exercise] ?? []).filter((r) => regions?.[r]?.level === 'High')
  if (!high.length) return null
  const r = high[0]
  const part = REGION_TITLE[r]
  const options = SAFER_ALTERNATIVES[r].slice(0, 3).map((a) => a.name.toLowerCase()).join(', ')
  const load = approvedSetCut
    ? `your plan has 1 set less${sets ? ` (${sets + 1} → ${sets})` : ''}`
    : 'do 1 set less today (your Coach suggests it on My Plan)'
  return { region: r, text: `${part} risk is high: ${load}. Safer options: ${options}.` }
}

/** The reason next to an applied cut on Today's plan: "−1 set: knee risk High" (null when it doesn't apply). */
export function setCutReason({ exercise, regions, setsDelta }) {
  if (!(setsDelta < 0)) return null
  const r = (INJURY_EXERCISE_REGIONS[exercise] ?? []).find((x) => regions?.[x]?.level === 'High')
  return r ? `−${Math.abs(setsDelta)} set: ${REGION_TITLE[r].toLowerCase()} risk High` : null
}
