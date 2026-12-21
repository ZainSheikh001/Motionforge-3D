/**
 * Movement specs: what must move, how far, what must stay still for the whole rep, and
 * what must not happen at all, for every selectable exercise. Judged every frame by
 * movementValidator.js.
 *
 * Every band is derived from good-form footage replayed through this app's own
 * calculateAllAngles() (ml-pipeline/fitness7/derive_specs.py → spec_bands.json):
 *   movers       start/end thresholds from the 5th–95th pct of good reps' start / working-end
 *   stabilizers  limit = 97th pct of the largest drift from the rep-start value on good
 *                reps (delta) or the 2nd / 98th pct of the absolute value (min / max), then
 *                checked per rep with the validator's own rules (calibrate_stabilizers.mjs)
 *                and widened where more than ~2% of good reps would fail
 * Data: fitness7 dataset (squat, curl, push-up, side bend, row; 26 subjects, 3 views) and
 * the original Kaggle frame sequences (deadlift, hip thrust). Where a check reuses a
 * threshold validated earlier, it reads it from THRESHOLDS in constants.js.
 *
 * Note: several intuitive limits are far tighter than real good-form movement measures —
 * e.g. upper-arm flexion during a good curl drifts up to ~42° (97th pct), not 25°; the
 * wrist on a good row travels ~0.5 torso lengths horizontally (the hand moves back with
 * the elbow), so the row checks forearm verticality instead.
 *
 * Shapes
 *   sides     'body' — one rep stream; 'per_arm' — left and right judged independently
 *   mover     { field ({s} = left/right), direction 'decrease'|'increase', start, end,
 *               minRom, abs } — at start when past `start`, rep reaches its working end
 *               when past `end`
 *   travel    extra joints that must also travel each rep: { field, mode, value, views, reason, cue }
 *             mode 'decrease' | 'increase' = change from the rep-start value
 *   stabilizers [{ id, field, mode, limit, absMax, absMin, when, views, needs, skipIf(angles), label, cue, joints, safety, weight, reason }]
 *             absMax / absMin — absolute band for baseline-relative checks (good-rep @max p98 /
 *             @min p2): judged on every frame, start pose included, and a start pose outside
 *             it is not adopted as the baseline
 *             (skipped — never judged, never green — when its joints / `needs` are hidden;
 *             left/right pairs need one visible side)
 *             mode 'delta' |x−base| ≤ limit · 'rise' x−base ≤ limit · 'drop' base−x ≤ limit
 *                  'max' x ≤ limit · 'min' x ≥ limit
 *             when 'rep' (default) / 'pose' — absolute parts every frame in the exercise,
 *                  relative parts inside a rep · 'bottom' (working half of the rep only)
 *             rejectWhen 'bottom' — live every frame, but only the working half counts toward rejecting the rep
 *             severe    { value | byView, share } — second tier: beyond this (good-rep p99, per
 *                       view) for ≥ share of the rep rejects it even when the check is advisory
 *   signature [{ field, minRange }] — the joints that define the movement must travel at least
 *             minRange (°) within MISMATCH.SIGNATURE_MS while the user is moving; otherwise that
 *             time is misfit evidence for the wrong-exercise detector ('{s}' = the more mobile
 *             arm). Values: good-form 2-s windows while moving, p3 (video dataset / Kaggle)
 *   forbidden [{ …, evidenceOnly, corroborate }] evidenceOnly — feeds the wrong-exercise detector,
 *             never rejects a rep; corroborate — counts only when the classifier names that exercise on
 *             ≥ CORROBORATE_SHARE of the rep (before it loads: that spec accepted a rep in the window)
 *             advisory  cue + accuracy; rejects only when off for ≥ ADVISORY_REJECT_SHARE of the rep
 *                       (a different movement, not a form slip): the check doesn't separate good
 *                       from bad form in the data (video-level AUC < 0.6, train_form_rules.py)
 *   travel    { field, mode 'decrease' | 'increase' (change from the start pose, ≥ value) |
 *             'reach_below' (absolute: the rep must get ≤ value; byView per camera view), reason, cue }
 *   rangeCue  "go further" text, shown at the turnaround of a short rep
 *   forbidden [{ id, test(angles, ctx), views, cue, joints, reason }] — patterns that mean a
 *             different movement; fire after ERROR_PERSIST_MS
 *   views     camera views it can be judged from; others show `viewHint` and pause
 *   postureEnvelope { incline: [lo, hi], chestUp: [lo, hi] } — torso orientation range of
 *             good-form reps; outside it while moving is wrong-exercise evidence
 *   mismatchViews  views where motion-pattern evidence may raise "wrong exercise"
 *             (default: all); elsewhere only forbidden patterns do, and `viewTip` is shown
 *   required  landmark indices that must be visible (per side for per_arm)
 */
import { THRESHOLDS } from './constants'

const ARM = { left: [11, 13, 15], right: [12, 14, 16] }
const TORSO = [11, 12, 23, 24]
const LEGS = [23, 24, 25, 26, 27, 28]
const ALL_VIEWS = ['front', 'diagonal', 'side']

const PU = THRESHOLDS.PUSHUP_FORM
const SB = THRESHOLDS.DUMBBELL_SIDE_BEND
const ROW = THRESHOLDS.DUMBBELL_BENT_OVER_ROW

/** Posture gates (legInclineDeg = hip → ankle line from vertical): rows are done standing
 *  (real rows ≤ 30° at p99, ≤ 41° p99.5), push-ups prone (≥ 46° at p1 in the dataset). */
const ROW_MAX_LEG_INCLINE = 45
const PUSHUP_MIN_LEG_INCLINE = 45

