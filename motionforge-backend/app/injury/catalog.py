"""Injury module numbers (Part A) — a MIRROR of the frontend's INJURY constants, INJURY_REGION_OF_KEY and the
safety checks in movementSpecs (src/utils/constants.js, src/utils/injuryTracker.js SAFETY_KEYS).
motionforge-frontend/tests/injuryTracker.test.mjs reads this file and fails if anything here differs.

DESIGN CHOICES unless a source is given. Pain thresholds: Silbernagel et al. 2007 pain-monitoring model
(see PAIN_SOURCE).
"""

# INJURY (constants.js) — live values reused by the tracker
CONSECUTIVE_REPS_THRESHOLD = 3
RISK_PER_FLAG = 20                       # k
LOW_THRESHOLD = 30
HIGH_THRESHOLD = 60
# INJURY (constants.js) — tracker values
ERROR_TIME_WEIGHT = 100
HIGH_TIME_WEIGHT = 50
HISTORY_CONSECUTIVE_THRESHOLD = 2
TRACKER_WINDOW_DAYS = 14
RECENCY_HALF_LIFE_DAYS = 7
TREND_STEADY_POINTS = 5
TRACKER_MIN_ACTIVE_S = 20
# E2E 2026-12-06: a set that reached its target with ≥ this many valid reps counts even under TRACKER_MIN_ACTIVE_S
# (the app already calls it completed — one set = one session, and 5 quick reps can take < 20 s)
TRACKER_SET_MIN_REPS = 5
# E2E 2026-12-06: cue-only checks that never feed joint risk, per exercise — the shoulder press's advisory checks
# (dataset AUC shrug 0.45, hips / knees 0.50: no better than chance at telling good from bad form). checks = error
# keys (side stripped), reasons = their rejection reasons. Same as INJURY_IGNORED_CHECKS (constants.js, parity tested)
IGNORED_CHECKS = {
    "dumbbell_shoulder_press": {"checks": ["hips_moving", "knees_moving", "shrug"], "reasons": ["body_swing", "shrug"]},
}
TRACKER_MIN_SESSIONS = 2

REGIONS = ("knee", "spine", "shoulder")
CHECKIN_REGIONS = ("knee", "spine", "shoulder", "other")

# The Start check-in (simple Joint Health, 2026-12-09): "How does it feel today?" Low / Medium / High, stored in
# pain_checkins.score (no migration) on the old pain bands of the source below (0–2 safe, 3–4, 5+ high risk) so old and
# new rows read the same way.
FEEL_SCORE = {"Low": 0, "Medium": 3, "High": 5}
# Score reset (2026-12-09, the user's rule): an answer at a DIFFERENT level than the joint's score at that moment sets
# the score to the start of the answered band and is a new starting point — sessions before it no longer count for
# that joint, later sessions move the score from there; it ages out after TRACKER_WINDOW_DAYS like a session. The same
# level keeps the score. Only rows saved since the Start check-in existed (old 0–10 pain check-ins never move a score).
BAND_START = {"Low": 0.0, "Medium": float(LOW_THRESHOLD + 1), "High": float(HIGH_THRESHOLD + 1)}
RESET_SINCE = "2026-12-08T21:00:00Z"
PAIN_MEDIUM = 3                          # a stored score 3–4 reads as Medium
PAIN_HIGH = 5                            # 5+ (or an old box ticked) reads as High
PAIN_SOURCE = (
    "Silbernagel KG, Thomeé R, Eriksson BI, Karlsson J. Continued sports activity, using a pain-monitoring model, "
    "during rehabilitation in patients with Achilles tendinopathy: a randomized controlled study. Am J Sports Med "
    "2007;35(6):897-906, doi:10.1177/0363546506298279. Model as printed in Silbernagel's own handout: '1. The pain is "
    "allowed to reach 5 on the NPRS during the activity. 2. The pain after completion of the activity is allowed to "
    "reach 5 on the NPRS. 3. The pain the morning after the activity should not exceed a 5 on the NPRS. 4. Pain and "
    "stiffness is not allowed to increase from week to week.' Zones: Safe 0-2, Acceptable 2-5, High risk 5-10. "
    "https://www.mckenzieinstituteusa.org/forms/SYLLABUS_Tendinopathy%20and%20Sport%20KGS%20handout.pdf (p. 4)"
)

