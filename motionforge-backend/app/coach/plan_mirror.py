"""The workout plan, rebuilt on the backend for the weekly report — a MIRROR of motionforge-frontend
utils/workoutPlanGenerator.js (planDays / trainingDaysOf / rotationIndex / *_WEEK_VOLUMES / REST_SECONDS) and
constants.js TRAINING_DAYS.DEFAULT_DAYS. Parity: tests/test_plan_mirror.py runs the JS planner and compares.
Pure; never read by the engine."""
from __future__ import annotations

from datetime import date

GYM_DAYS = {
    "upper": ("Upper body", ["dumbbell_bicep_curl", "dumbbell_shoulder_press", "pushup"]),
    "lower": ("Lower body & core", ["squat", "dumbbell_side_bend"]),
}
ATHLETE_DAYS = {
    "a": ("Conditioning A", ["pushup", "squat"]),
    "b": ("Conditioning B", ["dumbbell_shoulder_press", "dumbbell_side_bend", "pushup"]),
    "c": ("Conditioning C", ["squat", "pushup"]),
}
GYM_ROTATIONS = {"strength": ["upper", "lower"], "muscle": ["upper", "lower"], "weight": ["lower", "upper"],
                 "active": ["lower", "upper"]}
ATHLETE_ROTATIONS = {"stamina": ["a", "b", "c"], "calories": ["a", "b", "c"], "agility": ["b", "a", "c"]}
GYM_WEEK_VOLUMES = {
    "beginner": [(3, 8), (3, 10), (4, 10), (4, 12)],
    "intermediate": [(3, 12), (4, 12), (4, 15), (5, 12)],
    "advanced": [(4, 15), (4, 15), (5, 12), (5, 15)],
}
ATHLETE_WEEK_VOLUMES = {
    "beginner": [(3, 10), (3, 12), (4, 12), (4, 15)],
    "intermediate": [(3, 15), (4, 15), (4, 20), (5, 20)],
    "advanced": [(4, 20), (4, 25), (5, 25), (5, 30)],
}
REST_SECONDS = {"gym": {"beginner": 90, "intermediate": 90, "advanced": 120},
                "athlete": {"beginner": 60, "intermediate": 45, "advanced": 30}}
DEFAULT_DAYS = {1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6]}
WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]            # app weekdays (0 = Sun), Monday first
WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
NAMES = {"squat": "Squat", "deadlift": "Deadlift", "dumbbell_bicep_curl": "Bicep Curl", "hip_thrust": "Hip Thrust",
         "pushup": "Push-up", "dumbbell_side_bend": "Side Bend", "dumbbell_bent_over_row": "Bent-over Row",
         "dumbbell_shoulder_press": "Shoulder Press"}
TOTAL_PLAN_WEEKS = 4


def app_day(d: date) -> int:
    """Python Monday = 0 → app Monday = 1, Sunday = 0."""
    return (d.weekday() + 1) % 7


def valid_days(days) -> list[int] | None:
    if not isinstance(days, list):
        return None
    out = sorted({d for d in days if isinstance(d, int) and 0 <= d <= 6})
    return out if len(out) == len(days) and 1 <= len(out) <= 6 else None


def training_days(workout_plan: dict | None, days_per_week) -> list[int]:
    try:
        n = int(days_per_week)
    except (TypeError, ValueError):
        n = 4
    return valid_days((workout_plan or {}).get("training_days")) or DEFAULT_DAYS.get(n) or DEFAULT_DAYS[4]


def days_text(days: list[int]) -> str:
    return " · ".join(WEEKDAY_SHORT[d] for d in WEEK_ORDER if d in days)


def plan_days(mode: str, goal: str | None) -> list[tuple[str, list[str]]]:
    gym = mode != "athlete"
    table = GYM_DAYS if gym else ATHLETE_DAYS
    order = (GYM_ROTATIONS.get(goal) or GYM_ROTATIONS["strength"]) if gym else (ATHLETE_ROTATIONS.get(goal) or ATHLETE_ROTATIONS["stamina"])
    return [table[k] for k in order]


def rotation_index(days: list[int], day_idx: int) -> int:
    return sum(1 for d in WEEK_ORDER[:WEEK_ORDER.index(day_idx)] if d in days)


def day_plan(mode: str, goal: str | None, days: list[int], d: date) -> tuple[str, list[str]] | None:
    """(day name, exercises) on a workout day, None on a rest day (or in posture mode)."""
    if mode == "posture":
        return None
    idx = app_day(d)
    if idx not in days:
        return None
    rot = plan_days(mode, goal)
    return rot[rotation_index(days, idx) % len(rot)]


def volume(mode: str, level: str | None, week: int | None = 1) -> dict:
    gym = mode != "athlete"
    table = GYM_WEEK_VOLUMES if gym else ATHLETE_WEEK_VOLUMES
    rows = table.get(level or "") or table["intermediate"]
    w = week if isinstance(week, int) and 1 <= week <= TOTAL_PLAN_WEEKS else 1
    sets, reps = rows[w - 1]
    rest = REST_SECONDS["gym" if gym else "athlete"]
    return dict(sets=sets, reps=reps, rest_s=rest.get(level or "", rest["intermediate"]))


def reps_band(mode: str, level: str | None) -> tuple[int, int]:
    table = GYM_WEEK_VOLUMES if mode != "athlete" else ATHLETE_WEEK_VOLUMES
    reps = [r for _, r in (table.get(level or "") or table["intermediate"])]
    return min(reps), max(reps)
