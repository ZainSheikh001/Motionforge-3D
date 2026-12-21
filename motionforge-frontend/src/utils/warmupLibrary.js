/**
 * Warm-up library (static data only; the logic is buildWarmup in utils/warmup.js).
 *
 * Moves, amounts and the per-exercise lists are a DESIGN CHOICE (team brief, 2026-12-08): light, no-equipment moves
 * for the joints each exercise works, each with its GIF, then one lighter "practice set" of the exercise itself (a line
 * on the finish screen). Team decision 2026-12-08: every warm-up screen shows a GIF, so the warm-up is the chosen
 * exercise's own GIF moves; the general moves without a GIF (march, hip circles) were removed. GIFs (500 × 281) are
 * served from public/warmups/ (not bundled, not precached; runtime CacheFirst in vite.config.js).
 * Nothing here touches the workout engine, XP, calories, analytics or Joint Health.
 */

/** id → { name, amount, gif (public path), cue } */
export const MOVES = {
  arm_circles:      { name: 'Arm circles, small to big',             amount: '10 each way',   gif: '/warmups/arm-circles.gif',
    cue: 'Arms out to the sides, start small and let the circles grow.' },
  leg_swings:       { name: 'Leg swings, front to back',             amount: '10 per leg',    gif: '/warmups/leg-swings.gif',
    cue: 'Hold a wall and swing one leg like a pendulum, torso tall.' },
  good_mornings:    { name: 'Bodyweight good mornings',              amount: '8 slow reps',   gif: '/warmups/good-mornings.gif',
    cue: 'Hands by your head, push your hips back with a flat back.' },
  wrist_circles:    { name: 'Wrist circles',                         amount: '10 each way',   gif: '/warmups/wrist-circles.gif',
    cue: 'Make loose fists and roll your wrists in slow circles.' },
  elbow_bend:       { name: 'Elbow bend and straighten (no weight)', amount: '10 reps',       gif: '/warmups/elbow-bend.gif',
    cue: 'Upper arms by your sides, bend and fully straighten your elbows.' },
  wall_slides:      { name: 'Wall slides',                           amount: '8 reps',        gif: '/warmups/wall-slides.gif',
    cue: 'Back and arms on the wall, slide your arms up and down slowly.' },
  side_reach:       { name: 'Standing side reach',                   amount: '8 per side',    gif: '/warmups/side-reach.gif',
    cue: 'Reach one arm over your head and lean gently to the other side.' },
  trunk_rotations:  { name: 'Slow trunk rotations',                  amount: '8 reps',        gif: '/warmups/trunk-rotations.gif',
    cue: 'Feet apart, hips still, turn your upper body left and right.' },
  scapular_pushups: { name: 'Scapular push-ups',                     amount: '8 reps',        gif: '/warmups/scapular-pushups.gif',
    cue: 'Arms straight in a plank, let your chest sink, then push it up.' },
  plank:            { name: 'Plank',                                 amount: '20 s',          gif: '/warmups/plank.gif',
    cue: 'Straight line from head to heels, squeeze your glutes and belly.' },
}

/** Shown once per session, first (none since 2026-12-08: every move needs a GIF; kept for a future general move). */
export const GENERAL = []

/** Real exercise keys (utils/exerciseCatalog.js VISIBLE_EXERCISES) → their moves, in this order. */
export const BY_EXERCISE = {
  squat:                   ['leg_swings', 'good_mornings'],
  dumbbell_bicep_curl:     ['wrist_circles', 'elbow_bend'],
  dumbbell_shoulder_press: ['arm_circles', 'wall_slides'],
  dumbbell_side_bend:      ['side_reach', 'trunk_rotations'],
  pushup:                  ['scapular_pushups', 'plank'],
}

/** The last line for each exercise: one lighter set of the exercise itself (text only). */
export const PRACTICE_SET = {
  squat:                   '8 slow bodyweight squats',
  dumbbell_bicep_curl:     '10–12 curls at about half your weight',
  dumbbell_shoulder_press: '10 presses at about half your weight',
  dumbbell_side_bend:      '8 per side, light or no weight',
  pushup:                  '8 wall or incline push-ups',
}

/** Added to an exercise's moves when a joint it loads is Medium or High in Joint Health. */
export const GENTLE_NOTE = 'Go gently – stop if it hurts'

/**
 * Countdown per screen in the full-screen warm-up (DESIGN CHOICE): the plank 20 s (its amount), every other move 45 s
 * (8–10 slow reps, each way / side). The practice set isn't timed (it's the line on the finish screen). The card's
 * "about N min" is the real total, rounded (at least 1) and capped at MAX_MIN.
 */
export const WARMUP_TIME = { MOVE_S: 45, BY_MOVE: { plank: 20 }, MAX_MIN: 7 }
