/**
 * Data-driven exercise definitions for the pose engine.
 *
 * Each exercise has two phases — open (start/rest) and closed (peak/bottom).
 * The engine scores how many joint angles are within the tolerance band, then
 * counts reps on the trigger→complete phase transition (see poseEngine.js).
 *
 * Fields per angle spec:
 *   target    — ideal angle in degrees
 *   tolerance — ± band around target that counts as "ok"
 *   label     — shown in the correct-items panel when "ok"
 *   joints    — MediaPipe landmark indices to highlight when "off"
 *   cue       — coaching message shown when "off"
 *
 * Body-orientation gating (trunkForwardLeanDeg):
 * trunkForwardLeanDeg already measures torso deviation from vertical for other
 * purposes (posture/back-rounding checks) and, as a side effect, naturally reads
 * ~90° for a horizontal/prone body and close to 0° for an upright one — so it
 * doubles as a free, already-computed orientation signal, included as a required
 * field so an upright exercise can't be satisfied by prone motion and vice versa.
 *
 * Scope note: every exercise here is backed by real-data accuracy numbers — Squat,
 * Deadlift, Dumbbell Bicep Curl and Hip Thrust by ≥80% classifier accuracy
 * (ml-pipeline/export_classifier.py), and Push-up, Dumbbell Side Bend and Bent-over Row
 * by training/validation on the Multi-View Fitness Exercise dataset
 * (ml-pipeline/fitness7). Lunge, Shoulder Press, Lateral Raise, Jumping Jacks, High
 * Knees and Leg Raises stay out until they meet the same standard.
 */

const UPRIGHT = { target: 10, tolerance: 35, label: 'Upright', joints: [11, 12, 23, 24], cue: 'This exercise is done standing upright' }
const HINGE_UPRIGHT = { target: 20, tolerance: 35, label: 'Upright (hinge allowed)', joints: [11, 12, 23, 24], cue: 'This exercise is done standing, hinging at the hips' }
const HORIZONTAL = { target: 85, tolerance: 20, label: 'Horizontal', joints: [11, 12, 23, 24], cue: 'This exercise is done lying down or in a plank position' }
// trunkInclineDeg-based (no 45° fallback) — good push-up reps span ~60–120° across all views.
const FACING_CAMERA = { target: 1, tolerance: 0.25, label: 'Facing the camera', joints: [11, 12], cue: 'Face the camera directly for side bends' }
const PRONE = { target: 88, tolerance: 32, label: 'Plank position', joints: [11, 12, 23, 24], cue: 'Get into a plank — body horizontal, hands under shoulders' }

