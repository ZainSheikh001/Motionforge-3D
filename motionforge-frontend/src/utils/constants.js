export const LANDMARKS = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
}

export const THRESHOLDS = {
  SQUAT: {
    BOTTOM_ANGLE: 100,
    STANDING_ANGLE: 160,
    DESCENDING_ANGLE: 130,
    ASCENDING_ANGLE: 130,
    /** spineAngle (shoulder→hip→knee) naturally sits 100–130° at the bottom of a correct squat;
     *  only a genuinely collapsed/cat back drops below 90° */
    BACK_ROUNDING: 90,
    /** wider so camera noise alone can't trigger it */
    KNEE_VALGUS: 0.07,
    /** Legacy hip-angle field — squat feedback uses TRUNK_FORWARD_MAX_DEG + trunk pose instead. */
    FORWARD_LEAN: 30,
    /** natural squat lean is 25–40°; fire only on clearly excessive lean */
    TRUNK_FORWARD_MAX_DEG: 46,
    /** fire only on a definite lateral hip shift */
    LATERAL_SWAY_MAX_DEG: 22,
    /** fire only on obvious uneven bending */
    KNEE_ASYMMETRY_MAX_DEG: 22,
    /** narrow soft-warning zone above the hard threshold */
    SPINE_SOFT_MARGIN: 6,
    /** Deeper than BOTTOM_ANGLE by this margin is “ideal”; shallower inside band loses continuous points. */
    DEPTH_IDEAL_MARGIN: 11,
  },
  PUSHUP: {
    BOTTOM_ANGLE: 90,
    EXTENDED_ANGLE: 160,
    DESCENDING_ANGLE: 130,
    ASCENDING_ANGLE: 130,
    /** good plank spineAngle is ~160–175°; fire only on genuine collapse — wide safety margin */
    BACK_ROUNDING: 130,
    ELBOW_FLARE: 0.08,
    HIP_SAG: 170,
    /** fires only on clear hip drop — minor body-sway noise never triggers */
    HIP_SAG_Y_DROP: 0.07,
    HEAD_DROP_Z: 0.2,
  },
  /** Lateral raise — hip–shoulder–elbow angle at shoulder = abduction; rep neutral<20→raise>30→peak≥80→lower→neutral. */
  DUMBBELL_LATERAL_RAISE: {
    NEUTRAL_BELOW: 20,
    RAISE_ABOVE: 30,
    PEAK_MIN: 80,
    PEAK_RELEASE: 72,
    IMPINGEMENT_ABDUCTION: 105,
    /** Elbows should stay softly extended — below this implies excessive bend / swing. */
    ELBOW_STRAIGHT_MIN_DEG: 130,
    /** natural counter-lean during lateral raise is 8–15°; only fire on clear excessive lean */
    TRAP_SHRUG_DROP_Y: 0.07,
    /** body naturally counter-leans during lateral raise; only fire on clear excessive lean */
    TRUNK_SIDE_LEAN_DEG: 18,
    /** wrist must be at least 2.5% of frame height below elbow to flag drop — eliminates noise */
    WRIST_DROP_EPS: 0.025,
    RAISE_DETECT_MIN: 28,
    PEAK_FORM_ZONE: 72,
  },
  /** Neutral-grip hammer curl — same elbow FSM as bicep curl but peak <55° / incomplete >65°, neutral wrist via index linkage. */
  DUMBBELL_HAMMER_CURL: {
    HANGING_MIN: 160,
    CURL_START: 130,
    PEAK_MAX: 55,
    PEAK_RELEASE: 58,
    INCOMPLETE_ANGLE: 65,
    /** wider — some depth variation is natural and finger landmark noise adds z-noise */
    ELBOW_SWING_DEPTH: 0.10,
    /** re-scaled — shoulderNoseGapY is now a shoulder-width ratio, not a raw pixel gap
     *  (so it doesn't get easier/harder to trip depending on camera distance) */
    SHOULDER_SHRUG_GAP: 0.22,
    /** natural standing variation + camera angle easily reaches 10–15°; fire at 22° */
    BACK_LEAN_PEAK_DEG: 22,
    /** Interior elbow–wrist–index (13–15–19): ~172° approximates thumbs-up/neutral alignment in frame. */
    NEUTRAL_WRIST_ANGLE_TARGET: 172,
    /** wider tolerance — index-finger landmark noise produces large grip-angle swings */
    GRIP_ROTATION_MAX_DEG: 35,
    GRIP_CHECK_ELBOW_MAX: 173,
    /** natural bilateral asymmetry + noise; fire only on obvious imbalance */
    ASYMMETRY_DEG: 22,
    CURL_PHASE_ANGLE: 140,
    PEAK_LEAN_ZONE: 66,
    PEAK_SHRUG_ZONE: 64,
  },
  /** Standing dumbbell bicep curl — shoulder–elbow–wrist; rep = hang (>160°) → curl (<130°) → peak (<50°) → lower → hang. */
  DUMBBELL_BICEP_CURL: {
    HANGING_MIN: 150,
    CURL_START: 130,
    PEAK_MAX: 90,
    PEAK_RELEASE: 93,
    INCOMPLETE_ANGLE: 95,
    /** raised — 0.10 fired on natural forward elbow travel + webcam z-noise during the curl */
    ELBOW_SWING_DEPTH: 0.15,
    /** re-scaled — shoulderNoseGapY is now a shoulder-width ratio, not a raw pixel gap
     *  (so it doesn't get easier/harder to trip depending on camera distance) */
    SHOULDER_RAISE_NOSE_GAP: 0.4,
    /** natural standing variation + camera angle easily reaches 10–15°; fire at 22° */
    BACK_LEAN_PEAK_DEG: 22,
    /** lowered further (was 148) — landmark 19/20 (index fingertip) is a rough, low-
     *  confidence estimate from MediaPipe Pose at the best of times, and a dumbbell
     *  grip closes the fist around it, making it noisy on nearly every rep. Only fire
     *  on an extreme, sustained deviation now, not landmark jitter around a closed fist. */
    WRIST_SUPINATION_MIN_DEG: 110,
    WRIST_DEVIATION_DEG: 20,
    /** natural bilateral asymmetry + noise; fire only on obvious imbalance */
    ASYMMETRY_DEG: 22,
    CURL_PHASE_ANGLE: 140,
    PEAK_LEAN_ZONE: 62,
  },
  /** Standing dumbbell shoulder press — elbow = shoulder–elbow–wrist (flex extends toward lockout). */
  DUMBBELL_SHOULDER_PRESS: {
    RACK_ELBOW_LOW: 72,
    RACK_ELBOW_HIGH: 118,
    SHOULDER_ABDUCTION_MIN: 55,
    PRESS_THRESHOLD: 110,
    LOCKOUT_ANGLE: 160,
    LOCKOUT_RELEASE: 155,
    REP_COMPLETE_ELBOW: 100,
    /** fires only on clear shoulder impingement depth — subtle depth shift never triggers */
    IMPINGEMENT_DEPTH_DELTA: 0.05,
    ELBOW_FLARE_X: 0.11,
    /** fires only on extreme trunk deviation — normal pressing stance (5–15°) never triggers */
    LUMBAR_ARCH_MAX_DEG: 28,
    UNEVEN_WRIST_Y: 0.06,
    LOCKOUT_QUALITY_MIN: 155,
    /** fires only on clear lateral hip-sway — minor standing variation never triggers */
    CORE_STACK_OFFSET_MAX: 0.08,
  },
  LUNGE: {
    BOTTOM_ANGLE: 90,
    STANDING_ANGLE: 150,
    STEPPING_ANGLE: 140,
    ASCENDING_ANGLE: 130,
    /** averaged kneeMid geometry naturally drops spineAngle to 140–165° during correct lunge;
     *  only a genuinely collapsed torso drops below 130° */
    SPINE_UPRIGHT: 130,
    /** wider to compensate for camera-angle x-coordinate dependency */
    KNEE_PAST_TOE: 0.09,
    /** wider to compensate for image-space hip-y variation when body rotates during lunge */
    UNEVEN_HIP: 0.09,
  },
  /** Jumping jack — shoulder abduction (arm arc) + hip spread proxy + wrist-over-shoulder OPEN gate. */
  JUMPING_JACKS: {
    CLOSED_SHOULDER_MAX: 18,
    CLOSED_LEG_MAX: 14,
    EXIT_SHOULDER_MIN: 28,
    EXIT_LEG_MIN: 16,
    OPEN_SHOULDER_MIN: 160,
    OPEN_LEG_MIN: 35,
    WRIST_ABOVE_SHOULDER_Y: -0.02,
    OPEN_LEAVE_SHOULDER: 138,
    OPEN_LEAVE_LEG: 26,
    SYNC_MS_WINDOW: 200,
    SYNC_ARM_PARTIAL: 42,
    SYNC_LEG_PARTIAL: 22,
    INCOMPLETE_PEAK_ARM: 150,
    INCOMPLETE_PEAK_LEG: 28,
    /** jumping jacks involve constant lateral body motion; fire only on clear excessive lean */
    TRUNK_SIDE_LEAN_DEG: 18,
    OPEN_ASYMMETRY_ARM_DEG: 20,
    OPEN_ASYMMETRY_LEG_DEG: 15,
    STIFF_KNEE_LANDING_ANGLE: 170,
    HIP_SPREAD_ANGLE_BASE: 170,
    CLOSED_HYSTERESIS_PLUS: 4,
    STIFF_LANDING_CAPTURE_MS: 350,
    STIFF_SAMPLES_MIN: 2,
  },
  /** High knees — ipsilateral knee y vs hip y for peak (normalized coords); alternating legs = one rep each. */
  HIGH_KNEES: {
    KNEE_PEAK_Y_EPS: 0.012,
    LEAVE_PEAK_Y_GAP: 0.028,
    RETURN_STANCE_Y_GAP: 0.036,
    /** Hip flex angle shoulder–hip–knee; below ≈ lifting drive leg. */
    DRIVE_HIP_FLEX_MAX: 146,
    /** Both hips extended → neutral stance between reps. */
    STANDING_HIP_FLEX_MIN: 156,
    SUPPORT_KNEE_STIFF_MIN: 170,
    ARM_ELBOW_SWING_RANGE_MIN: 20,
    /** natural athletic running posture involves 10–15° forward lean; fire only on excessive lean */
    TRUNK_FORWARD_LEAN_MAX_DEG: 24,
    LATERAL_HIP_SHIFT_MAX: 0.05,
    CADENCE_MAX_MS: 800,
    HEEL_ANKLE_Y_SPIKE_MIN: 0.016,
    BASELINE_HIP_X_ALPHA: 0.88,
    PHASE_ABORT_MS: 3400,
    MIN_REP_DURATION_MS: 160,
  },
  /** Posture Analysis — sitting (desk/office), no reps, continuous frame-by-frame assessment.
   *  Each check has WARNING and CRITICAL tiers (spec: POSTURE MONITORING SITTING DESK POSTURE). */
  POSTURE_ANALYSIS: {
    // ── Forward Head Posture (ear→shoulder→hip angle; 180° = perfect upright) ──────────
    /** Below this angle → warning: head starting to protrude forward */
    FHP_WARNING: 170,
    /** Below this angle → critical: ear clearly in front of shoulder */
    FHP_CRITICAL: 150,
    // ── Spine / torso forward lean (trunkForwardLeanDeg) ─────────────────────────────────
    /** Degrees above vertical → warning level slouch */
    SPINE_WARNING_DEG: 10,
    /** Degrees above vertical → critical level slouch */
    SPINE_CRITICAL_DEG: 20,
    // ── Shoulder level ratio (Δy / shoulder_width) — normalised for camera distance ─────
    /** Ratio above this → warning: one shoulder noticeably raised */
    SHOULDER_LEVEL_WARNING: 0.05,
    /** Ratio above this → critical: significant shoulder asymmetry */
    SHOULDER_LEVEL_CRITICAL: 0.15,
    // ── Neck side tilt (ear→shoulder lateral deviation from vertical) ────────────────────
    /** Degrees off vertical → warning: slight head tilt */
    NECK_TILT_WARNING_DEG: 5,
    /** Degrees off vertical → critical: pronounced head tilt */
    NECK_TILT_CRITICAL_DEG: 15,
    // ── Rounded / hunched shoulders (world-space shoulder–hip z-delta) ───────────────────
    /** shoulderHipDepthDelta below negative of this → shoulders rolled forward */
    ROUNDED_SHOULDERS_Z: 0.06,
    // ── Full-body lateral lean (hipShoulderLateralDeg) ───────────────────────────────────
    /** Degrees above this → leaning to one side of the chair */
    LATERAL_TILT_DEG: 8,
  },
  DEADLIFT: {
    BOTTOM_ANGLE: 90,
    STANDING_ANGLE: 160,
    HINGING_ANGLE: 130,
    ASCENDING_ANGLE: 130,
    /** spineAngle at the bottom of a correct deadlift hinge is naturally 80–110°;
     *  only a genuine cat-back drops below 80° */
    BACK_ROUNDING: 80,
    HYPEREXTENSION: 185,
    /** wider than before so camera noise alone can't trigger it */
    KNEE_CAVE: 0.07,
    HIP_RISE_RATIO: 1.5,
    NECK_EXTENSION: 30,
  },

  // ── Data-derived form checks (ml-pipeline/fitness7/train_form_rules.py) ──
  // Each threshold is set so only ~2–3% of GOOD-form reps in the Multi-View Fitness
  // Exercise dataset (26 subjects, 3 camera views) trip it; cross-validated by subject.
  // Re-run that script and copy form_rules.json → here when the data changes.

  /** Push-up form checks. Replaces THRESHOLDS.PUSHUP's error limits for detection: those
   *  CLAUDE.md values flagged 92% of good-form reps on real footage (validate_app.mjs). */
  PUSHUP_FORM: {
    /** trunkInclineDeg band that counts as being in a plank (good reps span ~60–120°). */
    PRONE_MIN_INCLINE: 50,
    PRONE_MAX_INCLINE: 130,
    /** avgElbowAngle below this = lower half of the rep, where flare/knee checks apply. */
    BOTTOM_ZONE_ELBOW: 125,
    /** bodyLineHipOffset below this = hips piked above the shoulder–ankle line. */
    HIP_PIKE_OFFSET: -0.235,
    /** avgKneeAngle below this at the bottom = knees bent / dropped. */
    KNEES_BENT_MAX: 152,
    /** avgShoulderAbductionAngle above this at the bottom = elbows flared out. */
    ELBOW_FLARE_ABDUCTION: 76,
  },

  DUMBBELL_SIDE_BEND: {
    /** avgKneeAngle above this = standing (checks only apply while standing). */
    STANDING_KNEE_MIN: 120,
    /** trunkInclineDeg above this = leaning forward instead of bending sideways. */
    FORWARD_LEAN_INCLINE: 53,
    /** avgShoulderAbductionAngle above this = dumbbell arm drifting away from the body. */
    ARM_DRIFT_ABDUCTION: 49,
    /** hipShoulderLateralDeg above this = bending past a controlled range. */
    OVER_BEND_LATERAL: 45.5,
  },

  DUMBBELL_BENT_OVER_ROW: {
    /** avgElbowAngle below this = pulling phase (upright check applies here). */
    PULL_ZONE_ELBOW: 125,
    /** trunkInclineDeg below this while pulling = standing up instead of staying hinged. */
    TOO_UPRIGHT_INCLINE: 16,
    /** trunkInclineDeg above this = torso dropped below horizontal. */
    TOO_LOW_INCLINE: 99,
    /** Torso rising more than this (deg) from the rep's start while pulling = using
     *  momentum. Needs meta.repStartTrunkInclineDeg from LiveWorkoutPage. */
    SWING_RISE_DEG: 46,
  },
}



