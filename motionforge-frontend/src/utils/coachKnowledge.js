/**
 * AI Coach (preview) — answers locally, no external service: keyword-matched intents whose
 * answers are built from the app's own content (READ-ONLY):
 *   exercise names, camera hints, form cues  → exerciseCatalog + movementSpecs (the live checks)
 *   rejection reasons                         → the reasons the validator saves on a rep
 *   XP / levels                               → the backend rules (claude.md "Gamification")
 *   sets / reps / rest                        → workoutPlanGenerator (the user's own plan volume)
 *   "your last session"                       → the user's saved session (GET /sessions/{id})
 *
 *   matchIntent(question) → { intent, exercise, term }
 *   buildAnswer(match, ctx) → text      ctx = { session, sessionExercise, profile, planWeek }
 */
import { EXERCISE_DISPLAY, VISIBLE_EXERCISES, EXERCISE_META } from './exerciseCatalog'
import { MOVEMENT_SPECS } from './movementSpecs'
import { planVolume, volumeText } from './workoutPlanGenerator'

// ── exercises ────────────────────────────────────────────────────────────────
const EXERCISE_WORDS = [
  ['dumbbell_bicep_curl', /\b(bicep|biceps|curls?)\b/],
  ['dumbbell_bent_over_row', /\b(rows?|bent[- ]?over)\b/],
  ['dumbbell_side_bend', /\bside[- ]?bends?\b/],
  ['dumbbell_shoulder_press', /\b(shoulder|overhead)[- ]?press(es)?\b|\bpress(es)?\b/],
  ['pushup', /\bpush[- ]?ups?\b/],
  ['squat', /\bsquats?\b/],
]
export function detectExercise(q) {
  const s = String(q).toLowerCase()
  const hit = EXERCISE_WORDS.find(([key, re]) => VISIBLE_EXERCISES.includes(key) && re.test(s))
  return hit ? hit[0] : null
}
export const exerciseName = (key) => EXERCISE_DISPLAY[key] ?? key

// ── rejection reasons (what the validator saves as rejected_reason) ──────────
export const REASON_TEXT = {
  partial_range: 'partial range (the rep didn’t reach the full depth / height)',
  different_movement: 'a different movement (it didn’t look like the selected exercise)',
  too_fast: 'too fast', too_slow: 'too slow',
  back_moved: 'back / torso moved', knee_valgus: 'knees caving in', heels_lifted: 'heels lifting',
  asymmetry: 'uneven knees', arm_swing: 'upper arm swinging', body_swing: 'body swinging', shrug: 'shrugging',
  hip_sag: 'hips sagging', hip_pike: 'hips piking', knees_down: 'knees on the floor', elbow_flare: 'elbows flaring',
  back_arch: 'arching / leaning back', head_drop: 'head dropping', forward_lean: 'leaning forward', arm_drift: 'dumbbell drifting away',
  over_bend: 'bending too far', rotated: 'twisting / not facing the camera', legs_moved: 'legs moving',
  arm_path: 'elbow / forearm path',
}
export const reasonText = (r) => REASON_TEXT[r] ?? String(r).replace(/_/g, ' ')

