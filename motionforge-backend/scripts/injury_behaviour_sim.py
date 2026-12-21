"""Injury tracker behaviour test (B7) on SIMULATED sessions — no database, the real tracker (app/injury/tracker.py).

Scenario (DESIGN CHOICE for the test): one squat session a day, front view, 16 reps of 2.1 s, 150 s active.
  days 1–12   day k has k knee-caving reps (2 s past the limit each), in runs of 3 with a clean rep between runs
              (up to 4 runs = 4 "3 in a row" flags) → knee errors increase
  days 13–20  the worst level held (12 caving reps a day)
  days 21–45  clean sessions
Each day the 14-day summary is computed at the end of that day. Prints a markdown table (used in the report):

  venv/Scripts/python scripts/injury_behaviour_sim.py
"""
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.injury import tracker  # noqa: E402

START = datetime(2026, 11, 1, 10, 0, tzinfo=timezone.utc)
RAMP_DAYS, HOLD_DAYS, CLEAN_DAYS, REPS = 12, 8, 25, 16


def caving(day: int) -> int:
    return min(day, RAMP_DAYS) if day <= RAMP_DAYS + HOLD_DAYS else 0


def session(day: int) -> dict:
    k = caving(day)
    slots = [i for i in range(REPS) if i % 4 != 3][:k]          # runs of 3, a clean rep between runs
    reps = [dict(valid=True, duration_ms=2100, errors=[dict(key="knee_valgus", duration_ms=2000)] if i in slots else [])
            for i in range(REPS)]
    return dict(id=f"d{day}", started_at=(START + timedelta(days=day - 1)).isoformat(), active_seconds=150,
                exercise_type="squat", camera_view="front", reps=reps)


def run() -> list[dict]:
    rows, sessions = [], []
    for day in range(1, RAMP_DAYS + HOLD_DAYS + CLEAN_DAYS + 1):
        sessions.append(session(day))
        now = START + timedelta(days=day - 1, hours=12)
        s = tracker.build_injury_summary(sessions, now=now.isoformat(), today=now.date())
        k = s["regions"]["knee"]
        rows.append(dict(day=day, caving_reps=caving(day), session_score=tracker.session_scores(sessions[-1])["regions"]["knee"]["score"],
                         knee=k["score"], level=k["level"], status=s["status"]))
    return rows


if __name__ == "__main__":
    print("| Day | Knee-caving reps (of 16) | That session's knee score | 14-day knee score | Level |")
    print("|---|---|---|---|---|")
    for r in run():
        print(f"| {r['day']} | {r['caving_reps']} | {r['session_score']} | {r['knee'] if r['knee'] is not None else '–'} | "
              f"{r['level'] or 'not enough data'} |")