/**
 * Movement validator (movementValidator.js) and wrong-exercise detector
 * (movementMismatch.js). Exercise-specific bands live in movementSpecs.js.
 */
export const MOVEMENT = {
  /** Landmark visibility below this = joint missing (paused, never shown green). */
  VIS_MIN: 0.5,
  /** Missing this long → the rep in progress is dropped and the baseline re-established. */
  MISSING_RESET_MS: 600,
  /** Text cues use time-based leaky evidence (never frame counts): evidence grows by the
   *  elapsed time while an error is present and decays EVIDENCE_DECAY× as fast while absent,
   *  so near-threshold flicker still accumulates. Shown once evidence reaches SHOW_MS. */
  SHOW_MS: { high: 120, medium: 180 },
  EVIDENCE_DECAY: 2,
  EVIDENCE_FULL_EXCESS: 0.15, // exceedance past the limit (share of it) at which evidence builds at full speed
  EVIDENCE_MIN_RATE: 0.5,     // …and the slowest rate, right at the limit
  /** A shown cue is hidden only after the error has been absent this long. */
  CLEAR_MS: 300,
  /** Joint colours follow the raw per-frame state with hysteresis only (no debounce): red at
   *  the limit, back to green only once the value is HYST_DEG (angles) / HYST_FRACTION of the
   *  limit (other units) back inside it. Amber from WARN_FRACTION of the limit. */
  HYST_DEG: 4,
  JOINT_MIN_FRAMES: 2,      // raw frames past the limit before a joint turns red (one-frame spikes stay amber)
  JOINT_MARGINAL_MS: 100,   // …and this long when only just past it (< EVIDENCE_FULL_EXCESS over; amber meanwhile)
  HYST_FRACTION: 0.1,
  HYST_ABS_FRACTION: 0.03,  // …and of an absolute non-angle limit (0.75 facing ratio → 0.02)
  WARN_FRACTION: 0.8,
  /** "Go further": the mover turning back by this much (deg) before reaching its end band
   *  fires the range cue at the turnaround, not at rep completion. */
  TURNAROUND_DEG: 5,
  TURNAROUND_FRACTION: 0.15, // …or this share of the range covered so far, whichever is larger
  RANGE_CUE_MS: 1500,
  BASE_REJECT_REPS: 2,      // start pose off the last good one for this many reps → adopt it as the new start
  ADVISORY_REJECT_SHARE: 0.5, // an advisory check rejects a rep only when off for this share of it (a different movement)
  START_HOLD_MS: 400,       // start pose held this long before rep checks judge it ("Fix your starting position")
  // a forbidden pattern counts as different-movement evidence (wrong-exercise detector,
  // rep rejection) once held continuously this long; released after HELD_RELEASE_MS off
  HELD_MS: 270,
  HELD_RELEASE_MS: 130,
  /** A check that is advisory in the current camera view (spec advisoryViews) costs this share
   *  of its normal accuracy weight and never rejects the rep. */
  VIEW_ADVISORY_WEIGHT: 0.5,
  /* (A form error counts for a rep — rep_data.errors_detected and the rep score — only once
   *  past its limit continuously for ≥ its SHOW_MS: movementValidator minErrMs.) */
  /** One Euro filter on judged values (replaces a fixed moving average: low lag on fast
   *  motion, smooth when still). NON_ANGLE_SCALE makes ratio / torso-length fields react
   *  like degrees. */
  ONE_EURO: { minCutoff: 1.0, beta: 0.02, dCutoff: 1.0, NON_ANGLE_SCALE: 100 },
  /** Rep valid only if each stabilizer held for ≥ this share of judged frames… */
  STAB_HOLD_FRACTION: 0.9,
  /** …and its worst exceedance stayed under this multiple of the limit. */
  STAB_WORST_MULT: 1.5,
  /** Start-pose baseline window for stabilizers. */
  BASELINE_MS: 400,
  /** A rep whose mover travelled less than this share of the spec's minRom from the rep's own
   *  start pose is a wobble (not logged); anything more that misses the end band is rejected
   *  as partial range. */
  WOBBLE_ROM_FRACTION: 0.75,
  /** …and one that never reached the end band in less than this is a twitch, not an attempt
   *  (good-form row footage: elbow twitches of the resting arm last ~270–400 ms; deliberate
   *  partial reps take longer). */
  PARTIAL_MIN_MS: 500,
  /** Leaving the start band needs this much movement (deg) past the start threshold. */
  START_HYSTERESIS: 3,
  /** Reversal mid-descent larger than this (deg) is recorded as a bounce. */
  BOUNCE_HYSTERESIS: 8,
  /** Both arms finishing within this window count as one (two-arm) rep. */
  MERGE_WINDOW_MS: 700,
  /** Camera view from shoulderFacingRatio: front ≥ FRONT_MIN, side < SIDE_MAX. */
  VIEW_FRONT_MIN: 0.85,
  VIEW_SIDE_MAX: 0.45,
  /** After PERSONAL_ROM_MIN_REPS valid reps, a rep reaching less than this share of the
   *  user's own typical range counts as partial (one person's half rep can equal another's
   *  full rep, so the absolute bands alone can't catch it). */
  PERSONAL_PARTIAL_FRACTION: 0.5,
  PERSONAL_ROM_MIN_REPS: 2,
  /** Exercises with spec.personalRange: full reps needed before the user's own range replaces the
   *  dataset median full-rep range. */
  PERSONAL_RANGE_MIN_FULL: 3,
  /** Default share of all joint motion the mover must account for (specs override with
   *  moverShareMin, derived from real footage) for motion to count as "doing this exercise". */
  MOVER_SHARE_MIN: 0.12,
  /** …and the mover itself must be moving at least this fast (deg/s). */
  MOVER_SPEED_MIN: 8,
  /** Per-joint speeds below this (deg/s) are treated as jitter, not motion. */
  MOTION_DEADBAND: 3,
  /** Joint speed = angle displacement over this span (averages out landmark jitter). */
  MOTION_SPAN_MS: 300,
  /** Angle smoothing (ms) before joint speeds are measured for motion energy. */
  MOTION_SMOOTH_MS: 150,
  /** Motion energy smoothing time constant (ms). */
  MOTION_TAU_MS: 300,
  /** "Rep not counted" banner duration. */
  REJECT_BANNER_MS: 1500,
  /** Live cue rotation: one cue at a time, changed no faster than this. */
  CUE_ROTATE_MS: 1500,
  TIPS_THROTTLE_MS: 150,    // tips panel: leading-edge throttle (a new cue shows at once, then ≤ 1 update per window)
  /** Rep accuracy = 100 − Σ(stabilizer off-share × weight) − range shortfall × RANGE_PENALTY
   *  − FORBIDDEN_PENALTY (if any) − TEMPO_PENALTY (if outside tempo). */
  RANGE_PENALTY: 30,
  FORBIDDEN_PENALTY: 40,
  TEMPO_PENALTY: 10,
}