# every engine error / rejection key → region or None (form-only); same as INJURY_REGION_OF_KEY
REGION_OF_KEY = {
    "knee_valgus": "knee", "knee_asymmetry": "knee", "asymmetry": "knee",
    "heel_lift_left": "knee", "heel_lift_right": "knee", "heel_lift": "knee", "heels_lifted": "knee",
    "forward_lean": "spine", "forward_lean_abs": "spine", "back_moved": "spine", "too_upright": "spine", "too_low": "spine",
    "torso_swing": "spine", "body_swing": "spine", "hips_moving": "spine", "hip_sag": "spine", "hip_pike": "spine",
    "head_drop": "spine", "over_bend": "spine", "twist": "spine", "rotated": "spine",
    "back_arch": "spine",
    "upper_arm_swing": "shoulder", "elbow_flare": "shoulder", "elbow_drift": "shoulder", "arm_swing": "shoulder",
    "elbows_in": "shoulder",
    "shrug": "shoulder", "elbow_wide": "shoulder", "forearm_path": "shoulder", "arm_path": "shoulder", "arm_drift": "shoulder",
    "range": None, "partial_range": None, "travel_avgHipAngle": None, "travel_trunkInclineDeg": None,
    "travel_ElbowBehindTorso": None, "different_movement": None, "exercise_mismatch": None, "too_fast": None, "too_slow": None,
    "knees_moving": None, "legs_moved": None, "knees_down": None, "knees_extending": None, "trunk_not_supported": None,
    "elbows_bent": None, "arms_bent": None, "bar_drift": None, "facing": None,
    "side_lean": None, "lying_back": None, "hinge_not_squat": None, "horizontal_body": None, "arms_working": None,
    "squat_bottom": None, "deep_knee_bend": None, "arm_raise": None, "trunk_hinge": None, "knee_bend": None, "face_down": None,
    "standing": None, "standing_legs": None, "deep_pike": None, "forward_hinge": None, "elbow_curl": None, "lateral_raise": None,
    "arm_reach": None, "reverse_fly": None, "curl_in_hinge": None, "standing_up": None, "upright_standing": None,
    "plank_position": None, "prone_legs": None, "arm_down": None,
}

# THE joint map (joint scope, 2026-12-06): the joints each exercise LOADS — same as INJURY_EXERCISE_REGIONS
# (constants.js, parity tested). A session's risk counts only these joints. knee = Knee, spine = Back,
# shoulder = Shoulder / Elbow.
EXERCISE_REGIONS = {
    "squat": ["knee", "spine"],
    "pushup": ["spine", "shoulder"],
    "dumbbell_bicep_curl": ["shoulder", "spine"],          # + back: body swing / hips moving
    "dumbbell_side_bend": ["spine"],
    "dumbbell_bent_over_row": ["spine", "shoulder"],       # hidden
    "dumbbell_shoulder_press": ["shoulder", "spine"],      # 2026-12-05: deltoids + its back-arch check
    "deadlift": ["knee", "spine"],                         # hidden
    "hip_thrust": ["spine"],                               # hidden
}
RECOVERY_WEEKS = 2                       # after High: no increases until 2 weeks at Low

# camera views in which a region is CHECKED for an exercise (DESIGN CHOICE, derived from movementSpecs: the views in
# which all of the region's safety checks are judged; knee valgus is judged only front-on). Same as the frontend's
# REGION_VIEWS (injuryTracker.js, parity tested). Not listed = every view of the exercise.
REGION_VIEWS = {
    "squat": {"knee": ["front"]},
}
RETENTION_DAYS = 365                     # pain check-ins older than 12 months are deleted (DESIGN CHOICE)
CONSENT_VERSION = 1                      # the consent text's version (app/injury/router.py CONSENT)

# safety checks per exercise (movementSpecs `safety: true`) — same as injuryTracker.SAFETY_KEYS
SAFETY_KEYS = {
    "squat": ["forward_lean", "knee_valgus"],
    "deadlift": [],
    "dumbbell_bicep_curl": ["body_swing"],
    "hip_thrust": [],
    "pushup": ["hip_pike", "hip_sag"],
    "dumbbell_side_bend": ["forward_lean", "forward_lean_abs"],
    "dumbbell_bent_over_row": ["too_low", "too_upright", "torso_swing"],
    "dumbbell_shoulder_press": ["back_arch"],
}

# A1 (2026-12-05) — same as injuryTracker.SAFETY_REASONS / CHECK_VIEWS / REJECTED_FAULT_SHARE (parity tested)
# the rejection reasons of safety checks per exercise (spec `reason`, else the check id)
SAFETY_REASONS = {
    "squat": ["back_moved", "knee_valgus"],
    "deadlift": [],
    "dumbbell_bicep_curl": ["body_swing"],
    "hip_thrust": [],
    "pushup": ["hip_pike", "hip_sag"],
    "dumbbell_side_bend": ["forward_lean"],
    "dumbbell_bent_over_row": ["back_moved"],
    "dumbbell_shoulder_press": ["back_arch"],
}
# checks judged only in some camera views, per exercise
CHECK_VIEWS = {
    "squat": {"knee_valgus": ["front"]},
    "dumbbell_shoulder_press": {"elbows_in": ["diagonal", "front"]},
}
# DESIGN CHOICE: a rep rejected for a joint fault with no recorded fault in that region counts this share of its time
REJECTED_FAULT_SHARE = 0.5
