"""Gamification catalogue — the ONLY place these numbers live (levels, titles, XP rules, badges,
weekly challenges, leaderboard rules). Pure data + tiny pure functions; unit-tested.

Level formula: going from level N to N+1 costs 500 + (N − 1) × 100 XP, so the total XP needed to
reach level L is 500·(L−1) + 50·(L−1)·(L−2). L1 = 0, L2 = 500, L3 = 1,100, L4 = 1,800,
L5 = 2,600, L10 = 8,100. No cap.
"""
import math

from app.analytics.metrics import EXERCISE_TYPES

# ── levels ───────────────────────────────────────────────────────────────────
LEVEL_TITLES = [  # (first level, title)
    (1, "Beginner"), (5, "Active Mover"), (10, "Fitness Enthusiast"),
    (15, "Form Specialist"), (20, "Movement Master"), (30, "MotionForge Elite"),
]


def total_xp_for_level(level: int) -> int:
    """Total XP needed to reach `level` (level 1 = 0)."""
    n = max(1, int(level)) - 1
    return 500 * n + 50 * n * (n - 1)


def level_for_xp(xp: int) -> int:
    """Highest level whose threshold is ≤ xp (never below 1)."""
    xp = max(0, int(xp))
    # solve 50 n² + 450 n − xp = 0 for n = level − 1, then correct for float rounding
    n = int((-450 + math.sqrt(450 ** 2 + 200 * xp)) / 100)
    while total_xp_for_level(n + 2) <= xp:
        n += 1
    while n > 0 and total_xp_for_level(n + 1) > xp:
        n -= 1
    return n + 1


def level_title(level: int) -> str:
    title = LEVEL_TITLES[0][1]
    for first, t in LEVEL_TITLES:
        if level >= first:
            title = t
    return title


# ── session XP (SDS Algorithm 4 + eligibility) ───────────────────────────────
XP_BASE = 50
XP_PER_REP_ABOVE_90 = 5
XP_REP_ACCURACY = 90          # a valid rep at or above this earns XP_PER_REP_ABOVE_90
XP_REP_CAP = 50               # at most this many reps earn rep XP (→ max 250)
XP_PERFECT_SET = 20           # per set with ≥ PERFECT_MIN_VALID valid reps and no form errors
XP_PERFECT_SESSION = 100      # session score > PERFECT_SESSION_SCORE and ≥ PERFECT_MIN_VALID valid reps
PERFECT_SESSION_SCORE = 90
PERFECT_MIN_VALID = 5
DAILY_SESSION_XP_CAP = 1500   # session XP per local day; badge / challenge XP isn't capped
# error keys that aren't FORM errors (range / mismatch bookkeeping) — everything else, on a rep
# or anywhere in the session's error_counts, rules out the perfect-set bonus
NON_FORM_ERRORS = ("range", "partial_range", "travel_", "exercise_mismatch")

# Exercises the All-Rounder badge needs — the app's selectable ones. Deadlift and hip thrust
# are hidden in the app for now (frontend exerciseCatalog.VISIBLE_EXERCISES); uncomment them
# here too when they come back. The bent-over row is hidden since 2026-12-05 and the shoulder press took its
# place: a row session still fills the press's slot (ALL_ROUNDER_ALIASES), so holders keep the badge and earlier
# row sessions keep counting.
ALL_ROUNDER_EXERCISES = (
    "squat",
    # "deadlift",
    "dumbbell_bicep_curl",
    # "hip_thrust",
    "pushup",
    "dumbbell_side_bend",
    # "dumbbell_bent_over_row",   # hidden 2026-12-05
    "dumbbell_shoulder_press",    # added 2026-12-05
)
ALL_ROUNDER_ALIASES = {"dumbbell_bent_over_row": "dumbbell_shoulder_press"}
# Exercises a user can pick in the app (frontend VISIBLE_EXERCISES) — the only ones that may get
# a weekly exercise challenge. Deadlift / hip thrust challenges stay in CHALLENGES (history of
# challenges assigned earlier) but are never assigned while those exercises are hidden (QA D-6).
# The bent-over row is hidden since 2026-12-05: strict_rows_25 is no longer assigned (strict_presses_25 is).
SELECTABLE_EXERCISES = ALL_ROUNDER_EXERCISES

# ── badges (9) ───────────────────────────────────────────────────────────────
# metric names are evaluated in engine.badge_progress; unit = what the progress counts
BADGES = [
    dict(key="first_session", name="First Session", description="Complete your first workout",
         icon="star", target=1, xp_reward=100, unit="session", units="sessions"),
    dict(key="perfect_form", name="Perfect Form", description="Score 95%+ in a session with at least 5 valid reps",
         icon="medal", target=95, xp_reward=250, unit="%", units="%"),
    dict(key="ten_sessions", name="10 Sessions", description="Work out on 10 different days",
         icon="calendar", target=10, xp_reward=200, unit="day", units="days"),
    dict(key="no_knee_valgus", name="No Knee Valgus", description="50 valid squat reps with no knees caving in",
         icon="shield", target=50, xp_reward=500, unit="clean squat", units="clean squats"),
    dict(key="streak_master", name="Streak Master", description="Work out 7 days in a row",
         icon="flame", target=7, xp_reward=300, unit="day", units="days"),
    dict(key="form_master", name="Form Master", description="7 training days in a row, each scoring above 85%",
         icon="trending", target=7, xp_reward=400, unit="day above 85%", units="days above 85%"),
    dict(key="week_warrior", name="Week Warrior", description="Work out on 5 days in one week (Mon–Sun)",
         icon="zap", target=5, xp_reward=150, unit="day", units="days"),
    dict(key="century", name="Century", description="100 valid reps in total",
         icon="target", target=100, xp_reward=150, unit="valid rep", units="valid reps"),
    dict(key="all_rounder", name="All-Rounder", description=f"Complete a workout of each of the {len(ALL_ROUNDER_EXERCISES)} exercises",
         icon="layers", target=len(ALL_ROUNDER_EXERCISES), xp_reward=300, unit="exercise", units="exercises"),
]
BADGE_BY_KEY = {b["key"]: b for b in BADGES}
FORM_MASTER_SCORE = 85        # each session in the run must score ABOVE this
PERFECT_FORM_SCORE = 95