// ── glossary: terms → definition (+ the live cue of the matching check) ──────
const GLOSSARY = [
  { term: 'knee valgus', re: /valgus|knees? cav/, check: ['squat', 'knee_valgus'],
    text: 'Knee valgus means the knees collapse inwards (towards each other) as you bend, instead of tracking over the toes. It puts extra load on the inside of the knee.' },
  { term: 'partial range', re: /partial range|partial rep|range of motion/, text: 'A partial rep stops before the working end of the movement (e.g. not deep enough in a squat, not all the way up in a curl). The app rejects it as “partial range”.' },
  { term: 'hip sag', re: /hip sag|sagging/, check: ['pushup', 'hip_sag'], text: 'Hip sag means the hips drop below the line from shoulders to heels in a push-up — the core isn’t holding the body straight.' },
  { term: 'hip pike', re: /pik(e|ing)/, check: ['pushup', 'hip_pike'], text: 'Piking means the hips rise above the shoulder–heel line in a push-up, turning it into an inverted V.' },
  { term: 'elbow flare', re: /flar(e|ing)/, check: ['pushup', 'elbow_flare'], text: 'Elbow flare means the elbows point out to the sides instead of staying close to the body.' },
  { term: 'body swing', re: /body swing|swinging|momentum/, check: ['dumbbell_bicep_curl', 'body_swing'], text: 'Body swing means using the torso or hips to throw the weight up instead of moving only the working joint.' },
  { term: 'forward lean', re: /forward lean|leaning forward/, check: ['squat', 'forward_lean'], text: 'Forward lean means the chest drops too far forward, shifting the load onto the lower back.' },
  { term: 'different movement', re: /different movement|wrong exercise/, text: '“Different movement” means the motion didn’t match the selected exercise (or a mismatch alert was active), so the rep wasn’t counted. Pick the exercise you are doing on the setup page.' },
]
export const findTerm = (q) => GLOSSARY.find((g) => g.re.test(String(q).toLowerCase())) ?? null

const cueOf = (exercise, checkId) => (MOVEMENT_SPECS[exercise]?.stabilizers ?? []).find((c) => c.id === checkId)?.cue ?? null