export const MOVEMENT_SPECS = {
  squat: {
    label: 'Squat',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.12,
    // trunk incline / chest-facing range of good AND bad-form reps (p0.5–p99.5 + 5°) — it
    // separates exercises, form faults inside it are the stabilizers' job. Outside it while
    // moving = a different movement, even when the validator itself is paused
    // + legs (hip → ankle) within 55° of vertical: squats stay ≤ 42° (p99.5, good + bad), a
    //   push-up's legs are near horizontal (median 83°) — works while legs read as hidden
    postureEnvelope: { incline: [0, 97], chestUp: [76, 170], legIncline: [0, 55] },
    sides: 'body',
    views: ALL_VIEWS,
    required: { body: [...TORSO, ...LEGS] },
    // knee start: @max p5 152 · working end: @end p98 105; good real reps bottoming at
    // 105–108° were being rejected as partial → 110
    rangeCue: 'Go deeper — sit your hips down further',
    // a squat moves knees AND hips: squats (good + bad form — shallow ones are still squats)
    // travel ≥ 13.8° / 18.9° per 2-s moving window (p0.5; 0.4–0.9% of genuine windows below by
    // view); curls / side bends / push-ups / rows fall below in 99 / 74 / 73 / 21% of theirs.
    // (p1 — 25° / 25° — caught more switches but alerted on shallow bad-form goblet squats.)
    signature: [{ field: 'avgKneeAngle', minRange: 14 }, { field: 'avgHipAngle', minRange: 19 }],
    // …and a missed signature triggers on its own (SIGNATURE_TRIGGER_MS) — squat only: for rows
    // it raised false alerts on front-view videos, where it stays plain misfit evidence
    signatureTrigger: true,
    mover: { field: 'avgKneeAngle', direction: 'decrease', start: 145, end: 110, minRom: 40 },
    // rep ATTEMPT gate (second half of the rep): the hips flex with the knees — a knee-only bend
    // isn't an attempt. Real reps (good + bad form, every view) drop the hip ≥ 7° (bad p1)
    attemptGate: { all: false, frames: 3, when: [{ field: 'avgHipAngle', rel: 'decrease', min: 5 }] },
    // hips sink with the knees: hip drop from start, good-rep dev p5 62°
    // + absolute hip depth — the video dataset's main bad-form squat fault (train_form_rules.py:
    //   video AUC 0.65; good reps 3.4% / bad 21.6% flagged at the good-rep p97). Front-on the hip
    //   angle reads higher at the same depth → per view, good-rep avgHipAngle@min p97:
    //   front 114 · side 102 · diagonal 95 (unknown view → 114)
    travel: [
      { field: 'avgHipAngle', mode: 'decrease', value: 40, reason: 'partial_range', cue: 'Sit your hips down with your knees' },
      { field: 'avgHipAngle', mode: 'reach_below', value: 114, byView: { front: 114, side: 102, diagonal: 95 }, reason: 'partial_range', cue: 'Sit your hips down lower' },
    ],
    // knee_valgus repOnlyViews ['front']: front-on it is judged only during descent / bottom /
    // ascent — never cued or recorded in the standing start position between reps (2 of the 3
    // cues in the 15 Oct session, and half of the good-form front-view cues, fired there)
    // advisory: valgus / forward lean / heel lift / asymmetry don't separate good from bad
    // squats in the video dataset (video AUC 0.47–0.53) — live cues, but they don't reject reps
    stabilizers: [
      // trunk incline at depth @max p97 71° (advisory tier: red joint + cue + lower score).
      // Severe tier: per-rep max trunk incline p99 of good squats per view (video dataset,
      // reps_squat.csv): front 78.5 · side 60.1 → 71 (never below the advisory limit) · diagonal
      // 108.8 (trunk incline reads high diagonally) — rejects the rep when past it for ≥ 30% of it
      { id: 'forward_lean', field: 'trunkInclineDeg', mode: 'max', limit: 71, advisory: true,
        severe: { value: 79, byView: { front: 79, side: 71, diagonal: 109 }, share: 0.3 }, when: 'rep', label: 'Chest up', cue: 'Keep your chest up — too much forward lean', joints: TORSO, safety: true, weight: 25, reason: 'back_moved' },
      // knees caving in: knee separation / ankle separation drops from standing. Front view
      // only. Good squats drop ≤ 0.13 (per-rep p99), bad squats reach 0.23 at p97. (A
      // per-knee inward offset read one knee in / one out whenever the user turned slightly.)
      // severe tier: knee/ankle width drop from the rep's start, good-rep p99 front view 0.130
      // (video dataset; front view only, like the check) for ≥ 30% of the rep → rejected. The
      // advisory tier fires on any frame past 0.13; the severe tier needs it held.
      { id: 'knee_valgus', field: 'kneeAnkleWidthRatio', mode: 'drop', limit: 0.13, advisory: true, repOnlyViews: ['front'],
        severe: { value: 0.13, share: 0.3 }, absMin: 0.6, rejectWhen: 'bottom', views: ['front'], label: 'Knees tracking out', cue: 'Push your knees out over your toes', joints: [25, 26, 27, 28], safety: true, weight: 20, reason: 'knee_valgus' },
      // left/right knee difference: per-rep p99 on good squats 53° (occlusion noise side-on)
      { id: 'knee_asymmetry', field: 'kneeDiffDeg', mode: 'max', limit: 53, advisory: true, when: 'rep', label: 'Even on both legs', cue: 'Bend both knees evenly', joints: [25, 26], weight: 10, reason: 'asymmetry' },
      // heel lift drift @dev p97 0.21 torso lengths
      { id: 'heel_lift_left', field: 'leftHeelLift', mode: 'rise', limit: 0.21, advisory: true, absMax: 0.32, when: 'rep', label: 'Heels down', cue: 'Keep your heels on the floor', joints: [27, 29, 31], weight: 10, reason: 'heels_lifted' },
      { id: 'heel_lift_right', field: 'rightHeelLift', mode: 'rise', limit: 0.21, advisory: true, absMax: 0.32, when: 'rep', label: 'Heels down', cue: 'Keep your heels on the floor', joints: [28, 30, 32], weight: 10, reason: 'heels_lifted' },
    ],
    // Arms aren't constrained: good squats in the data hold the arms in many positions
    // (elbow drift up to ~100°), so arm motion can't separate squat from curl.
    forbidden: [
      // sideways lean, front view only (good reps ≤ ~8° facing the camera, p99; side-on the
      // depth axis makes it read up to ~22°)
      { id: 'side_lean', views: ['front'], test: (a) => a.trunkSideBendDeg > 15, cue: 'You’re bending sideways — that’s not a squat', joints: TORSO, reason: 'different_movement' },
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a squat', joints: TORSO, reason: 'different_movement' },
      { id: 'hinge_not_squat', test: (a, c) => c.inRep && c.progress > 0.5 && a.avgKneeAngle > 150 && a.trunkInclineDeg > 55, cue: 'Knees stay straight — that’s a hinge, not a squat', joints: [25, 26, 23, 24], reason: 'different_movement' },
      { id: 'horizontal_body', test: (a) => a.trunkInclineDeg > 75 && a.avgKneeAngle > 150, cue: 'Stand up — squats are done standing', joints: TORSO, reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },

  deadlift: {
    label: 'Deadlift',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.12,
    sides: 'body',
    views: ALL_VIEWS,
    required: { body: [...TORSO, 25, 26, 13, 14] },
    // hip start: @max p5 139 · end @end p97 113 (Kaggle frame sequences, 171 good reps)
    rangeCue: 'Hinge further — push your hips back',
    // the hips hinge: good deadlifts (Kaggle) travel ≥ 10.8° per 2-s moving window (p3)
    signature: [{ field: 'avgHipAngle', minRange: 10 }],
    mover: { field: 'avgHipAngle', direction: 'decrease', start: 140, end: 112, minRom: 35 },
    // the hinge comes from the trunk: incline change @dev p5 21°
    travel: [{ field: 'trunkInclineDeg', mode: 'increase', value: 20, reason: 'partial_range', cue: 'Hinge further — push your hips back' }],
    stabilizers: [
      // arms hang straight; elbow @min median 138°, noisy side-on with a bar → loose
      { id: 'elbows_bent', field: 'minElbowAngle', mode: 'min', limit: 92, when: 'rep', label: 'Arms straight', cue: 'Keep your arms straight — don’t pull with the arms', joints: [13, 14], weight: 15, reason: 'arms_bent' },
      // bar close to the legs: wrist-to-thigh @max p97 ~1.75 torso lengths (loose data)
      { id: 'bar_drift', field: 'maxWristThighDist', mode: 'max', limit: 1.75, when: 'rep', label: 'Weight close to legs', cue: 'Keep the weight close to your legs', joints: [15, 16], weight: 10, reason: 'bar_drift' },
    ],
    forbidden: [
      // sideways lean, front view only (good reps ≤ ~8° facing the camera, p99; side-on the
      // depth axis makes it read up to ~22°)
      { id: 'side_lean', views: ['front'], test: (a) => a.trunkSideBendDeg > 15, cue: 'You’re bending sideways — that’s not a deadlift', joints: TORSO, reason: 'different_movement' },
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a deadlift', joints: TORSO, reason: 'different_movement' },
      // elbows curling the weight with the trunk upright → curl / row
      { id: 'arms_working', test: (a) => a.minElbowAngle != null && a.minElbowAngle < 90 && a.trunkInclineDeg < 30, cue: 'Arms are curling — that’s not a deadlift', joints: [13, 14], reason: 'different_movement' },
      // squat-shaped bottom (deep knees with an upright trunk): knee < 80° and trunk incline
      // < 40° at the bottom fits 37% of real good squat reps but 3.8% of deadlift clips — so it's
      // evidence for the wrong-exercise detector only (and only when the classifier also sees a
      // squat in that rep — some Kaggle deadlifts bottom out like this), never a rep rejection
      { id: 'squat_bottom', evidenceOnly: true, corroborate: 'squat', test: (a, c) => c.inRep && c.progress > 0.8 && a.avgKneeAngle < 80 && a.trunkInclineDeg < 40, cue: 'Knees forward, chest up — that’s a squat, not a hinge', joints: [25, 26, 23, 24], reason: 'different_movement' },
      { id: 'deep_knee_bend', test: (a, c) => c.inRep && a.avgKneeAngle < 60, cue: 'Knees bending too much — that’s a squat', joints: [25, 26], reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 12000 },
  },

  dumbbell_bicep_curl: {
    label: 'Bicep Curl',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.25,
    // trunk incline / chest-facing range of good AND bad-form reps (p0.5–p99.5 + 5°) — it
    // separates exercises, form faults inside it are the stabilizers' job. Outside it while
    // moving = a different movement, even when the validator itself is paused
    postureEnvelope: { incline: [0, 33], chestUp: [78, 122] },
    sides: 'per_arm',
    views: ALL_VIEWS,
    required: { left: [...ARM.left, 23], right: [...ARM.right, 24], body: TORSO },
    // elbow start: @max p5 147 · end: @end p97 111 (front-on peaks read ~80–110°)
    rangeCue: 'Curl all the way up',
    mover: { field: '{s}ElbowAngle', direction: 'decrease', start: 140, end: 112, minRom: 35 },
    // personal range: a valid rep also covers ≥ 70% of the user's usual range (median of their
    // full reps; dataset median full-rep range per view until 3 exist). Good-form dataset
    // false rejections at 0.7: 4.0% (half reps that reach the end band are now partial)
    personalRange: { fraction: 0.7, defaultRom: { front: 76, side: 76, diagonal: 86 } },
    // attempt gate: the upper arm stays roughly still all through the second half (real reps:
    // |change| ≤ 52°, bad-form p99; good p99 40°) — reaching / raising the arm isn't a curl.
    // (A hand-to-face moves it ~34°: indistinguishable from a curl by angles alone.)
    attemptGate: { all: true, when: [{ field: '{s}ShoulderFlexionDeg', rel: 'delta', max: 60 }] },
    // only range separates good from bad curls in the video dataset (partial range video AUC
    // 0.68); every stabilizer below is advisory (video AUC 0.49–0.57): live cue, no rejection
    stabilizers: [
      // upper arm swinging forward: flexion drift @dev p97 42°
      { id: 'upper_arm_swing', field: '{s}ShoulderFlexionDeg', mode: 'delta', limit: 42, advisory: true, absMax: 50, label: 'Upper arm still', cue: 'Keep your upper arm still — don’t swing it forward', joints: (s) => ARM[s].slice(0, 2), weight: 20, reason: 'arm_swing' },
      // elbow flaring out: abduction drift @dev p97 37°
      { id: 'elbow_flare', field: '{s}ShoulderAbductionDeg', mode: 'delta', limit: 37, advisory: true, absMax: 42, label: 'Elbows tucked', cue: 'Keep your elbows tucked to your sides', joints: (s) => ARM[s].slice(0, 2), weight: 15, reason: 'arm_swing' },
      // elbow leaving the torso: @dev p97 0.24 torso lengths
      { id: 'elbow_drift', field: '{s}ElbowTorsoDist', mode: 'delta', limit: 0.24, advisory: true, absMax: 0.38, label: 'Elbows pinned', cue: 'Pin your elbows to your sides', joints: (s) => [ARM[s][1]], weight: 15, reason: 'arm_swing' },
      // body swing: forward/back trunk lean drift @dev p97 14°
      { id: 'body_swing', field: 'trunkSagittalDeg', mode: 'delta', limit: 14, advisory: true, absMax: 28, label: 'No body swing', cue: 'Don’t swing your body — keep your torso still', joints: TORSO, safety: true, weight: 20, reason: 'body_swing' },
      // shrug: ear-to-shoulder gap drop @dev p97 0.12
      { id: 'shrug', field: '{s}ShoulderElevation', mode: 'drop', limit: 0.12, advisory: true, absMin: 0.19, label: 'Shoulders down', cue: 'Keep your shoulders down — don’t shrug', joints: (s) => [ARM[s][0], 0], weight: 10, reason: 'shrug' },
      // hips / knees still: @dev p97 14° / 13°
      { id: 'hips_moving', field: 'avgHipAngle', mode: 'delta', limit: 14, advisory: true, absMin: 150, label: 'Hips still', cue: 'Keep your hips still', joints: [23, 24], weight: 10, reason: 'body_swing' },
      { id: 'knees_moving', field: 'avgKneeAngle', mode: 'delta', limit: 13, advisory: true, absMin: 136, label: 'Legs still', cue: 'Keep your legs still', joints: [25, 26], weight: 10, reason: 'body_swing' },
    ],
    forbidden: [
      // sideways lean, front view only; curls get 20° (15° fired on 11 good-form curl reps)
      { id: 'side_lean', views: ['front'], test: (a) => a.trunkSideBendDeg > 20, cue: 'You’re bending sideways — that’s not a curl', joints: TORSO, reason: 'different_movement' },
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a curl', joints: TORSO, reason: 'different_movement' },
      // good curls never exceed ~49° flexion / ~39° abduction (@max p98)
      { id: 'arm_raise', test: (a, c) => (a[`${c.side}ShoulderFlexionDeg`] ?? 0) > 60 || (a[`${c.side}ShoulderAbductionDeg`] ?? 0) > 60, cue: 'Your arm is lifting — that’s a raise, not a curl', joints: (s) => ARM[s], reason: 'different_movement' },
      { id: 'trunk_hinge', test: (a) => a.trunkInclineDeg > 35, cue: 'Stand upright — curls aren’t done bent over', joints: TORSO, reason: 'different_movement' },
      { id: 'knee_bend', test: (a) => a.avgKneeAngle < 120, cue: 'Your knees are bending — keep standing tall', joints: [25, 26], reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },

  hip_thrust: {
    label: 'Hip Thrust',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.12,
    sides: 'body',
    views: ['side', 'diagonal', 'front'],
    required: { body: [...TORSO, 25, 26, 27, 28] },
    // hip start: @min p95 122 · top: @end p5 135, median 153 (Kaggle sequences, 106 reps)
    rangeCue: 'Drive your hips higher at the top',
    mover: { field: 'avgHipAngle', direction: 'increase', start: 125, end: 140, minRom: 25 },
    stabilizers: [
      // knees stay bent, feet planted: @min p2 40 / @max p95 165 is loose (Kaggle noise) —
      // checked against the knee angle at the start of the rep instead
      { id: 'knees_extending', field: 'avgKneeAngle', mode: 'rise', limit: 76, absMax: 168, label: 'Feet planted', cue: 'Keep your feet planted — don’t straighten your knees', joints: [25, 26, 27, 28], weight: 20, reason: 'legs_moved' },
      { id: 'trunk_not_supported', field: 'trunkInclineDeg', mode: 'min', limit: 25, when: 'pose', label: 'Back on the bench', cue: 'Keep your upper back on the bench', joints: TORSO, weight: 15, reason: 'different_movement' },
    ],
    forbidden: [
      // hip thrusts face up (chestUpDeg median 35°, p95 98°); rows / hinges face down
      // (row p5 114°) — a row's hip opening on each pull otherwise read as a hip thrust
      { id: 'face_down', test: (a) => a.chestUpDeg != null && a.chestUpDeg > 110, cue: 'Turn over — hip thrusts are done lying back on a bench', joints: TORSO, reason: 'different_movement' },
      { id: 'standing', test: (a) => a.trunkInclineDeg < 20 && a.avgKneeAngle > 150, cue: 'Hip thrusts are done lying back on a bench', joints: TORSO, reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },

  pushup: {
    label: 'Push-up',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.15,
    // trunk incline / chest-facing range of good AND bad-form reps (p0.5–p99.5 + 5°) — it
    // separates exercises, form faults inside it are the stabilizers' job. Outside it while
    // moving = a different movement, even when the validator itself is paused
    postureEnvelope: { incline: [48, 139], chestUp: [100, 180] },
    sides: 'body',
    views: ALL_VIEWS,
    // knees aren't required: facing the camera both read hidden in ~35% of push-up frames
    required: { body: [...TORSO, 13, 14, 15, 16] },
    // elbow start: @max p5 143 · bottom: @end p97 123 (median 98°); front-on bottoms read
    // up to ~135° (foreshortening) → 128, min range 20°
    rangeCue: 'Lower your chest further',
    mover: { field: 'avgElbowAngle', direction: 'decrease', start: 140, end: 128, minRom: 20 },
    // attempt gate: elbows bend while PRONE — getting down into / up out of the plank isn't a
    // rep. Real reps reach trunk incline ≥ 63° (bad-form p0.5)
    attemptGate: { all: false, frames: 3, when: [{ field: 'trunkInclineDeg', min: 55 }] },
    // naming gate (movementMismatch): "push-up" only in a prone plank (legs horizontal)
    nameGate: { legIncline: [PUSHUP_MIN_LEG_INCLINE, null] },
    stabilizers: [
      // body line, per view from real push-ups (per-rep sustained value, good form): pike = hips
      // above the line, good p1 −0.102 side / −0.118 diagonal (bad p5 −0.147); sag = hips below
      // it, good p95 0.059 side / 0.092 diagonal. The old limits (−0.235 / 0.13) were never
      // reached by real footage — the checks could not fire. Front-on the ankles are hidden.
      { id: 'hip_pike', field: 'bodyLineHipOffset', mode: 'min', limit: PU.HIP_PIKE_OFFSET, limitByView: { side: -0.1, diagonal: -0.12 }, when: 'pose', needs: [27, 28], label: 'Body in a line', cue: 'Lower your hips — straight line from shoulders to heels', joints: [23, 24], safety: true, weight: 25, reason: 'hip_pike' },
      // (sag not judged with bent knees: raised ankles shift the shoulder–ankle line, which
      // reads as sag — knees_down is the real fault then)
      { id: 'hip_sag', field: 'bodyLineHipOffset', mode: 'max', limit: 0.13, limitByView: { side: 0.065, diagonal: 0.1 }, when: 'pose', needs: [27, 28], skipIf: (a) => a.avgKneeAngle < PU.KNEES_BENT_MAX, label: 'Core tight', cue: 'Tighten your core — your hips are sagging', joints: [23, 24], safety: true, weight: 25, reason: 'hip_sag' },
      // per-rep p99 on good push-ups 122° (the earlier 152° was a per-rep median-at-bottom rule)
      { id: 'knees_down', field: 'avgKneeAngle', mode: 'min', limit: 122, when: 'bottom', label: 'Legs straight', cue: 'Straighten your legs — knees off the floor', joints: [25, 26], weight: 20, reason: 'knees_down' },
      // per-rep worst at the bottom: p97 96°, p99 107° on good push-ups → 100° (≈ 2% of good reps)
      { id: 'elbow_flare', field: 'avgShoulderAbductionAngle', mode: 'max', limit: 100, when: 'bottom', label: 'Elbows tucked', cue: 'Tuck your elbows closer to your body', joints: [13, 14], weight: 15, reason: 'elbow_flare' },
      // head drop: neck angle drift @dev p97 33°
      { id: 'head_drop', field: 'fhpAngle', mode: 'delta', limit: 33, absMin: 98, label: 'Neck neutral', cue: 'Keep your head in line with your spine', joints: [0], weight: 10, reason: 'head_drop' },
    ],
    forbidden: [
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a push-up', joints: TORSO, reason: 'different_movement' },
      // good push-ups keep the trunk ≥ ~55° from vertical (@min p2); a row's hinge sits ~40–60°
      // standing on the feet: legs (hip → ankle) within 25° of vertical — push-up frames p0.5 27°
      // (p1 46°), every standing exercise stays below ~42° (p99.5) → a row / deadlift, not a push-up
      { id: 'standing_legs', test: (a, c) => c.inRep && a.legInclineDeg != null && a.legInclineDeg < 25, cue: 'Get into a plank — push-ups are done horizontal', joints: [23, 24, 25, 26, 27, 28], reason: 'different_movement' },
      { id: 'standing', test: (a) => a.trunkInclineDeg < 50, cue: 'Get into a plank — push-ups are done horizontal', joints: TORSO, reason: 'different_movement' },
      // good push-ups dip to ~107° at the hips in transitions (@min p5) → only a deep pike
      { id: 'deep_pike', test: (a) => a.avgHipAngle < 95, cue: 'Hips are bending deeply — that’s not a push-up', joints: [23, 24], reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },

  dumbbell_side_bend: {
    label: 'Dumbbell Side Bend',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.1,
    // trunk incline / chest-facing range of good AND bad-form reps (p0.5–p99.5 + 5°) — it
    // separates exercises, form faults inside it are the stabilizers' job. Outside it while
    // moving = a different movement, even when the validator itself is paused
    postureEnvelope: { incline: [5, 80], chestUp: [75, 148] },
    sides: 'body',
    views: ['front'],
    // the body turns a little while bending (facing ratio dips to ~0.78, p5 at the end of
    // a rep 0.87) — the default 0.85 "front" cut paused good sets mid-rep
    viewFrontMin: 0.75,
    viewHint: 'Face the camera directly — side bends can only be tracked from the front',
    required: { body: [...TORSO, 13, 14, 25, 26] },
    // |side bend| start: @start p95 5 · end: @end p2 10.8 (median 19°); alternating bends
    // return only to ~5–7°, so the range from the start is often 6–8° → minRom 5
    rangeCue: 'Bend further to the side',
    mover: { field: 'trunkSideBendDeg', direction: 'increase', start: 8, end: 11, minRom: 5 },
    // personal range (see curl): 0.55 is the highest fraction with ≤ 5% good-form false
    // rejections in the dataset (4.5%; 0.7 would reject 13%)
    personalRange: { fraction: 0.55, defaultRom: 14 },
    // attempt gate: the side bend happens FACING the camera (real reps: facing ratio ≥ 0.89, p0.5)
    attemptGate: { all: false, frames: 3, when: [{ field: 'shoulderFacingRatio', min: 0.8 }] },
    stabilizers: [
      { id: 'facing', field: 'shoulderFacingRatio', mode: 'min', limit: 0.75, when: 'pose', label: 'Facing the camera', cue: 'Face the camera — bend directly to the side', joints: [11, 12], weight: 10, reason: 'rotated' },
      // forward lean: sagittal drift @dev p97 22° (bad reps p90 35°)
      { id: 'forward_lean', field: 'trunkSagittalDeg', mode: 'delta', limit: 23, absMax: 45, label: 'Bending sideways', cue: 'Bend sideways, not forward', joints: TORSO, safety: true, weight: 25, reason: 'forward_lean' },
      { id: 'forward_lean_abs', field: 'trunkInclineDeg', mode: 'max', limit: SB.FORWARD_LEAN_INCLINE, label: 'Chest facing ahead', cue: 'Bend sideways, not forward — keep your chest facing ahead', joints: TORSO, safety: true, weight: 15, reason: 'forward_lean' },
      // arm drifting out: earlier validated threshold on avgShoulderAbductionAngle
      { id: 'arm_drift', field: 'avgShoulderAbductionAngle', mode: 'max', limit: 50, label: 'Dumbbell close', cue: 'Keep the dumbbell close — let it slide down your leg', joints: [11, 13, 12, 14], weight: 15, reason: 'arm_drift' },
      { id: 'over_bend', field: 'hipShoulderLateralDeg', mode: 'max', limit: 49, label: 'Controlled range', cue: 'Control the range — don’t collapse too far to the side', joints: TORSO, weight: 10, reason: 'over_bend' },
      // twist: @dev p97 24° · knees / hips: @dev p97 25° / 36°
      { id: 'twist', field: 'torsoTwistDeg', mode: 'delta', limit: 24, absMax: 37, label: 'No twisting', cue: 'Don’t twist — bend straight to the side', joints: TORSO, weight: 10, reason: 'rotated' },
      { id: 'knees_moving', field: 'avgKneeAngle', mode: 'delta', limit: 35, absMin: 120, label: 'Legs still', cue: 'Keep your legs straight and still', joints: [25, 26], weight: 5, reason: 'legs_moved' },
    ],
    forbidden: [
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a side bend', joints: TORSO, reason: 'different_movement' },
      // arms hang straight in a side bend; elbow @min median 145°
      // forward hinge (deadlift / row): good side bends peak at ~45° forward lean (@max p98;
      // front-on the reading carries a ~22° bias, and 50° fired on 10% of genuine sets)
      { id: 'forward_hinge', test: (a) => a.trunkSagittalDeg > 60, cue: 'You’re bending forward — that’s not a side bend', joints: TORSO, reason: 'different_movement' },
      { id: 'elbow_curl', test: (a) => a.minElbowAngle != null && a.minElbowAngle < 100, cue: 'Your arm is bending — that’s a curl, not a side bend', joints: [13, 14, 15, 16], reason: 'different_movement' },
      { id: 'lateral_raise', test: (a) => Math.max(a.leftShoulderAbductionDeg ?? 0, a.rightShoulderAbductionDeg ?? 0) > 60, cue: 'Your arm is lifting — keep it hanging by your side', joints: [11, 13, 12, 14], reason: 'different_movement' },
    ],
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },

  dumbbell_bent_over_row: {
    label: 'Bent-over Dumbbell Row',
    // share of all joint motion that must come from the mover for motion to count as
    // "doing this exercise" (genuine real-footage p10 × ~0.8; share_probe.mjs)
    moverShareMin: 0.12,
    // Front-on, the elbow travel is foreshortened while hips/trunk rock, so motion-pattern
    // evidence for "wrong exercise" is unreliable there (58% of genuine front-view rows were
    // flagged); only posture rules (forbidden patterns) act, and the UI asks for a 45° turn.
    mismatchViews: ['side', 'diagonal'],
    viewTip: 'Turn 45° or side-on for better row tracking',
    // trunk incline / chest-facing range of good AND bad-form reps (p0.5–p99.5 + 5°) — it
    // separates exercises, form faults inside it are the stabilizers' job. Outside it while
    // moving = a different movement, even when the validator itself is paused
    postureEnvelope: { incline: [5, 122], chestUp: [92, 180] },
    sides: 'per_arm',
    views: ALL_VIEWS,
    required: { left: [...ARM.left], right: [...ARM.right], body: [...TORSO, 25, 26] },
    // elbow start: @max p5 152 · end: @end p95 139 (front-on the bend is foreshortened)
    rangeCue: 'Pull higher — drive your elbow back',
    // the arm pulls: rows (good + bad form) move the more mobile elbow ≥ 17.4° per 2-s moving
    // window (p1; 0.5–1.7% of genuine windows below by view); deadlift clips 16% below
    signature: [{ field: '{s}ElbowAngle', minRange: 17 }],
    mover: { field: '{s}ElbowAngle', direction: 'decrease', start: 148, end: 138, minRom: 25 },
    // personal range (see curl): 0.7 → 4.6% good-form false rejections (front-on the elbow
    // range reads about half — per-view dataset defaults)
    personalRange: { fraction: 0.7, defaultRom: { front: 39, side: 70, diagonal: 72 } },
    // attempt gate: the elbow bends while HINGED (real reps incline ≥ 14°, bad-form p1) — arm
    // movement standing upright (fidgeting, reaching, picking up the weights) isn't a row
    attemptGate: { all: false, frames: 3, when: [{ field: 'trunkInclineDeg', min: 10 }] },
    // the elbow must travel back: signed behind-torso increase — real good rows often show
    // only 0.13–0.24 (the unsigned drift p2 was 0.28) → 0.12
    // (not judged front-on: depth is a guess there and it read 0.00 on good rows)
    travel: [{ field: '{s}ElbowBehindTorso', mode: 'increase', value: 0.12, views: ['side', 'diagonal'], reason: 'partial_range', cue: 'Drive your elbow back past your torso' }],
    stabilizers: [
      // hinge held: earlier validated limits (too upright at the pull / torso below horizontal)
      { id: 'too_upright', field: 'trunkInclineDeg', mode: 'min', limit: 12, when: 'bottom', label: 'Hinged forward', cue: 'Stay hinged — don’t stand up to lift the weight', joints: TORSO, safety: true, weight: 25, reason: 'back_moved' },
      { id: 'too_low', field: 'trunkInclineDeg', mode: 'max', limit: ROW.TOO_LOW_INCLINE, when: 'pose', label: 'Back angle', cue: 'Raise your chest — torso about 45° to the floor, back flat', joints: TORSO, safety: true, weight: 15, reason: 'back_moved' },
      // (absolute side of the hinge: too_upright / too_low above)
      { id: 'torso_swing', field: 'trunkInclineDeg', mode: 'drop', limit: 52, label: 'Torso steady', cue: 'Keep your torso still — pull with your back, not momentum', joints: TORSO, safety: true, weight: 20, reason: 'back_moved' },
      // knees: @dev p97 60° is loose (rows start from varied stances) → knee bend from the start only
      { id: 'knees_moving', field: 'avgKneeAngle', mode: 'drop', limit: 35, absMin: 72, label: 'Knees steady', cue: 'Keep your knees steady', joints: [25, 26], weight: 10, reason: 'legs_moved' },
      // elbow out to the side: abduction @max p97 62°
      // elbow_wide / forearm_path: front-on a cue + half-weight accuracy cost, NEVER a rejection —
      // front-view audit: elbow_wide fires on 6.0% of good vs 4.3% of bad reps, forearm_path on
      // 9.5% good vs 3.2% bad (form_check_audit.md); strict in side / diagonal
      { id: 'elbow_wide', field: '{s}ShoulderAbductionDeg', mode: 'max', limit: 62, advisoryViews: ['front'], label: 'Elbows close', cue: 'Keep your elbows close to your body', joints: (s) => ARM[s].slice(0, 2), weight: 15, reason: 'arm_path' },
      // forearm hangs: from-vertical @p98 54°
      { id: 'forearm_path', field: '{s}ForearmFromDownDeg', mode: 'max', limit: 75, advisoryViews: ['front'], label: 'Forearm vertical', cue: 'Keep your forearm vertical — pull straight up', joints: (s) => ARM[s].slice(1), weight: 15, reason: 'arm_path' },
    ],
    forbidden: [
      // sideways lean, front view only (good reps ≤ ~8° facing the camera, p99; side-on the
      // depth axis makes it read up to ~22°)
      { id: 'side_lean', views: ['front'], test: (a) => a.trunkSideBendDeg > 15, cue: 'You’re bending sideways — that’s not a row', joints: TORSO, reason: 'different_movement' },
      // chest facing up = lying back (hip thrust); every other exercise stays ≥ ~84° (p1 59° deadlift)
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a row', joints: TORSO, reason: 'different_movement' },
      // reaching forward / overhead: good rows never exceed ~21° in front of vertical (p98)
      { id: 'arm_reach', test: (a, c) => (a[`${c.side}UpperArmWorldFlexDeg`] ?? 0) > 45, cue: 'Your arm is reaching forward — pull back toward your hip', joints: (s) => ARM[s], reason: 'different_movement' },
      { id: 'reverse_fly', test: (a, c) => (a[`${c.side}ShoulderAbductionDeg`] ?? 0) > 75, cue: 'Your elbow is going out wide — that’s a fly, not a row', joints: (s) => ARM[s], reason: 'different_movement' },
      // curling in the hinge: forearm swinging up with the upper arm still
      { id: 'curl_in_hinge', test: (a, c) => (a[`${c.side}ForearmFromDownDeg`] ?? 0) > 100, cue: 'Your forearm is curling up — row by pulling the elbow back', joints: (s) => ARM[s], reason: 'different_movement' },
      { id: 'standing_up', test: (a) => a.trunkInclineDeg < 10 && a.avgHipAngle > 160, cue: 'You’re standing up — stay hinged for rows', joints: TORSO, reason: 'different_movement' },
      // standing upright with straight hips (curls, side bends): good rows stay ≥ ~15° hinged
      // (@min p2) with hips ≤ ~159° (@max p97)
      { id: 'upright_standing', test: (a) => a.trunkInclineDeg < 14 && a.avgHipAngle > 155, cue: 'You’re standing upright — hinge forward for rows', joints: TORSO, reason: 'different_movement' },
      // body straight and horizontal = plank / push-up; good rows keep the hips hinged (@max p98 160°)
      { id: 'plank_position', test: (a) => a.avgHipAngle > 165 && a.trunkInclineDeg > 60, cue: 'Your body is straight — rows are done hinged at the hips', joints: [...TORSO, 25, 26], reason: 'different_movement' },
      // standing support: rows are done on your feet — legs (hip → ankle) near vertical. Real
      // rows keep legInclineDeg ≤ 30° (p99, every view); push-ups read ≥ 46° (p1). Without this
      // the row validator counted real side-on push-ups as valid rows (hips read < 165° there)
      { id: 'prone_legs', test: (a) => a.legInclineDeg != null && a.legInclineDeg >= ROW_MAX_LEG_INCLINE, cue: 'Your legs are out behind you — rows are done standing', joints: [23, 24, 25, 26, 27, 28], reason: 'different_movement' },
    ],
    // naming gate (movementMismatch): "row" only with standing support
    nameGate: { legIncline: [null, ROW_MAX_LEG_INCLINE] },
    tempo: { minRepMs: 250, maxRepMs: 10000 },
  },
  // Dumbbell shoulder press (added 2026-12-05). Data: fitness7 dataset folder "shoulder" (Mendeley, doi:10.17632/
  // kgbb3yn47p.2, 25 subjects, good + bad form). Judged FRONT or 45° only: side-on the far arm is hidden and the checks
  // don't separate (train_form_rules.py: side good reps flagged 41.5 %, bad 34.4 %). Bands: front + diagonal GOOD reps
  // (1,198 reps, 50 videos; derive_specs.py --only shoulder). Both arms press together or alternate (good clips do
  // both), so each arm is judged on its own and uneven arms is NOT a check (it would reject good alternating presses).
  dumbbell_shoulder_press: {
    label: 'Shoulder Press',
    // share of all joint motion that must come from the mover (genuine real-footage p10 0.12 × ~0.8; share_probe.mjs —
    // the shoulders, trunk and both elbows all move in a press, so the elbow's share is lower than in a curl)
    moverShareMin: 0.1,
    // trunk incline (rep max p99 33°) / chest-facing (in-rep frames p0.5–p99.5) of good AND bad reps + 5°
    postureEnvelope: { incline: [0, 40], chestUp: [75, 146] },
    sides: 'per_arm',
    views: ['front', 'diagonal'],
    viewHint: 'Face the camera or stand at 45° — shoulder presses can’t be tracked side-on',
    // named as the wrong exercise only if an elbow bent to ≤ 120° in the window (start band ≤ 110°): arms straight
    // overhead (jumping jacks) read "press" to the classifier but aren't one
    nameGate: { maxElbow: 120 },
    required: { left: [...ARM.left, 23], right: [...ARM.right, 24], body: TORSO },
    // elbow start: @min p97 108 (bottom: dumbbells at the shoulders) · end: @max p3 149 (lockout) · ROM @dev p2 40
    rangeCue: 'Press all the way up',
    // the "go further" cue colours the elbow + wrist of the arm that fell short, not the shoulder joint: every torso
    // line ends at a shoulder, so colouring it turned the whole torso red for a range cue (torso red = back_arch only)
    rangeJoints: (s) => ARM[s].slice(1),
    // arms are judged one by one: while one arm shows "Press all the way up", the stage hint must not say "Full range
    // reached" because the OTHER arm got there (movementSession shows "Keep going" instead)
    rangeHintGuard: true,
    mover: { field: '{s}ElbowAngle', direction: 'increase', start: 110, end: 148, minRom: 35 },
    // attempt gate: in the top half the wrist is well above the shoulder (press reps: max wristUp p2 0.35; curls
    // never above 0.11, p99.9) — a curl, a reach or an arm swing isn't a press
    attemptGate: { all: false, frames: 3, when: [{ field: '{s}WristUp', min: 0.3 }] },
    stabilizers: [
      // elbows flaring out wide in the pressing half (separates good from bad: video AUC 0.60). Calibrated with the
      // validator on the dataset (calibrate_stabilizers / validate_movement): front 55° — good full reps failing 0.9 %;
      // 45° 65° — good-rep flare rejections 2.3 %, bad 18.0 % (at 55° 5.3 % / 18.6 %)
      { id: 'elbow_flare', field: '{s}ShoulderAbductionDeg', mode: 'max', limit: 55, limitByView: { diagonal: 65 }, when: 'bottom', label: 'Elbows forward', cue: 'Keep your elbows slightly in front of you — don’t flare them out wide', joints: (s) => ARM[s].slice(0, 2), weight: 15, reason: 'elbow_flare' },
      // elbows caving IN (2026-12-08): forearm tilt toward the midline in the frontal plane (elbow → wrist vs the
      // torso's up axis; 0° = wrist stacked over the elbow), judged in the lower + middle of the press (progress ≤ 0.75).
      // Calibrated on the shoulder dataset (Mendeley kgbb3yn47p "shoulder", front + 45°, 1,219 reps, landmarks with the
      // MediaPipe Pose full model, replayed through this validator): good vs bad AUC 0.57 front / 0.54 45° — below
      // the 0.6 line, so it would normally be advisory only. Two levels (approved by the team 2026-12-08):
      //   advisory 25° front / 27° 45° (past it for > 10 % of the rep: good reps 2.1 % / 2.7 %): cue, red arm,
      //     accuracy cost, Joint Health (shoulder) — the rep still counts (advisoryNeverRejects)
      //   reject 30° / 33° (past it for > 10 % of the rep: good reps 0.7 % / 0.7 %, bad 3.3 % / 4.2 %) — an explicit
      //     exception to the AUC < 0.6 advisory rule: caved-elbow reps must not count
      // colours the elbow + wrist of that arm only (a shoulder joint would turn the torso red)
      { id: 'elbows_in', field: '{s}ForearmTiltInDeg', mode: 'max', limit: 25, limitByView: { diagonal: 27 }, advisory: true, advisoryNeverRejects: true,
        severe: { value: 30, byView: { diagonal: 33 }, share: 0.1 }, untilProgress: 0.75, views: ['front', 'diagonal'],
        label: 'Wrists over elbows', cue: 'Elbows in — keep wrists over elbows', joints: (s) => ARM[s].slice(1), weight: 15, reason: 'elbows_in' },
      // leaning back / arching: trunk sagittal drift @dev p97 19° · @max p98 31° (advisory: video AUC 0.48)
      { id: 'back_arch', field: 'trunkSagittalDeg', mode: 'delta', limit: 19, advisory: true, absMax: 31, label: 'No back arch', cue: 'Don’t lean back — brace your core and keep your ribs down', joints: TORSO, safety: true, weight: 20, reason: 'back_arch' },
      // shrug: ear-to-shoulder gap drop @dev p97 0.23 · @min p2 0.13 (advisory: video AUC 0.45)
      { id: 'shrug', field: '{s}ShoulderElevation', mode: 'drop', limit: 0.23, advisory: true, absMin: 0.13, label: 'Shoulders down', cue: 'Keep your shoulders down away from your ears', joints: (s) => [ARM[s][0], 0], weight: 10, reason: 'shrug' },
      // hips / knees still (no push press): hips @dev p97 18° · knees p99 per-rep exceedance → 27° (20° failed 2.0 % of
      // good reps) (advisory: video AUC 0.50; some clips are seated)
      { id: 'hips_moving', field: 'avgHipAngle', mode: 'delta', limit: 18, advisory: true, label: 'Hips still', cue: 'Keep your hips still', joints: [23, 24], weight: 10, reason: 'body_swing' },
      { id: 'knees_moving', field: 'avgKneeAngle', mode: 'delta', limit: 27, advisory: true, label: 'Legs still', cue: 'Don’t drive with your legs — press with your arms', joints: [25, 26], weight: 10, reason: 'body_swing' },
    ],
    forbidden: [
      // chest facing up = lying back (a bench press / hip thrust), as in the other specs
      { id: 'lying_back', test: (a) => a.chestUpDeg != null && a.chestUpDeg < 55, cue: 'You’re lying back — that’s not a shoulder press', joints: TORSO, reason: 'different_movement' },
      // bent over (a row): press reps stay ≤ 33° (rep max p99)
      { id: 'trunk_hinge', test: (a) => a.trunkInclineDeg > 45, cue: 'Stand or sit upright — presses aren’t done bent over', joints: TORSO, reason: 'different_movement' },
      // arm straightening DOWNWARD inside a rep (a curl lowering, an arm swing): in a press the elbow only straightens
      // with the wrist overhead (good reps: wristUp ≥ 0.35 at the top, p2). A curl uses the same elbow the same way and
      // only fails the attempt gate, so without this it was never flagged as a different movement (simulate-shoulder.mjs)
      { id: 'arm_down', test: (a, c) => c.inRep && a[`${c.side}WristUp`] < -0.2, cue: 'Press the weights up overhead — that’s not a shoulder press', joints: (s) => ARM[s], reason: 'different_movement' },
    ],
    tempo: { minRepMs: 300, maxRepMs: 10000 },
  },
}

/** Fields the validator derives itself (not from calculateAllAngles). */
export const DERIVED_FIELDS = {
  kneeDiffDeg: (a) => (a.leftKneeAngle != null && a.rightKneeAngle != null ? Math.abs(a.leftKneeAngle - a.rightKneeAngle) : null),
  maxWristThighDist: (a) => {
    const v = [a.leftWristThighDist, a.rightWristThighDist].filter((x) => typeof x === 'number')
    return v.length ? Math.max(...v) : null
  },
}

export const SELECTABLE_EXERCISES = Object.keys(MOVEMENT_SPECS)