/** "Rep not counted: <reason>" text for each validator rejection reason. */
export const REP_REJECT_LABELS = {
  partial_range: 'partial range — go through the full movement',
  different_movement: 'different movement',
  arm_swing: 'upper arm moved',
  body_swing: 'body swing',
  shrug: 'shoulders shrugged',
  back_moved: 'back position changed',
  knee_valgus: 'knees caved in',
  heels_lifted: 'heels lifted',
  asymmetry: 'uneven sides',
  hip_sag: 'hips sagged',
  hip_pike: 'hips piked',
  knees_down: 'knees dropped',
  elbow_flare: 'elbows flared',
  elbows_in: 'elbows caved in',
  head_drop: 'head dropped',
  forward_lean: 'leaned forward',
  arm_drift: 'dumbbell drifted out',
  over_bend: 'bent too far',
  rotated: 'twisted',
  legs_moved: 'legs moved',
  arm_path: 'arm path off',
  arms_bent: 'arms bent',
  bar_drift: 'weight drifted from the legs',
  too_fast: 'too fast',
  too_slow: 'too slow',
}

/** Live stage hint per validator rep stage. */
export const MOVEMENT_STAGE_HINTS = {
  idle: 'Get into the start position',
  ready: 'Good start position — begin the movement',
  moving: 'Keep going — reach the full range',
  bottom: 'Full range reached — return to the start',
}

export const MISMATCH = {
  /** Sliding evidence window. */
  WINDOW_MS: 4000,
  /** Motion energy (deg/s, summed over key joints) below this = resting / setting up. */
  MOTION_MIN: 30,
  /** Significant motion that doesn't fit the selected spec for this long → mismatch. */
  MISFIT_MS: 3000,
  /** …or this long when another exercise's spec completed a valid rep in the window. */
  MISFIT_WITH_CANDIDATE_MS: 1500,
  /** Movement signature window (movementSpecs `signature`). */
  SIGNATURE_MS: 2000,
  /** Signature missed this long within the window (while moving) → mismatch on its own. */
  SIGNATURE_TRIGGER_MS: 1500,
  /** A forbidden pattern (a different movement) active this long within the window, while
   *  moving → mismatch. Stronger evidence than general misfit, so it needs less time. */
  STRUCTURAL_MS: 1000,
  /** Classifier evidence: confidently (≥ CLASSIFIER_EVIDENCE_MIN) naming another selectable
   *  exercise for CLASSIFIER_MS of the window, on frames that don't fit the selected spec or
   *  that it counts as inside a rep, with no valid selected rep → mismatch. Only in squat and
   *  curl sessions (CLASSIFIER_TRIGGER): push-up / side bend / row were validated without it,
   *  and deadlift / hip thrust are trained on Kaggle sequences, not the video dataset. */
  CLASSIFIER_EVIDENCE_MIN: 0.8,
  CLASSIFIER_MS: 1500,
  CLASSIFIER_TRIGGER: ['squat', 'dumbbell_bicep_curl'],
  /** Evidence-only patterns with `corroborate`: the classifier must name that exercise on this
   *  share of the rep's frames. */
  CORROBORATE_SHARE: 0.3,
  /** Torso orientation outside the selected exercise's posture envelope this long within
   *  the window, while moving → mismatch (works even while the validator is paused). */
  ENVELOPE_MS: 1500,
  /** Consecutive structurally invalid rep attempts → mismatch. */
  STRUCTURAL_REPS: 2,
  /** Motion that fits the selected spec for this long clears a mismatch. */
  RECOVER_FIT_MS: 2000,
  /** …or one valid selected rep, if under this share of its moving frames were misfit. */
  RECOVER_MAX_MISFIT: 0.3,
  /** Classifier confidence needed to break a tie between candidate names. */
  CLASSIFIER_NAME_MIN: 0.7,
  /** Armed only after a rep attempt or the start pose held still this long (setup ≠ mismatch). */
  ARM_STILL_MS: 1000,
  /** Orientation gate for names: median torso incline over this window… */
  NAME_POSTURE_MS: 1500,
  /** …must be at least this for a horizontal exercise (push-up, hip thrust) to be named… */
  HORIZONTAL_MIN_INCLINE: 60,
  /** …and within the named exercise's posture envelope (± this margin) for the others. */
  NAME_POSTURE_MARGIN: 10,
  /** ENGAGED (evidence only then): a real selected-exercise rep attempt within this (shorter than
   *  MISFIT_MS, so getting up / walking off right after a set can't trigger on its own)… */
  ENGAGE_MS: 5000,
  /** …or this many valid reps of another exercise within 2 × WINDOW_MS (one hand-to-face
   *  read as a curl isn't a set)… */
  OTHER_REPS_TO_ENGAGE: 2,
  /** …(only 1 such rep within this long after a real selected attempt — a mid-set switch)… */
  RECENT_EXERCISE_MS: 10_000,
  /** Separate forbidden-pattern bouts within the window that make a REPEATED different movement. */
  REPEAT_BOUTS: 3,
  /** Forbidden-pattern hits separated by at least this much are separate bouts. */
  BOUT_GAP_MS: 600,
  /** …or continuous movement this long (a different, non-selectable exercise done for a while). */
  SUSTAINED_MOVE_MS: 8000,
}