export const EXERCISE_DEFS = {
  squat: {
    startPhase: 'open',
    phases: {
      open: {
        avgKneeAngle: { target: 175, tolerance: 20, label: 'Legs straight',  joints: [25, 26], cue: 'Stand up fully between reps' },
        avgHipAngle:  { target: 170, tolerance: 22, label: 'Hips extended',  joints: [23, 24], cue: 'Hips too low — stand fully upright' },
        trunkForwardLeanDeg: UPRIGHT,
      },
      closed: {
        avgKneeAngle: { target: 90,  tolerance: 18, label: 'Squat depth',    joints: [25, 26], cue: 'Go deeper — bend knees to 90°' },
        // A real squat's hips flex down along with the knees.
        avgHipAngle: { target: 100, tolerance: 20, label: 'Hips drop with knees', joints: [23, 24], cue: 'Let your hips sink down with your knees' },
        trunkForwardLeanDeg: UPRIGHT,
      },
    },
  },

  deadlift: {
    startPhase: 'open',
    phases: {
      open: {
        avgHipAngle:  { target: 168, tolerance: 20, label: 'Hips extended',   joints: [23, 24], cue: 'Stand tall — squeeze glutes at top' },
        avgKneeAngle: { target: 170, tolerance: 20, label: 'Legs near straight', joints: [25, 26], cue: 'Stand up fully between reps' },
        trunkForwardLeanDeg: UPRIGHT,
      },
      closed: {
        avgHipAngle:  { target: 75,  tolerance: 35, label: 'Hip hinge depth', joints: [23, 24], cue: 'Hinge deeper — push hips further back' },
        // Knee bend during a hinge is moderate, not sharp — distinguishes this from
        // hip thrust, which also pivots on avgHipAngle but keeps knees bent throughout.
        avgKneeAngle: { target: 140, tolerance: 15, label: 'Soft knee bend',  joints: [25, 26], cue: 'Keep a soft knee bend, not a squat' },
        trunkForwardLeanDeg: HINGE_UPRIGHT,
      },
    },
  },

  dumbbell_bicep_curl: {
    startPhase: 'open',
    phases: {
      open: {
        avgElbowAngle: { target: 165, tolerance: 18, label: 'Full extension', joints: [13, 14], cue: 'Lower arms fully — extend elbows at the bottom' },
        trunkForwardLeanDeg: UPRIGHT,
      },
      closed: {
        avgElbowAngle: { target: 45,  tolerance: 28, label: 'Peak contraction', joints: [13, 14], cue: 'Curl higher — squeeze biceps at peak' },
        trunkForwardLeanDeg: UPRIGHT,
      },
    },
  },

  hip_thrust: {
    startPhase: 'open',
    phases: {
      // Feet planted, knees bent throughout — only the hip moves. Knee angle stays
      // roughly constant across both phases.
      open: {
        avgHipAngle:  { target: 110, tolerance: 25, label: 'Hips down',        joints: [23, 24], cue: 'Lower hips fully between reps' },
        avgKneeAngle: { target: 90,  tolerance: 25, label: 'Knees bent, feet planted', joints: [25, 26], cue: 'Keep feet planted, knees bent' },
        trunkForwardLeanDeg: HORIZONTAL,
      },
      closed: {
        avgHipAngle:  { target: 172, tolerance: 18, label: 'Hips fully extended', joints: [23, 24], cue: 'Drive hips higher — squeeze glutes at the top' },
        avgKneeAngle: { target: 90,  tolerance: 25, label: 'Knees bent, feet planted', joints: [25, 26], cue: 'Keep feet planted, knees bent' },
        trunkForwardLeanDeg: HORIZONTAL,
      },
    },
  },

  // ── Added from the Multi-View Fitness Exercise dataset (ml-pipeline/fitness7) ──
  // Bands come from the distribution of GOOD-form reps (26 subjects, front/side/diagonal
  // views), replayed through this app's own calculateAllAngles(). See
  // ml-pipeline/fitness7/README.md for the measured rep-count and form-check accuracy.

  pushup: {
    startPhase: 'open',
    phases: {
      open: {
        avgElbowAngle:   { target: 156, tolerance: 21, label: 'Arms extended',    joints: [13, 14], cue: 'Push all the way up — lock out your arms' },
        avgHipAngle:     { target: 168, tolerance: 30, label: 'Body in a line',   joints: [23, 24], cue: 'Keep hips in line with shoulders and ankles' },
        avgKneeAngle:    { target: 165, tolerance: 25, label: 'Legs straight',    joints: [25, 26], cue: 'Keep your legs straight — knees off the floor' },
        trunkInclineDeg: PRONE,
      },
      // Deliberately fewer fields than 'open': determinePhase() calls a frame
      // 'partial-closed' (which the lenient counter treats as closed) whenever the closed
      // score ties the open score, so with hip/knee/orientation shared by both phases a
      // shallow dip to ~130° already counted as a rep. With only elbow + orientation here,
      // a rep needs genuine depth. Hip line and knees are judged by detectErrors().
      // Measured good-rep bottoms: median 98°, 95th pct 122° — a strict "below 90°"
      // rule would reject most correct reps with world-landmark angles.
      closed: {
        avgElbowAngle:   { target: 98,  tolerance: 30, label: 'Push-up depth',    joints: [13, 14], cue: 'Lower your chest further — bend elbows to about 90°' },
        trunkInclineDeg: PRONE,
      },
    },
  },

  dumbbell_side_bend: {
    // Each bend to either side is one rep (trunkSideBendDeg is unsigned).
    startPhase: 'open',
    phases: {
      open: {
        // Side bends are tracked front-on only (≥0.75 ≈ facing the camera; 45° reads ~0.7,
        // side-on ~0.1). Side-on, ordinary forward lean looks like sideways tilt and a
        // squat could read as a side bend.
        shoulderFacingRatio: FACING_CAMERA,
        trunkSideBendDeg: { target: 0,   tolerance: 8,  label: 'Upright',          joints: [11, 12, 23, 24], cue: 'Return to standing tall between bends' },
        avgElbowAngle:    { target: 158, tolerance: 25, label: 'Arms by your sides', joints: [13, 14], cue: 'Keep arms straight, dumbbell hanging at your side' },
        avgKneeAngle:     { target: 162, tolerance: 25, label: 'Standing tall',    joints: [25, 26], cue: 'Stand with legs straight' },
        trunkInclineDeg:  { target: 18,  tolerance: 20, label: 'Upright',          joints: [11, 12, 23, 24], cue: 'This exercise is done standing upright' },
      },
      closed: {
        shoulderFacingRatio: FACING_CAMERA,
        trunkSideBendDeg: { target: 26,  tolerance: 14, label: 'Side bend depth',  joints: [11, 12, 23, 24], cue: 'Bend further to the side — slide the dumbbell down your leg' },
        // Image-plane lean as well: side bends are tracked front-on, and this can't be
        // faked by the depth-axis noise that trunkSideBendDeg picks up side-on (stopped a
        // side-view alternating curl from strict-counting as side bends).
        hipShoulderLateralDeg: { target: 25, tolerance: 17, label: 'Leaning sideways', joints: [11, 12, 23, 24], cue: 'Face the camera and bend directly to the side' },
        avgElbowAngle:    { target: 152, tolerance: 25, label: 'Arms by your sides', joints: [13, 14], cue: 'Keep arms straight, dumbbell hanging at your side' },
        avgKneeAngle:     { target: 158, tolerance: 25, label: 'Standing tall',    joints: [25, 26], cue: 'Stand with legs straight' },
        trunkInclineDeg:  { target: 32,  tolerance: 24, label: 'Bending sideways', joints: [11, 12, 23, 24], cue: 'Bend sideways, not forward' },
      },
    },
  },

  dumbbell_bent_over_row: {
    startPhase: 'open',
    phases: {
      open: {
        avgElbowAngle:   { target: 160, tolerance: 18, label: 'Arms extended',    joints: [13, 14], cue: 'Lower the dumbbells until your arms are straight' },
        // A real hinge at the start: ≥33° trunk incline and hips ≤140° (good rows: 10th
        // pct ~37°, 95th pct hip ~136°). Looser bands let a nearly upright person bending
        // their elbows (e.g. during squats) cycle through both phases and read as a row,
        // raising false "this looks like Bent-over Row" alerts in squat sessions.
        trunkInclineDeg: { target: 66,  tolerance: 33, label: 'Hinged forward',   joints: [11, 12, 23, 24], cue: 'Hinge forward at the hips, back flat' },
        avgHipAngle:     { target: 100, tolerance: 40, label: 'Hips hinged',      joints: [23, 24], cue: 'Push your hips back to hinge' },
        // Not deep-squatting at the start position (good rows ≥ ~103°): the bottom of a
        // squat otherwise matches this phase.
        avgKneeAngle:    { target: 150, tolerance: 50, label: 'Soft knees',       joints: [25, 26], cue: 'Keep a soft bend in the knees — don’t squat down' },
      },
      closed: {
        avgElbowAngle:   { target: 108, tolerance: 30, label: 'Row height',       joints: [13, 14], cue: 'Pull higher — drive elbows back toward your hips' },
        trunkInclineDeg: { target: 44,  tolerance: 32, label: 'Hinged forward',   joints: [11, 12, 23, 24], cue: 'Stay hinged forward — don’t stand up to lift' },
        avgHipAngle:     { target: 128, tolerance: 30, label: 'Hips hinged',      joints: [23, 24], cue: 'Keep your hips back while you pull' },
        // Knees stay fairly straight (good reps ~145–155°) and the elbows travel back
        // alongside the torso (hip–shoulder–elbow ~23–61° at the pull), unlike arms
        // reaching forward. Without these, squats with a forward lean and bending arms
        // could read as a row and raise a false "this looks like Bent-over Row" alert in
        // squat sessions. Row rep counting is unchanged (fitness7 sweep).
        avgKneeAngle:    { target: 150, tolerance: 40, label: 'Soft knees',       joints: [25, 26], cue: 'Keep a soft bend in the knees — don’t squat down' },
        avgShoulderAbductionAngle: { target: 40, tolerance: 35, label: 'Elbows by your sides', joints: [11, 13, 12, 14], cue: 'Pull your elbows back alongside your body' },
      },
    },
  },
}

