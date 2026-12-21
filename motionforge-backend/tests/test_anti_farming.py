"""Anti-farming (2026-12-06, E2E finding 1): seven tiny 5-rep sets earned 2,600 XP and three badges in 40 minutes.
Now workout counts are TRAINING DAYS, and the base XP + perfect-session bonus are paid once per exercise per local day.
Awards earned under the old rule are kept (badges / challenges go only when their qualifying session is deleted)."""
from datetime import date, datetime, timedelta

from sqlalchemy import text

from app.gamification import catalog as C
from app.gamification import engine as E
from tests.test_gamification import NOW, events, fact, me, post, reps
from tests.conftest import make_record

D0 = date(2026, 12, 7)                     # a Monday


def test_many_sets_on_one_day_are_one_workout_for_badges():
    exs = ["squat", "pushup", "dumbbell_bicep_curl", "dumbbell_side_bend", "dumbbell_shoulder_press", "squat", "pushup"]
    st = E.badge_states([fact(i, D0, ex=e, score=99) for i, e in enumerate(exs)], D0)
    assert st["first_session"]["met"] and st["ten_sessions"]["progress"] == 1
    assert not st["week_warrior"]["met"] and st["week_warrior"]["progress"] == 1
    assert not st["form_master"]["met"] and st["form_master"]["progress"] == 1
    assert st["all_rounder"]["met"]                                    # variety is still rewarded


def test_five_days_in_a_week_and_seven_good_days_in_a_row():
    week = E.badge_states([fact(i, D0 + timedelta(days=i)) for i in range(5)], D0 + timedelta(days=4))
    assert week["week_warrior"]["met"]
    run = E.badge_states([fact(i, D0 + timedelta(days=i), score=90) for i in range(7)], D0 + timedelta(days=6))
    assert run["form_master"]["met"]
    broken = [fact(i, D0 + timedelta(days=i), score=90) for i in range(7)] + [fact(9, D0 + timedelta(days=3), score=40)]
    assert not E.badge_states(broken, D0 + timedelta(days=6))["form_master"]["met"]      # that day's mean drops ≤ 85


def test_workout_challenges_count_days():
    same_day = [fact(i, D0, score=95) for i in range(6)]
    assert E.challenge_progress(C.CHALLENGE_BY_KEY["consistency_5"], same_day, 5)[0] == 1
    assert E.challenge_progress(C.CHALLENGE_BY_KEY["quality_3"], same_day, 3)[0] == 1


def test_base_and_perfect_bonus_once_per_exercise_per_day(client, user, db):
    u, h = user
    day = NOW - timedelta(hours=6)
    for i in range(3):                                                   # 3 one-set squat sessions, 5 reps at 99 %
        post(client, h, make_record(day + timedelta(minutes=5 * i), reps=reps(5, 99), accuracy=99, active_seconds=25))
    post(client, h, make_record(day + timedelta(minutes=20), exercise="pushup", reps=reps(5, 99), accuracy=99, active_seconds=25))
    rows = db.execute(text("SELECT breakdown FROM xp_events WHERE user_id = :u AND source = 'session' ORDER BY created_at"),
                      {"u": u.id}).scalars().all()
    got = [(b["base"], b["perfect_session_xp"]) for b in rows]
    assert got == [(50, 100), (0, 0), (0, 0), (50, 100)], got        # squat once, push-up once


def test_badges_earned_under_the_old_rule_are_kept(client, user, db):
    u, h = user
    day = NOW - timedelta(hours=6)
    body = post(client, h, make_record(day, reps=reps(5, 99), accuracy=99))
    sid = body["id"]
    # an old-rule award: Week Warrior already earned from this one session
    db.execute(text("INSERT INTO user_badges (id, user_id, badge_key, earned_at, session_id) "
                    "VALUES (gen_random_uuid(), :u, 'week_warrior', now(), :s)"), {"u": u.id, "s": sid})
    db.commit()
    post(client, h, make_record(day + timedelta(minutes=30), exercise="pushup", reps=reps(5, 99), accuracy=99))   # a full sync runs
    m = me(client, h)
    ww = next(b for b in m["badges"] if b["key"] == "week_warrior")
    assert ww["earned"], "a badge earned earlier is never taken away by the new counting"
    assert ("badge", "week_warrior") not in {(e[0], e[1]) for e in events(db, u.id) if e[0] == "revoke"}
    assert C.BADGE_BY_KEY["week_warrior"]["description"] == "Work out on 5 days in one week (Mon–Sun)"