export const SCORING = {
  BASE_SCORE: 100,
  ERROR_DEDUCTION: 10,
  SHALLOW_DEDUCTION: 15,
  MAX_BACK_DEDUCTION: 25,
  SPEED_DEDUCTION: 10,
  MIN_REP_DURATION_MS: 1000,
  MAX_REP_DURATION_MS: 8000,
}

export const INJURY = {
  CONSECUTIVE_REPS_THRESHOLD: 3,
  DEADLIFT_CONSECUTIVE_THRESHOLD: 2,
  RISK_PER_ERROR: 5,
  RISK_PER_HIGH_ERROR: 10,
  RISK_PER_FLAG: 20,
  LOW_THRESHOLD: 30,
  HIGH_THRESHOLD: 60,
  // ── Injury module tracker (utils/injuryTracker.js; mirrored in backend app/injury/catalog.py).
  //    Added for the injury module; the live values above are unchanged. DESIGN CHOICES unless noted.
  //    Per session and region: score = min(100, ERROR_TIME_WEIGHT × t_error / t_active
  //      + HIGH_TIME_WEIGHT × t_high / t_active + RISK_PER_FLAG (= k) × flags)
  ERROR_TIME_WEIGHT: 100,
  HIGH_TIME_WEIGHT: 50,
  HISTORY_CONSECUTIVE_THRESHOLD: 2,   // same error on 2 reps in a row flags a region in the user's injury history
  TRACKER_WINDOW_DAYS: 14,
  // Score reset (2026-12-09): a Start check-in at a DIFFERENT level than the joint's score sets the score to the start
  // of that band and is a new starting point (catalog BAND_START / RESET_SINCE); the same level keeps the score
  BAND_START: { Low: 0, Medium: 31, High: 61 },
  RECENCY_HALF_LIFE_DAYS: 7,          // weight = 0.5 ^ (age_days / 7)
  TREND_STEADY_POINTS: 5,             // newer half vs older half: a change under 5 points = steady
  TRACKER_MIN_ACTIVE_S: 20,
  TRACKER_SET_MIN_REPS: 5,            // E2E 2026-12-06: a set that reached its target with ≥ 5 valid reps counts even under 20 s           // sessions with less active time are skipped
  TRACKER_MIN_SESSIONS: 2,            // fewer sessions = "not enough data"
}

/**
 * INJURY_REGION_OF_KEY — every engine error / rejection key → body region ('knee' | 'spine' |
 * 'shoulder') or null (form-only: range, tempo, wrong movement, set-up / stance checks, forbidden
 * patterns). DESIGN CHOICE: the region of the joint the check measures; agrees with
 * INJURY_RISK_REPORT.REGION_OF_KEY on every key both list. tests/injuryTracker.test.mjs fails when
 * an engine key is missing here. Mirrored in backend app/injury/catalog.py (parity tested).
 */
export const INJURY_REGION_OF_KEY = {
  // knee
  knee_valgus: 'knee', knee_asymmetry: 'knee', asymmetry: 'knee',
  heel_lift_left: 'knee', heel_lift_right: 'knee', heel_lift: 'knee', heels_lifted: 'knee',
  // spine
  forward_lean: 'spine', forward_lean_abs: 'spine', back_moved: 'spine', too_upright: 'spine', too_low: 'spine',
  torso_swing: 'spine', body_swing: 'spine', hips_moving: 'spine', hip_sag: 'spine', hip_pike: 'spine',
  head_drop: 'spine', over_bend: 'spine', twist: 'spine', rotated: 'spine',
  back_arch: 'spine',                 // shoulder press: leaning back / arching (2026-12-05)
  // shoulder / elbow
  upper_arm_swing: 'shoulder', elbow_flare: 'shoulder', elbow_drift: 'shoulder', arm_swing: 'shoulder', elbows_in: 'shoulder',
  shrug: 'shoulder', elbow_wide: 'shoulder', forearm_path: 'shoulder', arm_path: 'shoulder', arm_drift: 'shoulder',
  // form-only: range / tempo / wrong movement
  range: null, partial_range: null, travel_avgHipAngle: null, travel_trunkInclineDeg: null, travel_ElbowBehindTorso: null,
  different_movement: null, exercise_mismatch: null, too_fast: null, too_slow: null,
  // form-only: set-up, stance and support checks
  knees_moving: null, legs_moved: null, knees_down: null, knees_extending: null, trunk_not_supported: null,
  elbows_bent: null, arms_bent: null, bar_drift: null, facing: null,
  // form-only: forbidden patterns (a different movement, not a joint fault)
  side_lean: null, lying_back: null, hinge_not_squat: null, horizontal_body: null, arms_working: null,
  squat_bottom: null, deep_knee_bend: null, arm_raise: null, trunk_hinge: null, knee_bend: null, face_down: null,
  standing: null, standing_legs: null, deep_pike: null, forward_hinge: null, elbow_curl: null, lateral_raise: null,
  arm_reach: null, reverse_fly: null, curl_in_hinge: null, standing_up: null, upright_standing: null,
  plank_position: null, prone_legs: null, arm_down: null,
}

/**
 * INJURY_EXERCISE_REGIONS — the body regions each exercise LOADS (injury module: pause on pain, −1 set at a
 * High region, safer alternatives). DESIGN CHOICE from the movement itself: the curl loads the elbow /
 * shoulder (its spine checks catch swinging, not loading); hidden exercises stay listed. Mirrored in backend
 * app/injury/catalog.py (parity tested).
 */
/**
 * INJURY_LOAD — automatic TODAY-ONLY load rules (simple Joint Health, 2026-12-09; DESIGN CHOICES), by the worst SCORE
 * level among the joints a planned exercise loads (utils/injuryLoadRules.js). The saved plan and Coach changes never
 * change. Medium: same sets, −MEDIUM_REPS_CUT reps (never below MIN_REPS) · High: paused, alternatives offered; the
 * Start check-in (Low / Medium / High) can make today's session lighter (Medium rule) or pause it.
 * "Track it as" (a safer version of a paused exercise): −HIGH_SETS_CUT set, −HIGH_REPS_CUT reps (min MIN_SETS × MIN_REPS).
 * Notes on this device kept NOTES_KEEP_DAYS days.
 */
export const INJURY_LOAD = {
  MEDIUM_REPS_CUT: 2,
  HIGH_SETS_CUT: 1,
  HIGH_REPS_CUT: 2,
  MIN_SETS: 2,
  MIN_REPS: 5,
  NOTES_KEEP_DAYS: 14,
}

/**
 * THE joint map (joint scope, 2026-12-06): the joints each exercise LOADS — the ONE source for the live panel, the
 * Session Summary, the body map, the check-in, the load rules and the Coach (backend: app/injury/catalog.py
 * EXERCISE_REGIONS, parity tested). A session's risk counts only these joints; a joint it doesn't load stays neutral.
 * knee = Knee · spine = Back · shoulder = Shoulder / Elbow. Fault → joint: INJURY_REGION_OF_KEY.
 */