/**
 * Probe definitions for the "wrong exercise" check, used ONLY while push-up, side bend or
 * row is selected: they replace the deadlift / bicep-curl definitions in LiveWorkoutPage's
 * "other exercise" counters for those sessions. Sessions for the original exercises
 * never use them, and EXERCISE_DEFS is untouched.
 *
 * Why: on real footage the original deadlift / curl definitions rarely complete a strict
 * rep (curl peaks read ~80–110° front-on or one arm at a time; see ml-pipeline/fitness7),
 * so a deadlift done with row selected was never called out, and a curl was labelled
 * by the classifier alone (which mixes curl / side bend frames).
 *   deadlift — stands fully upright with straight arms, then hinges deeply with straight
 *     arms and soft knees. Rows never stand up between reps (~1% of frames); side bends
 *     never hinge (~1%); squats bend the knees too far.
 *   bicep curl — upright torso, standing hips, and the working arm bends to ≤110°.
 *     That "bent arm while upright" state is 0.3–3% of side-bend / row frames vs ~30%
 *     of curl frames.
 */
const PROBE_UPRIGHT = { target: 10, tolerance: 20, label: 'Upright', joints: [11, 12, 23, 24], cue: '' }
const PROBE_STANDING_HIPS = { target: 170, tolerance: 20, label: 'Standing', joints: [23, 24], cue: '' }
const PROBE_ARMS_STRAIGHT = { target: 165, tolerance: 25, label: 'Arms straight', joints: [13, 14], cue: '' }

