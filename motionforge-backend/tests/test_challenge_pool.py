"""D-6: weekly challenges only ever use exercises the user can select in the app."""
from datetime import date, timedelta

from app.gamification import catalog as C
from app.gamification import engine as E


def test_assignable_catalog_uses_selectable_exercises_only():
    for ex, chs in E.EX_CHALLENGES.items():
        assert ex in C.SELECTABLE_EXERCISES
        assert all(c["exercise"] == ex for c in chs)
    assert set(C.SELECTABLE_EXERCISES) == set(C.ALL_ROUNDER_EXERCISES)
    assert "deadlift" not in C.SELECTABLE_EXERCISES and "hip_thrust" not in C.SELECTABLE_EXERCISES


def test_every_assigned_challenge_is_selectable():
    pools = [set(), {"deadlift"}, {"hip_thrust"}, {"deadlift", "hip_thrust"}, {"deadlift", "squat"},
             set(C.SELECTABLE_EXERCISES) | {"deadlift", "hip_thrust"}]
    ws0 = date(2026, 10, 12)
    for u in range(40):
        for w in range(6):
            for pool in pools:
                for before in (0, 5):
                    for ch in E.assign_week(f"user-{u}", ws0 + timedelta(weeks=w), pool, before):
                        ex = C.CHALLENGE_BY_KEY[ch["key"]].get("exercise")
                        assert ex is None or ex in C.SELECTABLE_EXERCISES, (u, w, pool, ch["key"])


def test_hidden_only_pool_falls_back_to_squat():
    keys = [c["key"] for c in E.assign_week("u1", date(2026, 10, 12), {"deadlift", "hip_thrust"}, 5)]
    assert any(C.CHALLENGE_BY_KEY[k].get("exercise") == "squat" for k in keys)