/** E2E 2026-12-06: cue-only checks that never feed joint risk — the shoulder press's advisory checks (dataset AUC shrug
 *  0.45, hips / knees 0.50). checks = error keys (side stripped), reasons = their rejection reasons. Same as backend
 *  app/injury/catalog.py IGNORED_CHECKS (parity tested). */
export const INJURY_IGNORED_CHECKS = {
  dumbbell_shoulder_press: { checks: ['hips_moving', 'knees_moving', 'shrug'], reasons: ['body_swing', 'shrug'] },
}

export const INJURY_EXERCISE_REGIONS = {
  squat: ['knee', 'spine'],
  pushup: ['spine', 'shoulder'],
  // curl: + back (its body-swing / hips-moving checks are back faults)
  dumbbell_bicep_curl: ['shoulder', 'spine'],
  dumbbell_side_bend: ['spine'],
  dumbbell_bent_over_row: ['spine', 'shoulder'],        // hidden
  // shoulder press (2026-12-05): shoulder / elbow (deltoids: Saeterbakken & Fimland 2013; elbow flare, shrug) + back
  // (its back-arch safety check, from the dataset)
  dumbbell_shoulder_press: ['shoulder', 'spine'],
  deadlift: ['knee', 'spine'],                          // hidden
  hip_thrust: ['spine'],                                // hidden
}

export const PERFORMANCE = {
  TARGET_FPS: 30,
  MIN_FPS: 20,
  CRITICAL_FPS: 15,
  /** Pose model confidence — lower improves lock-on in dim or noisy video (MediaPipe Pose). */
  LANDMARK_CONFIDENCE: 0.38,
  /**
   * When drawing overlays, weaker visibility than this still gets dim bones/dots so the 33 landmarks
   * stay visible vs an empty overlay (evaluation still uses tighter logic elsewhere).
   */
  LANDMARK_DRAW_BONE_VIS: 0.18,
  LANDMARK_DRAW_JOINT_VIS: 0.08,
  FRAME_INTERVAL_MS: 33.3,
  /** Each pose-init stage (download / initialise / warm-up / clip start) must finish within this —
   *  then the next model is tried, and finally an error with Retry (never an infinite spinner). */
  POSE_INIT_TIMEOUT_MS: 30000,
  /** Models tried in order: video file heavy → full → lite; webcam full → lite. The webcam drops
   *  to lite at run time after LOW_FPS_WINDOWS consecutive 1-s windows below MIN_FPS. */
  FILE_MODEL_ORDER: [2, 1, 0],
  CAMERA_MODEL_ORDER: [1, 0],
  LOW_FPS_WINDOWS: 2,
  /** Model ready + clip playing but no person found for this long → "No person detected…". */
  NO_PERSON_MS: 5000,
}

/** Per-joint landmark robustness (utils/landmarkStabilizer.js), before any angle is computed. */
export const LANDMARK_STABILITY = {
  VIS_MIN: 0.5,                  // below this a landmark is not trusted this frame
  HOLD_MS: 200,                  // an untrusted / jumping landmark keeps its last good position this long
  MAX_SPEED_TORSO_PER_S: 6,      // faster than this (torso lengths / s) in one frame = an implausible jump
  MIN_JUMP_TORSO: 0.25,          // …but never flag a step smaller than this share of the torso
  RESET_GAP_MS: 500,             // no pose for this long → start fresh
  LOW_FPS: 20,                   // below this, positions are smoothed more
  LOW_FPS_FILTER: { minCutoff: 0.8, beta: 3, dCutoff: 1, resetAfterMs: 500 },
  KEY_UNRELIABLE_MS: 1000,       // required joints unreliable this long → "Move so your full body is visible"
}

/** Gamification DISPLAY settings only — XP, levels, badges and challenges are computed by the
 *  backend (app/gamification/catalog.py); the app never re-derives them. */
export const GAMIFICATION = {
  CACHE_TTL_MS: 60_000,          // gamification store cache per endpoint + params
  EVENTS_KEY: 'motionforge_gamification_events',   // per-session gamification_events (summary page)
  EVENTS_KEEP: 30,               // newest sessions' events kept on the device
  LEADERBOARD_PAGE: 20,          // rows per "Show more"
  PREVIEW_ROWS: 5,               // ranking preview on the Gamification page
  PERCENTILE_MIN_USERS: 10,      // fewer ranked users → "#N of M athletes"
  TOAST_MS: 5000,
  /** Failed gamification loads retry after these delays (3 tries in all) — a slow first
   *  /gamification/me used to leave the Dashboard level card grey or "Couldn't load". */
  RETRY_DELAYS_MS: [1000, 3000],
  /** GET /gamification/me timeout (the default 10 s was too short on the Supabase link). */
  ME_TIMEOUT_MS: 20_000,
}

export const EXERCISES = {
  SQUAT: 'squat',
  PUSHUP: 'pushup',
  LUNGE: 'lunge',
  DEADLIFT: 'deadlift',
  DUMBBELL_SHOULDER_PRESS: 'dumbbell_shoulder_press',
  DUMBBELL_BICEP_CURL: 'dumbbell_bicep_curl',
  DUMBBELL_HAMMER_CURL: 'dumbbell_hammer_curl',
  DUMBBELL_LATERAL_RAISE: 'dumbbell_lateral_raise',
  JUMPING_JACKS: 'jumping_jacks',
  HIGH_KNEES: 'high_knees',
  POSTURE_ANALYSIS: 'posture_analysis',
  DUMBBELL_SIDE_BEND: 'dumbbell_side_bend',
  DUMBBELL_BENT_OVER_ROW: 'dumbbell_bent_over_row',
}

export const MODES = {
  GYM:     'gym',
  ATHLETE: 'athlete',
  POSTURE: 'posture',
}

export const MODE_LABELS = {
  [MODES.GYM]:     'Gym Mode',
  [MODES.ATHLETE]: 'Athlete Mode',
  [MODES.POSTURE]: 'Posture Mode',
}

