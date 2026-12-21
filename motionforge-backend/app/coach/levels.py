"""Weekly levels (Checkpoint 6b) — pure. DESIGN CHOICES (the session counts follow the agreed MVP; WHO 2020's
"150-300 min of moderate-intensity … physical activity" a week is the background, not a claim of compliance):

  start   3 sessions a week, 2 sets, a rest day between sessions (Mon · Wed · Fri)
  build   4 sessions a week, 3 sets
  strong  5 sessions a week, 3–4 sets (the plan's own body-part split: Gym upper / lower, Athlete A / B / C)

Training days (2026-12-09): the user picks their own workout days (profile.workout_plan.training_days, 1–6 days).
A level change no longer changes the days: it changes the sets only, and the week's planned sessions = the user's
days. `sessions` below is only the first level's mapping from an older plan's day count.

Who: only users with the nutrition layer ON and the Guided style. Everyone else keeps their plan as it is.
The first level comes from the plan's current days (≤ 3 → start, 4 → build, ≥ 5 → strong): no reset, no surprise.
"""
from __future__ import annotations

ORDER = ("start", "build", "strong")
LEVELS = {
    "start": dict(n=1, sessions=3, sets=(2, 2), label="Start"),
    "build": dict(n=2, sessions=4, sets=(3, 3), label="Build"),
    "strong": dict(n=3, sessions=5, sets=(3, 4), label="Strong"),
}


def from_days(days_per_week: int | None) -> str:
    d = int(days_per_week or 4)
    return "start" if d <= 3 else "build" if d == 4 else "strong"


def effective(saved: str | None, days_per_week: int | None) -> tuple[str, str]:
    """(level, where it came from: 'saved' | 'plan_days')."""
    return (saved, "saved") if saved in LEVELS else (from_days(days_per_week), "plan_days")


def sets_text(level: str) -> str:
    """"2 sets per exercise" / "3–4 sets per exercise"."""
    lo, hi = LEVELS[level]["sets"]
    return f"{lo if lo == hi else f'{lo}–{hi}'} sets per exercise"


def number(level: str) -> int:
    return LEVELS[level]["n"]


def by_number(n: int) -> str:
    return ORDER[n - 1]


def step(level: str, delta: int) -> str | None:
    """One level up (+1) or down (−1); None past the ends."""
    i = ORDER.index(level) + delta
    return ORDER[i] if 0 <= i < len(ORDER) else None


def sets_for(level: str, plan_sets: int) -> int:
    lo, hi = LEVELS[level]["sets"]
    return min(max(plan_sets, lo), hi)