# ── weekly challenges ────────────────────────────────────────────────────────
# metric: how progress is counted over the week's completed sessions (engine.challenge_progress)
CHALLENGES = [
    dict(key="perfect_squats_10", title="10 Perfect Squats", description="Squat reps at 95%+ accuracy",
         exercise="squat", metric="reps_min_acc", min_acc=95, target=10, xp_reward=300, group="form", unit="perfect squats"),
    dict(key="clean_knees_30", title="Clean Knees", description="Valid squat reps with no knees caving in",
         exercise="squat", metric="reps_without", without=("knee_valgus",), target=30, xp_reward=300, group="form",
         unit="clean squats"),
    dict(key="strict_curls_30", title="Strict Curls", description="Valid curl reps with no elbow drift or swinging",
         exercise="dumbbell_bicep_curl", metric="reps_without", without=("elbow_drift", "upper_arm_swing", "body_swing"),
         target=30, xp_reward=300, group="form", unit="strict curls"),
    dict(key="deep_pushups_20", title="Deep Push-ups", description="Valid push-up reps",
         exercise="pushup", metric="valid_reps", target=20, xp_reward=250, group="exercise", unit="push-ups"),
    dict(key="strict_rows_25", title="Strict Rows", description="Valid bent-over row reps",
         exercise="dumbbell_bent_over_row", metric="valid_reps", target=25, xp_reward=250, group="exercise", unit="rows"),
    dict(key="strict_presses_25", title="Strict Presses", description="Valid shoulder-press reps",
         exercise="dumbbell_shoulder_press", metric="valid_reps", target=25, xp_reward=250, group="exercise", unit="presses"),
    dict(key="side_bends_20", title="Side Bend Control", description="Valid side-bend reps",
         exercise="dumbbell_side_bend", metric="valid_reps", target=20, xp_reward=200, group="exercise", unit="side bends"),
    # the deadlift spec has no spine-rounding check yet, so "neutral" = no form error at all
    dict(key="neutral_deadlift_20", title="Neutral Spine Deadlifts", description="Valid deadlift reps with no form errors",
         exercise="deadlift", metric="reps_without", without=("",), target=20, xp_reward=300, group="form",
         unit="clean deadlifts"),
    dict(key="glute_drive_25", title="Glute Drive", description="Valid hip-thrust reps",
         exercise="hip_thrust", metric="valid_reps", target=25, xp_reward=250, group="exercise", unit="hip thrusts"),
    dict(key="consistency_5", title="Consistency Streak", description="Work out on 5 days this week",
         exercise=None, metric="sessions", target=5, xp_reward=300, group="consistency", unit="workout days"),
    dict(key="streak_3", title="3-Day Run", description="Work out 3 days in a row this week",
         exercise=None, metric="day_run", target=3, xp_reward=150, group="consistency", unit="days in a row"),
    dict(key="quality_3", title="Quality Week", description="3 days with a workout scoring 85%+",
         exercise=None, metric="sessions_min_score", min_score=85, target=3, xp_reward=250, group="quality",
         unit="days at 85%+"),
    dict(key="volume_150", title="Volume Week", description="150 valid reps this week",
         exercise=None, metric="valid_reps", target=150, xp_reward=250, group="consistency", unit="valid reps"),
]
CHALLENGE_BY_KEY = {c["key"]: c for c in CHALLENGES}
CONSISTENCY_CHALLENGES = ("consistency_5", "streak_3", "volume_150")
CHALLENGES_PER_WEEK = 3
NEW_USER_SESSIONS = 3         # fewer completed sessions than this → easier targets
NEW_USER_TARGET_SHARE = 0.6
RECENT_DAYS = 14              # "exercises done recently" for the exercise challenge
DEFAULT_EXERCISE = "squat"
CHALLENGE_HINT_ALMOST = 70    # % above which the hint reads "Almost there — N more to go"

# ── leaderboard ──────────────────────────────────────────────────────────────
LEADERBOARD_TZ = "Asia/Karachi"
LEADERBOARD_PERIODS = ("week", "month", "all")
LEADERBOARD_DEFAULT_LIMIT = 50
LEADERBOARD_MAX_LIMIT = 100
PERCENTILE_MIN_USERS = 10     # fewer ranked users → "#N of M athletes" instead of "Top X%"
ALL_TIME_TREND_DAYS = 7       # All Time trend compares with the ranking 7 days ago
DEMO_EMAIL_DOMAIN = "@motionforge.local"   # seeded demo accounts — never shown to real users

EXERCISE_NAMES = {
    "squat": "Squat", "deadlift": "Deadlift", "dumbbell_bicep_curl": "Bicep Curl", "hip_thrust": "Hip Thrust",
    "pushup": "Push-up", "dumbbell_side_bend": "Side Bend", "dumbbell_bent_over_row": "Bent-over Row",
    "dumbbell_shoulder_press": "Shoulder Press",
}
