"""Analytics definitions — one place, unit-tested (tests/test_metrics.py).

  accuracy (any period)  rep-weighted mean of accuracy_score over every attempted rep in
                         completed sessions = Σ(session accuracy_avg × attempts) / Σ attempts
  completed session      active_seconds ≥ 20 and reps_valid ≥ 1 (sessions.service.status_of);
                         incomplete and posture-analysis sessions are left out of exercise
                         analytics, streaks and charts
  streak                 consecutive local calendar days with ≥ 1 completed session, counted
                         back from today; a today without a session doesn't break it until
                         the day is over
  improvement text       only from real data — never a made-up delta
"""
from datetime import date, timedelta

EXERCISE_TYPES = (
    "squat", "deadlift", "dumbbell_bicep_curl", "hip_thrust",
    "pushup", "dumbbell_side_bend", "dumbbell_bent_over_row", "dumbbell_shoulder_press",
)


def weighted_accuracy(rows) -> float | None:
    """rows: iterable of (accuracy_avg, attempts). Rep-weighted mean; None without reps."""
    num = den = 0.0
    for acc, n in rows:
        if acc is None or not n:
            continue
        num += float(acc) * n
        den += n
    return round(num / den, 1) if den else None


def streaks(days: set[date], today: date) -> tuple[int, int]:
    """(current, best) runs of consecutive local days with a completed session."""
    if not days:
        return 0, 0
    best = run = 0
    prev = None
    for d in sorted(days):
        run = run + 1 if prev is not None and d - prev == timedelta(days=1) else 1
        best = max(best, run)
        prev = d
    start = today if today in days else today - timedelta(days=1)
    cur = 0
    while start - timedelta(days=cur) in days:
        cur += 1
    return cur, best


def sessions_delta_text(this_week: int, prev_week: int, total: int) -> str:
    if total == 0:
        return "No sessions yet"
    if total == this_week and prev_week == 0:
        return "First week, keep going"
    return f"+{this_week} this week"


def accuracy_delta(cur: float | None, prev: float | None) -> tuple[float | None, str]:
    """(delta in points, text). No previous period → no delta."""
    if cur is None:
        return None, "No completed sessions in the last 30 days"
    if prev is None:
        return None, "First 30 days, keep going"
    d = round(cur - prev, 1)
    return d, f"{d:+.1f}% vs last 30 days"


def best_bucket(buckets: list[dict]) -> dict | None:
    """Highest accuracy among buckets with ≥ 1 completed session; ties → more valid reps."""
    eligible = [b for b in buckets if b.get("sessions", 0) >= 1 and b.get("accuracy") is not None]
    if not eligible:
        return None
    return max(eligible, key=lambda b: (b["accuracy"], b.get("valid_reps", 0)))


ERROR_LABELS = {
    "range": "Partial range",
    # forbidden patterns (a different movement), readable names (E2E 2026-12-06: "Arm down" showed as an error)
    "arm_down": "Arm lowered (not a press)", "lying_back": "Lying back", "trunk_hinge": "Bent over",
    "partial_range": "Partial range",
    "knee_valgus": "Knee valgus",
    "forward_lean": "Forward lean",
    "forward_lean_abs": "Forward lean",
    "back_moved": "Back moved",
    "heel_lift": "Heels lifting",
    "knee_asymmetry": "Uneven knees",
    "hip_sag": "Hip sag",
    "hip_pike": "Hips piking",
    "head_drop": "Head drop",
    "elbow_flare": "Elbow flare",
    "elbows_in": "Elbows caving in",
    "elbow_drift": "Elbow drift",
    "upper_arm_swing": "Upper arm swing",
    "body_swing": "Body swing",
    "shrug": "Shrugging",
    "hips_moving": "Hips moving",
    "knees_moving": "Knees moving",
    "knees_down": "Knees down",
    "knees_extending": "Knees straightening",
    "elbows_bent": "Arms bending",
    "bar_drift": "Weight drifting forward",
    "too_upright": "Torso too upright",
    "too_low": "Torso too low",
    "torso_swing": "Torso swinging",
    "forearm_path": "Forearm path",
    "elbow_wide": "Elbows too wide",
    "arm_drift": "Arm drifting out",
    "over_bend": "Bending too far",
    "twist": "Twisting",
    "facing": "Not facing camera",
    "exercise_mismatch": "Different exercise",
}


def error_base(key: str) -> tuple[str, str]:
    """('knee_valgus', 'left') from 'knee_valgus_left' — left/right merged, side kept."""
    for side in ("left", "right"):
        if key.endswith(f"_{side}"):
            return key[: -len(side) - 1], side
    return key, "body"


def error_label(base: str) -> str:
    return ERROR_LABELS.get(base, base.replace("_", " ").capitalize())


# key_metric per exercise (the mover's value at the turnaround) — which way is better
KEY_METRICS = {
    "squat": {"label": "Knee angle at depth", "unit": "°", "better": "lower"},
    "deadlift": {"label": "Hip angle at the bottom", "unit": "°", "better": "lower"},
    "dumbbell_bicep_curl": {"label": "Elbow angle at the top", "unit": "°", "better": "lower"},
    "hip_thrust": {"label": "Hip angle at the top", "unit": "°", "better": "higher"},
    "pushup": {"label": "Elbow angle at the bottom", "unit": "°", "better": "lower"},
    "dumbbell_side_bend": {"label": "Side bend angle", "unit": "°", "better": "higher"},
    "dumbbell_bent_over_row": {"label": "Elbow angle at the pull", "unit": "°", "better": "lower"},
    "dumbbell_shoulder_press": {"label": "Elbow angle at lockout", "unit": "°", "better": "higher"},
}


def trend(first: float | None, last: float | None, better: str, tolerance: float = 1.0) -> str | None:
    """'improving' | 'declining' | 'steady' between the first and latest week's median."""
    if first is None or last is None:
        return None
    d = last - first
    if abs(d) < tolerance:
        return "steady"
    return "improving" if (d < 0) == (better == "lower") else "declining"