// ── intents ──────────────────────────────────────────────────────────────────
const INTENTS = [
  ['term', (s, t) => !!t && /\b(mean|meaning|what is|what's|whats|define|explain)\b/.test(s)],
  ['not_counted', (s) => /not counted|didn'?t count|did not count|wasn'?t counted|not count|rejected|reject/.test(s)],
  ['xp', (s) => /\bxp\b|experience points|\blevel(s|ing)?\b|level up|points|badge/.test(s)],
  ['sets', (s) => /how many (sets|reps)|\bsets?\b|\brest\b|reps should/.test(s)],
  ['last_session', (s) => /last (session|workout)|how did i do|my (progress|session|workout)/.test(s)],
  ['exercise', (s, t, ex) => !!ex],
  ['term', (s, t) => !!t],
  ['greeting', (s) => /^(hi|hello|hey|salam|good (morning|evening))\b/.test(s) || /\bhelp\b|what can you/.test(s)],
]
export function matchIntent(question) {
  const s = String(question ?? '').toLowerCase().trim()
  const term = findTerm(s)
  const exercise = detectExercise(s)
  const hit = s ? INTENTS.find(([, test]) => test(s, term, exercise)) : null
  return { intent: hit ? hit[0] : 'fallback', exercise, term: term?.term ?? null }
}

export const CAN_ANSWER = [
  'how to do an exercise (squat, bicep curl, push-up, side bend, shoulder press)',
  'why a rep was not counted (and what happened in your last session)',
  'what a form fault means (knee valgus, hip sag, elbow flare…)',
  'how XP and levels work',
  'how many sets, reps and rest your plan uses',
]
const FALLBACK = `I can’t answer that one yet. I can help with:\n• ${CAN_ANSWER.join('\n• ')}`

const dateText = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '')

/** "In your last squat session (17 Oct) 3 reps were not counted: partial range ×3." */
export function sessionNotCountedLine(session) {
  if (!session) return null
  const name = exerciseName(session.exercise_type).toLowerCase()
  const reasons = Object.entries(session.rejected_reasons ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const n = session.reps_rejected ?? reasons.reduce((a, [, x]) => a + x, 0)
  if (!n) return `In your last ${name} session (${dateText(session.started_at)}) every rep attempt was counted (${session.reps_valid ?? 0} valid).`
  return `In your last ${name} session (${dateText(session.started_at)}) ${n} rep${n === 1 ? ' was' : 's were'} not counted: ${reasons.map(([r, x]) => `${reasonText(r)} ×${x}`).join(', ')}.`
}

function exerciseAnswer(ex) {
  const spec = MOVEMENT_SPECS[ex]
  const name = exerciseName(ex)
  const seen = new Set()
  const cues = (spec?.stabilizers ?? []).filter((c) => c.cue && !seen.has(c.cue) && seen.add(c.cue)).slice(0, 5).map((c) => `• ${c.label}: ${c.cue}`)
  return [`${name} — key points the app checks on every rep:`, ...cues,
    spec?.rangeCue ? `• Full range: ${spec.rangeCue}` : null,
    EXERCISE_META[ex]?.cameraHint ? `Camera: ${EXERCISE_META[ex].cameraHint}.` : null,
    'A rep counts only when it reaches full range with these held; otherwise it is shown as “Rep not counted” with the reason.']
    .filter(Boolean).join('\n')
}

const XP_TEXT = [
  'XP is calculated on the server after a completed session (≥ 20 s active and ≥ 1 valid rep):',
  '• 50 base XP (only for Set 1 of an exercise’s sets that day)',
  '• +5 XP for every valid rep at ≥ 90 % accuracy (up to 50 reps = 250 XP)',
  '• +20 for a set with ≥ 5 valid reps and no form errors',
  '• +100 if the session score is above 90 % with ≥ 5 valid reps',
  '• Session XP is capped at 1,500 per day; badges and weekly challenges add their own XP.',
  'Levels: going from level N to N+1 costs 500 + (N−1) × 100 XP (level 2 at 500, level 3 at 1,100, level 5 at 2,600, level 10 at 8,100).',
  'Rejected reps and reps during a wrong-exercise alert never earn XP.',
].join('\n')

/** The answer text for a matched intent. ctx = { session, profile, planWeek }. */
export function buildAnswer(match, ctx = {}) {
  const { intent, exercise } = match
  const session = ctx.session ?? null
  switch (intent) {
    case 'exercise': return exerciseAnswer(exercise)
    case 'term': {
      const g = GLOSSARY.find((x) => x.term === match.term)
      const cue = g?.check ? cueOf(g.check[0], g.check[1]) : null
      return [g.text, cue ? `What the app tells you live: “${cue}”.` : null].filter(Boolean).join('\n')
    }
    case 'not_counted': {
      const general = 'A rep is not counted when it misses the full range (partial range), when a form check is broken for most of the rep (e.g. back moved, knees caving in, body swing), when it is too fast, or when it looks like a different movement.'
      const own = session ? sessionNotCountedLine(session)
        : exercise ? `You have no saved ${exerciseName(exercise).toLowerCase()} session yet.` : 'You have no saved sessions yet — do a workout and ask again.'
      return `${own}\n\n${general}`
    }
    case 'xp': return XP_TEXT
    case 'sets': {
      const mode = ctx.profile?.preferred_mode === 'athlete' ? 'athlete' : 'gym'
      const level = ctx.profile?.fitness_level ?? 'intermediate'
      const week = ctx.planWeek ?? 1
      const v = planVolume(mode, level, week)
      return [`Your plan (${mode === 'athlete' ? 'Athlete' : 'Gym'} mode, ${level}, week ${week}): ${volumeText(v)} per exercise.`,
        'One set is one workout session: the session ends itself when the set’s reps are reached, then rest and start the next set.',
        'Custom sets: 1–5 sets of 5–50 reps.'].join('\n')
    }
    case 'last_session': {
      if (!session) return 'You have no saved sessions yet — do a workout and ask again.'
      const name = exerciseName(session.exercise_type)
      const score = session.accuracy_avg != null ? `score ${Math.round(session.accuracy_avg)} %` : 'no score'
      return [`Your last session: ${name} on ${dateText(session.started_at)} — ${session.reps_valid ?? 0} valid reps, ${score}.`,
        sessionNotCountedLine(session)].filter(Boolean).join('\n')
    }
    case 'greeting': return `Hi! I’m the MotionForge coach (preview). I can help with:\n• ${CAN_ANSWER.join('\n• ')}`
    default: return FALLBACK
  }
}

export const SUGGESTED_QUESTIONS = [
  'How do I do a proper squat?',
  'Why was my rep not counted?',
  'What does knee valgus mean?',
  'How is XP calculated?',
  'How many sets should I do?',
]