export const ERRORS = {
  KNEE_VALGUS_LEFT:  'knee_valgus_left',
  KNEE_VALGUS_RIGHT: 'knee_valgus_right',
  BACK_ROUNDING:     'back_rounding',
  SHALLOW_REP:       'shallow_rep',
  FORWARD_LEAN:      'forward_lean',
  SHOULDER_TILT:     'shoulder_tilt',
  HEAD_DROP:         'head_drop',
  HIP_SAG:           'hip_sag',
  ELBOW_FLARE:       'elbow_flare',
  HYPEREXTENSION:    'hyperextension',
  SHOULDER_PRESS_IMPINGEMENT: 'shoulder_press_impingement',
  SHOULDER_PRESS_ELBOW_FLARE: 'shoulder_press_elbow_flare',
  SHOULDER_PRESS_LUMBAR: 'shoulder_press_lumbar',
  SHOULDER_PRESS_CORE_SWAY: 'shoulder_press_core_sway',
  SHOULDER_PRESS_UNEVEN: 'shoulder_press_uneven',
  BICEP_CURL_ELBOW_SWING: 'bicep_curl_elbow_swing',
  BICEP_CURL_SHOULDER_RAISE: 'bicep_curl_shoulder_raise',
  BICEP_CURL_BACK_LEAN: 'bicep_curl_back_lean',
  BICEP_CURL_WRIST_DEVIATION: 'bicep_curl_wrist_deviation',
  BICEP_CURL_ASYMMETRY: 'bicep_curl_asymmetry',
  HAMMER_CURL_GRIP_ROTATION: 'hammer_curl_grip_rotation',
  HAMMER_CURL_ELBOW_SWING: 'hammer_curl_elbow_swing',
  HAMMER_CURL_SHOULDER_SHRUG: 'hammer_curl_shoulder_shrug',
  HAMMER_CURL_BACK_LEAN: 'hammer_curl_back_lean',
  HAMMER_CURL_ASYMMETRY: 'hammer_curl_asymmetry',
  LATERAL_RAISE_TRAP_SHRUG: 'lateral_raise_trap_shrug',
  LATERAL_RAISE_TRUNK_LEAN: 'lateral_raise_trunk_lean',
  LATERAL_RAISE_ELBOW_BEND: 'lateral_raise_elbow_bend',
  LATERAL_RAISE_WRIST_DROP: 'lateral_raise_wrist_drop',
  LATERAL_RAISE_OVER_RAISE: 'lateral_raise_over_raise',
  JUMPING_JACK_ARM_LEG_DESYNC: 'jumping_jack_arm_leg_desync',
  JUMPING_JACK_STIFF_KNEE: 'jumping_jack_stiff_knee',
  JUMPING_JACK_TRUNK_LEAN: 'jumping_jack_trunk_lean',
  JUMPING_JACK_ASYMMETRY_ARMS: 'jumping_jack_asymmetry_arms',
  JUMPING_JACK_ASYMMETRY_LEGS: 'jumping_jack_asymmetry_legs',
  HIGH_KNEES_LOW_DRIVE: 'high_knees_low_drive',
  HIGH_KNEES_TRUNK_FORWARD: 'high_knees_trunk_forward',
  HIGH_KNEES_NO_ARM_DRIVE: 'high_knees_no_arm_drive',
  HIGH_KNEES_STIFF_STANCE: 'high_knees_stiff_stance',
  HIGH_KNEES_LATERAL_SWAY: 'high_knees_lateral_sway',
  HIGH_KNEES_CADENCE_SLOW: 'high_knees_cadence_slow',
  HIGH_KNEES_HEEL_LANDING: 'high_knees_heel_landing',
  SQUAT_LATERAL_SWAY: 'squat_lateral_sway',
  SQUAT_KNEE_ASYMMETRY: 'squat_knee_asymmetry',
  SQUAT_SPINE_SOFT: 'squat_spine_soft',
  // Posture Analysis — tiered (warning / critical) per the SITTING DESK POSTURE spec
  POSTURE_FHP_WARNING:            'posture_fhp_warning',
  POSTURE_FHP_CRITICAL:           'posture_fhp_critical',
  POSTURE_SPINE_WARNING:          'posture_spine_warning',
  POSTURE_SPINE_CRITICAL:         'posture_spine_critical',
  POSTURE_SHOULDER_TILT_WARNING:  'posture_shoulder_tilt_warning',
  POSTURE_SHOULDER_TILT_CRITICAL: 'posture_shoulder_tilt_critical',
  POSTURE_NECK_TILT_WARNING:      'posture_neck_tilt_warning',
  POSTURE_NECK_TILT_CRITICAL:     'posture_neck_tilt_critical',
  POSTURE_ROUNDED_SHOULDERS:      'posture_rounded_shoulders',
  POSTURE_LATERAL_TILT:           'posture_lateral_tilt',
  PUSHUP_HIP_PIKE:                'pushup_hip_pike',
  PUSHUP_KNEES_BENT:              'pushup_knees_bent',
  SIDE_BEND_FORWARD_LEAN:         'side_bend_forward_lean',
  SIDE_BEND_ARM_DRIFT:            'side_bend_arm_drift',
  SIDE_BEND_OVER_BEND:            'side_bend_over_bend',
  ROW_TOO_UPRIGHT:                'row_too_upright',
  ROW_TORSO_TOO_LOW:              'row_torso_too_low',
  ROW_TORSO_SWING:                'row_torso_swing',
}

export const ERROR_MESSAGES = {
  knee_valgus_left:  'Push your left knee outward',
  knee_valgus_right: 'Push your right knee outward',
  back_rounding:     'Keep your back straight',
  shallow_rep:
    'Depth — go deeper through hips and knees for full range',
  forward_lean:
    'Chest — rise tall and stack ribs over hips to limit forward trunk lean',
  shoulder_tilt:     'Keep your shoulders level',
  head_drop:         'Look forward — keep neck neutral',
  hip_sag:           'Engage your core — hips are dropping',
  elbow_flare:       'Tuck your elbows closer to your body',
  hyperextension:    'Do not lean back at the top',
  shoulder_press_impingement: 'Reduce shoulder internal rotation — stack wrists over elbows',
  shoulder_press_elbow_flare: 'Bring elbows slightly forward — avoid excessive flare',
  shoulder_press_lumbar: 'Brace your core — reduce lower-back arch',
  shoulder_press_core_sway: 'Stack hips under shoulders — reduce lateral sway',
  shoulder_press_uneven: 'Press evenly — level both wrists at the top',
  bicep_curl_elbow_swing: 'Keep upper arms still — avoid swinging the weight up',
  bicep_curl_shoulder_raise: 'Relax shoulders — avoid shrugging during the curl',
  bicep_curl_back_lean: 'Stay tall — avoid leaning back at the top of the curl',
  bicep_curl_wrist_deviation: 'Keep wrists neutral and supinated through the curl',
  bicep_curl_asymmetry: 'Match both arms — level your elbows on each rep',
  hammer_curl_grip_rotation: 'Maintain neutral hammer grip — keep thumbs-up, limit forearm roll',
  hammer_curl_elbow_swing: 'Keep upper arms fixed — curl without swinging elbows forward',
  hammer_curl_shoulder_shrug: 'Relax traps — avoid hiking shoulders at the top',
  hammer_curl_back_lean: 'Stand tall — avoid leaning away as you curl',
  hammer_curl_asymmetry: 'Match both arms — keep elbows even through the curl',
  lateral_raise_trap_shrug: 'Relax traps — avoid shrugging during the raise',
  lateral_raise_trunk_lean: 'Stack ribs over hips — avoid leaning sideways',
  lateral_raise_elbow_bend: 'Keep elbows almost straight — soften the hinge, avoid huge bends',
  lateral_raise_wrist_drop: 'Level wrists above elbows — don’t let wrists hang below elbows at the top',
  lateral_raise_over_raise: 'Stop near parallel — going too high stresses the shoulders',
  jumping_jack_arm_leg_desync: 'Drive arms and legs together — tighten timing within the jump',
  jumping_jack_stiff_knee: 'Soft knees on landing — avoid locking legs straight on impact',
  jumping_jack_trunk_lean: 'Stay tall with level hips — resist side-bending mid jump',
  jumping_jack_asymmetry_arms: 'Match overhead height — lift both arms evenly',
  jumping_jack_asymmetry_legs: 'Mirror leg width — jump out symmetrically',
  high_knees_low_drive: 'Lift knees to hip height — drive the thigh parallel before lowering',
  high_knees_trunk_forward: 'Stay tall — stack shoulders over hips instead of leaning into the knee',
  high_knees_no_arm_drive: 'Pump arms with rhythm — bend elbows more through front-to-back swing',
  high_knees_stiff_stance: 'Keep a soft knee on your planted leg — avoid locking straight',
  high_knees_lateral_sway: 'Hold hips centered — minimize side-to-side shift each step',
  high_knees_cadence_slow: 'Pick up tempo — stay under ~800 ms between knee peaks',
  high_knees_heel_landing: 'Land softer — roll through mid-foot instead of slamming the heel',
  squat_lateral_sway:
    'Hip alignment — keep hips centered and squared — reduce side shift',
  squat_knee_asymmetry:
    'Symmetry — match knee bend and tracking on both legs',
  squat_spine_soft:
    'Back position — add a touch more brace before losing neutral spine',
  posture_fhp_warning:            'Head slightly forward — gently draw chin back toward your neck',
  posture_fhp_critical:           'Forward head — pull ears back over shoulders immediately, spine at risk',
  posture_spine_warning:          'Slight slouch — sit taller and press lower back into your chair',
  posture_spine_critical:         'Critical slouch — sit upright now, your spine is under high load',
  posture_shoulder_tilt_warning:  'Shoulders slightly uneven — relax the raised side',
  posture_shoulder_tilt_critical: 'Shoulders severely uneven — level both shoulders now',
  posture_neck_tilt_warning:      'Head tilting to one side — gently straighten your neck',
  posture_neck_tilt_critical:     'Neck severely tilted — bring your head to center to avoid strain',
  posture_rounded_shoulders:      'Pull shoulders back — squeeze shoulder blades together and open your chest',
  posture_lateral_tilt:           'Level your body — you are leaning to one side of the chair',
  pushup_hip_pike:        'Lower your hips — keep a straight line from shoulders to heels',
  pushup_knees_bent:      'Straighten your legs — keep knees off the floor',
  side_bend_forward_lean: 'Bend sideways, not forward — keep your chest facing ahead',
  side_bend_arm_drift:    'Keep the dumbbell close — let it slide straight down your leg',
  side_bend_over_bend:    'Control the range — don’t collapse too far to the side',
  row_too_upright:        'Stay hinged — don’t stand up to lift the weight',
  row_torso_too_low:      'Raise your chest slightly — torso about 45° to the floor, back flat',
  row_torso_swing:        'Keep your torso still — pull with your back, not momentum',
}

export const BADGE_CONDITIONS = {
  first_session:   { total_sessions: 1 },
  perfect_form:    { session_accuracy_above: 95 },
  ten_sessions:    { total_sessions: 10 },
  no_knee_valgus:  { valgus_free_squats: 50 },
  streak_master:   { perfect_streak: 7 },
  form_master:     { sessions_above_85: 7 },
}

