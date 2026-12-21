"""Journey maths — pure, no database. Sources: ml-pipeline/food/nutrition/targets_sources.md.

Workout calories (S10, S11): kcal = MET × kg × active hours, MET from the 2024 Adult Compendium.
Shown on their own — never added to the food budget (the activity level already covers a normal week).
"""
from __future__ import annotations

from datetime import date, timedelta

# S10  2024 Adult Compendium of Physical Activities — the GENERAL ends of the ranges in app/analytics/calories.py, which
# is the one calculation every screen uses now (Journey too, via journey_service.workouts). Kept for the S10 tests.
from app.analytics import calories as _cal  # noqa: E402

MET_BODYWEIGHT = _cal.BODYWEIGHT["met"][0]   # 02056 "Body weight resistance exercises (e.g., squat, lunge, push-up, crunch), general"
MET_DUMBBELL = _cal.DUMBBELL["met"][0]       # 02054 "Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance"
MET = {e: r["met"][0] for e, r in _cal.MET_RANGE.items()}
MET_CODE = {MET_BODYWEIGHT: "02056", MET_DUMBBELL: "02054"}


def workout_kcal(exercise: str, weight_kg: float, active_seconds: int | float) -> float | None:
    """S11 at the general MET (no pace): 1 MET = 1 kcal / kg / hour. Screens use calories.session_kcal_whole instead."""
    met = MET.get(exercise)
    if met is None or not weight_kg or not active_seconds:
        return None if met is None else 0.0
    return met * weight_kg * (active_seconds / 3600)


def moving_average(points: list[tuple[date, float]], days: int = 7) -> list[tuple[date, float]]:
    """For each logged day: the mean of the logs in the `days` days ending that day (gaps are not filled)."""
    pts = sorted(points)
    out = []
    for d, _ in pts:
        window = [kg for dd, kg in pts if d - timedelta(days=days - 1) <= dd <= d]
        out.append((d, round(sum(window) / len(window), 2)))
    return out


def weekly_rate_pct(points: list[tuple[date, float]], today: date, days: int = 14) -> float | None:
    """Weight change per week as % of body weight, from a least-squares line over the last `days` days.
    None with fewer than 2 logs or a span under 5 days (not enough to call a trend)."""
    pts = [(d, kg) for d, kg in points if today - timedelta(days=days - 1) <= d <= today]
    if len(pts) < 2:
        return None
    xs = [(d - pts[0][0]).days for d, _ in pts]
    if max(xs) - min(xs) < 5:
        return None
    ys = [kg for _, kg in pts]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx      # kg / day
    return round(slope * 7 / my * 100, 2)


def week_start(d: date) -> date:
    """The local Monday of a date."""
    return d - timedelta(days=d.weekday())