export const MISMATCH_PROBE_DEFS = {
  deadlift: {
    startPhase: 'open',
    phases: {
      open: {
        trunkInclineDeg: { ...PROBE_UPRIGHT, target: 5, tolerance: 20 },
        avgHipAngle:     { ...PROBE_STANDING_HIPS, target: 175 },
        minElbowAngle:   PROBE_ARMS_STRAIGHT,
      },
      closed: {
        trunkInclineDeg: { target: 70, tolerance: 25, label: 'Hinged', joints: [11, 12, 23, 24], cue: '' },
        avgHipAngle:     { target: 85, tolerance: 35, label: 'Hips hinged', joints: [23, 24], cue: '' },
        avgKneeAngle:    { target: 150, tolerance: 30, label: 'Soft knees', joints: [25, 26], cue: '' },
        minElbowAngle:   PROBE_ARMS_STRAIGHT,
      },
    },
  },
  dumbbell_bicep_curl: {
    startPhase: 'open',
    phases: {
      open: {
        trunkInclineDeg: PROBE_UPRIGHT,
        avgHipAngle:     PROBE_STANDING_HIPS,
        minElbowAngle:   { target: 165, tolerance: 20, label: 'Arms extended', joints: [13, 14], cue: '' },
      },
      closed: {
        trunkInclineDeg: PROBE_UPRIGHT,
        avgHipAngle:     PROBE_STANDING_HIPS,
        minElbowAngle:   { target: 65, tolerance: 45, label: 'Arm curled', joints: [13, 14], cue: '' },
      },
    },
  },
}