/** Training days (2026-12-09): the user ticks their workout days from the 7 weekdays (0 = Sun … 6 = Sat); the rest
 *  are rest days. 1–6 days: at least one rest day a week. Saved as profile.workout_plan.training_days (no migration),
 *  days_per_week = how many. Users without a choice keep the old fixed days for their count (DEFAULT_DAYS). */
export const TRAINING_DAYS = {
  MIN: 1,
  MAX: 6,
  DEFAULT_DAYS: { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6] },
}

export const ONBOARDING_STEPS = {
  NOT_STARTED:       'not_started',
  PROFILE_DONE:      'profile_done',
  MODE_DONE:         'mode_done',
  PREFERENCES_DONE:  'preferences_done',
  PLAN_DONE:         'plan_done',
  COMPLETED:         'completed',
}

export const LEVEL_TITLES = {
  1:   'Beginner',
  5:   'Fitness Starter',
  10:  'Active Trainer',
  15:  'Form Builder',
  20:  'Fitness Enthusiast',
  30:  'Performance Athlete',
  50:  'Elite Performer',
  75:  'Master Trainer',
  100: 'MotionForge Legend',
}

/** Sent with every session record (lets the backend tell app versions apart). */
export const APP_VERSION = '0.4.0'

/** Session saving + analytics caching (services/sessionService.js, store/analyticsStore.js). */
export const SYNC = {
  OUTBOX_KEY: 'mf_session_outbox',     // + ':<user id>' — records waiting to reach the backend
  LAST_RECORD_KEY: 'mf_last_record',   // the record the summary page shows after End Workout
  ANALYTICS_TTL_MS: 60_000,            // cache per endpoint + params
  RETRY_BASE_MS: 5_000,                // backoff while online but the save keeps failing
  SAVE_TIMEOUT_MS: 60_000,             // POST /sessions/complete — idempotent, so waiting is safe (a
                                       // timeout on the slow DB link left a saved session "syncing")
  SLOW_TIMEOUT_MS: 30_000,             // multi-query reads/actions (meal plan, weekly review, Coach, Journey,
                                       // targets, body check): ~17 Supabase round trips ≈ 7-11 s from a local
                                       // backend, past the 10 s default → a false "needs a connection"
  SUMMARY_FLUSH_MS: 5_000,
  END_GRACE_MS: 2_000,                 // a REJECTED attempt that ended this close to End isn't an
                                       // attempt (reaching for the End button, stepping out)             // a summary showing a pending record online nudges the outbox
}

/**
 * SESSION_SCORING — session score + outcome (utils/sessionScoring.js — used by the live page AND the summary).
 *   Overall Form Score = mean rep score over ALL attempts (rejected count; a rep rejected as a
 *   different movement scores 0). No attempts → null ("No score"), never 100 or 0.
 *   Wrong-exercise time above MISMATCH_CAP_SHARE of active time caps the score at
 *   100 × (1 − share).
 */
export const SESSION_SCORING = {
  MIN_ACTIVE_S: 20,               // shorter → 'too_short'
  MISMATCH_CAP_SHARE: 0.25,       // wrong-exercise share of active time that starts capping the score
  WRONG_EXERCISE_SHARE: 0.5,      // + 0 valid reps → 'wrong_exercise'
  REJECTED_REP_MAX: 50,           // a rep that wasn't counted scores at most this (different_movement: 0)
  LOW_SCORE: 60,                  // 'completed' below this → "keep practising" summary (still counts)
  CELEBRATE_SCORE: 75,            // 'completed' at/above this → trophy + celebration
  STILL_MOVING_SHARE: 0.25,       // no attempts and moving less than this share of the time → 'no_movement'
  OUT_OF_FRAME_SHARE: 0.5,        // body missing more than this share of the session → 'no_movement'
}

/** Display names for error / check keys (left/right merged) — summary and analytics. */
export const ERROR_LABELS = {
  range: 'Partial range', partial_range: 'Partial range', knee_valgus: 'Knees caving in',
  arm_down: 'Arm lowered (not a press)', lying_back: 'Lying back', trunk_hinge: 'Bent over',   // E2E 2026-12-06
  forward_lean: 'Forward lean', forward_lean_abs: 'Forward lean', back_moved: 'Back moved',
  heel_lift: 'Heels lifting', knee_asymmetry: 'Uneven knees', hip_sag: 'Hip sag', hip_pike: 'Hips piking',
  head_drop: 'Head drop', elbow_flare: 'Elbow flare', elbows_in: 'Elbows caving in', elbow_drift: 'Elbow drift', upper_arm_swing: 'Upper arm swing',
  body_swing: 'Body swing', shrug: 'Shrugging', hips_moving: 'Hips moving', knees_moving: 'Knees moving',
  knees_down: 'Knees down', knees_extending: 'Knees straightening', elbows_bent: 'Arms bending',
  bar_drift: 'Weight drifting forward', too_upright: 'Torso too upright', too_low: 'Torso too low',
  torso_swing: 'Torso swinging', forearm_path: 'Forearm path', elbow_wide: 'Elbows too wide',
  arm_drift: 'Arm drifting out', over_bend: 'Bending too far', twist: 'Twisting', facing: 'Not facing the camera',
  exercise_mismatch: 'Different exercise',
}

/** Notification settings (users.notifications_settings) — defaults when a key was never saved. */
export const NOTIFICATION_DEFAULTS = {
  daily_reminder: true, reminder_time: '07:00', rest_day_reminder: false,
  badge_unlocked: true, level_up: true, challenge_completed: true, weekly_summary: true,
  email_weekly_report: true, email_monthly_summary: false, email_tips: false,
}

// Passwords: bcrypt on the backend hashes at most 72 BYTES (UTF-8) — longer is refused (422).
export const PASSWORD_RULES = {
  MIN_LENGTH: 8,          // E2E 2026-12-06: was 6 ("123456" was accepted); same as backend auth/schemas.py PASSWORD_MIN
  MAX_BYTES: 72,
  TOO_LONG: 'Password is too long: use at most 72 bytes (72 plain letters, digits or symbols; accented letters and emoji count as more)',
}

/**
 * INJURY_RISK_REPORT — the Injury Risk PAGE (utils/injuryRiskReport.js): a read-only summary of
 * the faults in the user's SAVED sessions. Separate from INJURY above (the live, per-session
 * score the workout engine saves) — nothing here changes how a workout is judged.
 *   Each saved rep's faults = its error keys (left/right merged) + its rejection reason.
 *   A region's share = reps with a fault in that region / rep attempts (different-movement
 *   attempts left out: they weren't the exercise). Level from that share; overall = worst region.
 */
export const INJURY_RISK_REPORT = {
  WINDOW_DAYS: 14,            // sessions from the last 14 days
  TREND_DAYS: 7,              // trend = last 7 days vs the 7 before
  MIN_ACTIVE_S: 20,           // shorter sessions are skipped
  MAX_SESSIONS: 60,           // at most this many sessions are read
  MEDIUM_SHARE: 0.10,         // ≥ 10 % of reps with a fault in the region → Medium
  HIGH_SHARE: 0.25,           // ≥ 25 % → High
  MIN_FAULT_REPS: 2,          // fewer faulty reps than this stays Low (one bad rep isn't a pattern)
  TREND_DELTA: 0.05,          // share change (5 points) that counts as better / worse
  REGIONS: ['knee', 'spine', 'shoulder'],
  REGION_LABELS: { knee: 'Knee', spine: 'Spine / Back', shoulder: 'Shoulder / Elbow' },
  // body-figure colours: the AR overlay's joint-state colours (skeletonRenderer ok / warn / off)
  LEVEL_COLORS: { Low: '#C8FF1A', Medium: '#F59E0B', High: '#FF4D4D' },
  // stored error / rejection key (suffix _left / _right / _body removed) → region.
  // Keys not listed (partial_range, range, different_movement, exercise_mismatch, too_fast,
  // too_slow, travel_*, facing, knees_down, knees_moving, legs_moved, forbidden patterns…)
  // have no injury meaning.
  REGION_OF_KEY: {
    knee_valgus: 'knee', heel_lift: 'knee', heels_lifted: 'knee', knee_asymmetry: 'knee', asymmetry: 'knee',
    forward_lean: 'spine', forward_lean_abs: 'spine', back_moved: 'spine', too_upright: 'spine', too_low: 'spine',
    torso_swing: 'spine', body_swing: 'spine', hips_moving: 'spine', hip_sag: 'spine', hip_pike: 'spine',
    head_drop: 'spine', over_bend: 'spine', twist: 'spine', rotated: 'spine',
    back_arch: 'spine',
    elbow_flare: 'shoulder', elbow_drift: 'shoulder', upper_arm_swing: 'shoulder', arm_swing: 'shoulder', elbows_in: 'shoulder',
    shrug: 'shoulder', elbow_wide: 'shoulder', forearm_path: 'shoulder', arm_path: 'shoulder', arm_drift: 'shoulder',
  },
  // plain words for rejection reasons that ERROR_LABELS doesn't name
  EXTRA_LABELS: {
    heels_lifted: 'Heels lifting', asymmetry: 'Uneven knees', arm_swing: 'Arm swinging', arm_path: 'Elbow / forearm path',
    rotated: 'Twisting', heel_lift: 'Heels lifting',
  },
}

// ── Nutrition (calorie) module ─────────────────────────────────────────────────────────────
// Photo → detect → name → portion → nutrition, all in the browser (photos never leave it).
// Numbers come from ml-pipeline/food (reports/phase3_report.md); the module is behind FEATURES.nutrition.
export const NUTRITION = {
  // region merge (utils/nutrition/regionMerge.js): the detector sometimes splits one dish in two
  MERGE: {
    TOUCH_CELLS: 1,           // masks within 1 mask cell (4 px at 640) count as touching
    TOUCH_BOX_PX: 4,          // same, for regions without a mask (boxes, 640-px space)
    DUPLICATE_OVERLAP: 0.7,   // ≥ 70 % of the smaller mask inside the other = the same object detected twice
    SAME_DISH_CONTACT: 0.2,   // same dish: ≥ 20 % of the smaller region's edge touches the other (a shared border)
    SAME_DISH_MIN_AREA: 0.05, // …and the larger region covers ≥ 5 % of the frame (small touching pieces stay separate)
    GROUP_OVERLAP: 0.5,       // different dish, same group: merge only if ≥ 50 % of the smaller mask overlaps
  },
  // food detector (YOLOv8n-seg ONNX, Phase 3): same settings as its evaluation
  DETECTOR: {
    VERSION: 'yolov8n-seg stageB 2026-11-25',
    INPUT: 640,               // square letterbox, pad value 114
    MASK_GRID: 160,           // prototype mask resolution (4 px per cell at 640)
    CONF: 0.25,
    IOU: 0.7,                 // NMS, per class (Ultralytics predict default)
    MASK_THRESHOLD: 0.5,
    CLASSES: ['food', 'reference'],
  },
  // dish classifier: WebGPU → SigLIP 4-bit, otherwise CLIP 4-bit (decision 2026-11-25)
  CLASSIFIER: {
    // files + hosts + SHA-256: utils/nutrition/modelManifest.json
    WEBGPU: { encoder: 'siglip', device: 'webgpu', version: 'siglip-b16-q4 + classifier 2026-11-23' },
    WASM: { encoder: 'clip', device: 'wasm', version: 'clip-b32-q4 + classifier 2026-11-23' },
    DTYPE: 'q4',
    CHOICE_KEY: 'mf_food_model',          // remembered choice (localStorage), so later loads use the same model
    LOW_CONFIDENCE: 0.5,                  // top-1 below this → the top-3 choice is opened for the user
  },
  // onnxruntime-web threads (hooks/foodModels.js + hooks/ortThreadProbe.js). Design choices, not measured limits:
  ORT: {
    MAX_THREADS: 4,                       // ORT's own default cap
    PROBE_TIMEOUT_MS: 20000,              // threaded start in a throwaway worker; no answer by then → 1 thread
    FAIL_KEY: 'mf_ort_threads_failed',    // + ':<ort version>' (localStorage): threads failed here, skip the probe
  },
  // plate as the ruler (utils/nutrition/plateDetect.js); thresholds set on the Nutrition5k TRAIN split
  PLATE: {
    WORK_PX: 320,             // long side of the greyscale copy the plate is searched on
    RAYS: 72,
    MARGIN_PX: 3,             // start looking this far beyond the food
    EDGE_MIN: 40,             // weakest radial Sobel response accepted as a rim point
    MIN_POINTS: 12,
    RANSAC_ITERS: 400,
    INLIER_FRAC: 0.06,        // a rim point within 6 % of the radius
    MIN_INLIER_SHARE: 0.4,    // of the rays that found an edge
    MIN_COVERAGE: 0.5,        // rim points spread over ≥ half the circle (a plate may be cut by the frame)
    MIN_FOOD_INSIDE: 0.9,
    MIN_PLATE_TO_FOOD: 1.25,  // plate area ≥ 1.25 × food area (else the "ring" is the food's own outline)
    MIN_RADIUS_FRAC: 0.12,    // of the short side
    MAX_RADIUS_FRAC: 1.2,     // of the long side
    MIN_AXIS_RATIO: 0.4,      // b / a: flatter than this is not a plate seen from a normal angle
    MIN_FOOD_PX: 30,
    DEFAULT_CM: 26,
    REGION: {
      SEED_PX: 5,             // seed band: 2–5 px outside the food
      TOL: 28,                // brightness within ±28 of the band's median
      GRAD_MAX: 60,           // no strong edge (blurred Sobel magnitude)
      MIN_SEED_SHARE: 0.35,   // at least this share of the band must look like plate
      MAX_FRAME_SHARE: 0.85,  // a "plate" covering more of the frame leaked into the table
      MAX_BORDER_SHARE: 0.25, // ≤ 25 % of its outline on the frame edge (a plate may be cut by the frame)
      ROUND_DEV: 0.04,        // 90th-percentile deviation from the fitted ellipse: ≤ 4 % = round
    },
  },
  // look-alike dishes: when the classifier's top two are such a pair and close, the user is asked (one tap)
  // instead of the app silently picking one. 0.40 = the runner-up still has a real share; on the desi test
  // this asks about 3 of the 5 biryani regions SigLIP calls "pulao" (reports/phase4b_report.md)
  ASK_PAIRS: [{ classes: ['chicken_biryani', 'pulao'], label: 'Biryani or Pulao?', margin: 0.40 }],
  SIZE_FACTORS: { small: 0.7, normal: 1.0, large: 1.4 },
  OIL_LEVELS: ['less', 'normal', 'more'],
  KCAL_PER_G_FAT: 9,
  MAX_ITEMS: 30,
  OUTBOX_KEY: 'mf_meal_outbox',           // + ':<user id>'
  FEEDBACK_OUTBOX_KEY: 'mf_food_feedback_outbox',
  MODEL_CACHE: 'food-models-verified-v1', // Cache API: model files that passed their SHA-256 check (hooks/foodModels.js)
}

// ── Rep speed (utils/repSpeed.js) — NOT an engine threshold: describes valid reps after the engine counted them ──
// A rep's time = rep.extra.time_ms (utils/repTiming.js, 2026-12-08): from the turnaround at the start pose to the next
//   one, real frame timestamps, pauses at the start pose left out. Older records: the engine's duration_ms (leaving the
//   start band → back to it, which cut off the part of the rep inside the band).
// Target 2–4 s a rep for EVERY exercise: ACSM 2009 position stand ("Progression models in resistance training for
//   healthy adults"), "moderate" velocity ≈ 1–2 s lifting + 1–2 s lowering, recommended for novice and intermediate
//   lifters. The guideline gives one range for all strength exercises, not one per exercise.
//   Under 2 s = Fast, 2–4 s = Controlled (on target), over 4 s = Slow (slower isn't wrong: never a warning).
//   For reference, the good-form reps in the exercise dataset were quicker (median 0.8–1.1 s per exercise when the
//   app ran the clips: docs/testing/results/part-d/da/raw), so "Fast" here is about control, not about form.
export const REP_SPEED = {
  TARGET_MIN_MS: 2000,
  TARGET_MAX_MS: 4000,
  // the exercises that get speed feedback: every selectable exercise with reps (posture analysis has none)
  // (row hidden and shoulder press added 2026-12-05: like the other hidden exercises the row gets no speed feedback)
  EXERCISES: ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_shoulder_press', 'dumbbell_side_bend'],
  LAST_FAST_RUN: 2,            // DESIGN CHOICE: "slow down" once the last 2 valid reps were both Fast
}

/**
 * WEIGHT_LOG — weekly report weigh-ins (2026-12-09). Everyone can log (Dashboard card; Journey for Workout + Nutrition).
 * One value per day (a second save replaces it). Reminder on WEIGH_IN_DAYS mornings (before MORNING_END_HOUR, the
 * user's clock), hidden once that day is logged. A value more than CONFIRM_JUMP_KG from the last log asks "Is this
 * right?" first (page only; the API and the database keep 25–350 kg). The coach judges the 7-day average.
 */
export const WEIGHT_LOG = {
  MIN_KG: 25,
  MAX_KG: 350,
  CONFIRM_JUMP_KG: 2,
  WEIGH_IN_DAYS: [1, 3, 5],      // Mon · Wed · Fri (0 = Sun)
  MORNING_END_HOUR: 12,
  LOOKBACK_DAYS: 60,
}
