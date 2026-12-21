"""Gamification: level math, session XP + eligibility, idempotency, badges, weekly challenges,
streaks, leaderboard (privacy, ties, trend, opt-out, demo), deletion, ownership."""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.gamification import catalog as C
from app.gamification import engine as E
from app.gamification import service as G
from tests.conftest import make_record, make_user

NOW = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)   # naive UTC for make_record strings
NOW_UTC = NOW.replace(tzinfo=timezone.utc)


def rep(acc=95.0, valid=True, errors=(), reason="partial_range"):
    return {"valid": valid, "accuracy_score": acc, "rejected_reason": None if valid else reason,
            "errors": [{"key": k, "first_ms": 100, "peak_severity": 1.2, "duration_ms": 300} for k in errors]}


def reps(n, acc=95.0, **kw):
    out = [rep(acc, **kw) for _ in range(n)]
    for i, r in enumerate(out):
        if r["valid"]:
            r["rep_number"] = i + 1
    return out


def post(client, h, rec):
    r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert r.status_code in (200, 201), r.text
    return r.json()


def me(client, h, tz="UTC"):
    r = client.get(f"/api/v1/gamification/me?tz={tz}", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def events(db, uid):
    return db.execute(text("SELECT source, source_id, amount FROM xp_events WHERE user_id = :u ORDER BY created_at, source"),
                      {"u": uid}).all()


def fact(i, day, ex="squat", score=92.0, valid=8, acc=95.0, errors=()):
    t = datetime.combine(day, datetime.min.time()) + timedelta(hours=10, minutes=i)
    return E.Fact(id=f"s{i}", exercise=ex, started_at=t, ended_at=t + timedelta(minutes=5), local_date=day, score=score,
                  reps=[E.Rep(True, acc, tuple(errors)) for _ in range(valid)])


# ── level math ───────────────────────────────────────────────────────────────
def test_level_formula():
    assert [C.total_xp_for_level(L) for L in (1, 2, 3, 4, 5, 10)] == [0, 500, 1100, 1800, 2600, 8100]
    assert [C.level_for_xp(x) for x in (0, 499, 500, 1099, 1100, 2599, 2600, 8099, 8100)] == [1, 1, 2, 2, 3, 4, 5, 9, 10]
    for L in range(1, 120):                                    # exact at every threshold, no cap
        assert C.level_for_xp(C.total_xp_for_level(L)) == L
        assert C.level_for_xp(C.total_xp_for_level(L) - 1) == max(1, L - 1)
    assert [C.level_title(L) for L in (1, 4, 5, 9, 10, 14, 15, 19, 20, 29, 30, 99)] == [
        "Beginner", "Beginner", "Active Mover", "Active Mover", "Fitness Enthusiast", "Fitness Enthusiast",
        "Form Specialist", "Form Specialist", "Movement Master", "Movement Master", "MotionForge Elite", "MotionForge Elite"]


# ── session XP ───────────────────────────────────────────────────────────────
def test_session_xp_sds_case_and_eligibility():
    # SDS Table 5.7: 8 valid reps ≥ 90%, score 92, the set had errors → 50 + 40 + 0 + 100 = 190
    rec = {"status": "completed", "accuracy_avg": 92, "reps": reps(7) + [rep(95, errors=("knee_valgus",))]}
    amount, bd = E.compute_session_xp(rec)
    assert amount == 190 and bd == {"base": 50, "rep_xp": 40, "perfect_set_xp": 0, "perfect_session_xp": 100, "eligible": True}
    for outcome in ("needs_work", "wrong_exercise", "no_movement", "too_short"):
        assert E.compute_session_xp({"outcome": outcome, "accuracy_avg": 92, "reps": reps(8)})[0] == 0
    assert E.compute_session_xp({"status": "incomplete", "accuracy_avg": 92, "reps": reps(8)})[0] == 0
    # rejected (and mismatch → rejected different_movement) reps never earn
    r = {"status": "completed", "accuracy_avg": 60, "reps": reps(2) + reps(6, 99, valid=False, reason="different_movement")}
    assert E.compute_session_xp(r)[0] == 50 + 10
    # < 5 valid reps: no perfect set / perfect session even with score 100 and no errors
    assert E.compute_session_xp({"status": "completed", "accuracy_avg": 100, "reps": reps(4, 100)})[0] == 50 + 20
    assert E.compute_session_xp({"status": "completed", "accuracy_avg": 100, "reps": reps(5, 100)})[0] == 50 + 25 + 20 + 100
    # rep cap: 50 reps earn rep XP (250 max)
    assert E.compute_session_xp({"status": "completed", "accuracy_avg": 95, "reps": reps(80)})[1]["rep_xp"] == 250


def test_daily_session_xp_cap():
    amount, bd = E.compute_session_xp(fact(1, date(2026, 10, 1)), day_used=1400)
    assert amount == 100 and bd["capped"] and bd["uncapped"] == 50 + 40 + 20 + 100


def test_daily_cap_through_the_save_path(client, user, db):
    u, h = user
    day = NOW - timedelta(hours=8)
    # 5 DIFFERENT exercises (base / perfect bonus are once per exercise per day since 2026-12-06): 5 × 420 = 2,100 > 1,500
    for i, ex in enumerate(["squat", "pushup", "dumbbell_bicep_curl", "dumbbell_side_bend", "dumbbell_shoulder_press"]):
        post(client, h, make_record(day + timedelta(minutes=10 * i), exercise=ex, reps=reps(50, 99), accuracy=99))
    sess = db.execute(text("SELECT amount, breakdown FROM xp_events WHERE user_id = :u AND source = 'session' ORDER BY created_at"),
                      {"u": u.id}).all()
    assert [a for a, _ in sess] == [420, 420, 420, 240, 0]
    assert sess[3][1]["capped"] and sess[4][1]["capped"]


# ── first session end to end (manual test G-2) ───────────────────────────────
def test_first_session_awards_190_plus_first_session_badge(client, user, db):
    u, h = user
    quiet_week(db, u.id)
    rec = make_record(NOW - timedelta(hours=1), accuracy=92,
                      reps=reps(7, 95) + [{**rep(95, errors=("knee_valgus_left",)), "rep_number": 8}])
    body = post(client, h, rec)
    ge = body["gamification_events"]
    assert ge["xp_earned"] == 190 and ge["total_xp_earned"] == 290
    assert ge["breakdown"] == {"base": 50, "rep_xp": 40, "perfect_set_xp": 0, "perfect_session_xp": 100}
    assert [b["key"] for b in ge["new_badges"]] == ["first_session"]
    assert ge["level_before"] == 1 and ge["level_after"] == 1 and not ge["leveled_up"]
    m = me(client, h)
    assert m["xp_points"] == 290 and m["level"] == 1 and m["level_title"] == "Beginner"
    assert m["xp_into_level"] == 290 and m["xp_level_span"] == 500 and m["xp_to_next_level"] == 210
    assert m["badges_earned"] == 1 and len(m["active_challenges"]) == 1      # pinned by quiet_week
    # reopening the summary (GET) shows the same events
    again = client.get(f"/api/v1/sessions/{body['id']}", headers=h).json()["gamification_events"]
    assert again["xp_earned"] == 190 and [b["key"] for b in again["new_badges"]] == ["first_session"]


def test_level_up_reported_on_the_session_that_crossed_it(client, user, db):
    u, h = user
    t = NOW - timedelta(days=3)
    quiet_week(db, u.id, when=t)
    post(client, h, make_record(t, reps=reps(30, 92), accuracy=92, exercise="pushup"))        # 50 + 150 + 20 + 100 = 320 + 100 badge
    ge = post(client, h, make_record(t + timedelta(hours=1), reps=reps(30, 92), accuracy=92, exercise="pushup"))["gamification_events"]
    assert ge["level_before"] == 1 and ge["level_after"] == 2 and ge["leveled_up"] and ge["level_title"] == "Beginner"


def test_non_completed_sessions_earn_nothing(client, user, db):
    u, h = user
    body = post(client, h, make_record(NOW - timedelta(hours=2), reps=[], accuracy=None, outcome="wrong_exercise"))
    assert body["gamification_events"]["eligible"] is False and body["gamification_events"]["xp_earned"] == 0
    post(client, h, make_record(NOW - timedelta(hours=1), reps=reps(5, 99, valid=False), outcome="needs_work"))
    m = me(client, h)
    assert m["xp_points"] == 0 and m["badges_earned"] == 0 and m["total_sessions"] == 0
    assert all(c["progress"] == 0 for c in m["active_challenges"])
    assert [e for e in events(db, u.id)] == []


# ── idempotency ──────────────────────────────────────────────────────────────
def test_same_session_twice_and_backfill_twice_award_once(client, user, db):
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    import backfill_gamification as bf
    u, h = user
    rec = make_record(NOW - timedelta(hours=3))
    post(client, h, rec)
    post(client, h, rec)
    assert sum(1 for e in events(db, u.id) if e[0] in ("session", "backfill")) == 1
    before = events(db, u.id)
    from app.users.models import User
    bf.backfill(db, [db.get(User, u.id)])
    bf.backfill(db, [db.get(User, u.id)])
    assert events(db, u.id) == before


def test_backfill_of_history_written_before_gamification(client, user, db):
    """Sessions stored without any award (e.g. saved before migration 009) are backfilled with
    historical dates; the badges get the qualifying session's date."""
    u, h = user
    for i in range(3):
        post(client, h, make_record(NOW - timedelta(days=10 - i)))
    db.execute(text("DELETE FROM xp_events; DELETE FROM user_badges; DELETE FROM user_challenges; DELETE FROM gamification_profiles"))
    db.commit()
    from app.users.models import User
    G.rebuild_profile(db, db.get(User, u.id))
    db.commit()
    rows = events(db, u.id)
    assert sum(1 for e in rows if e[0] == "backfill") == 3 and not any(e[0] == "session" for e in rows)
    earned = db.execute(text("SELECT earned_at FROM user_badges WHERE user_id = :u AND badge_key = 'first_session'"), {"u": u.id}).scalar()
    assert earned < NOW_UTC - timedelta(days=9)


# ── badges ───────────────────────────────────────────────────────────────────
def _met(facts, today=date(2026, 10, 31)):
    return {k for k, s in E.badge_states(facts, today).items() if s["met"]}


def test_badges_just_below_and_at_threshold():
    d0 = date(2026, 9, 1)
    days = [d0 + timedelta(days=i) for i in range(12)]
    # ten_sessions / first_session
    assert "ten_sessions" not in _met([fact(i, days[i]) for i in range(9)])
    assert "ten_sessions" in _met([fact(i, days[i]) for i in range(10)])
    assert _met([]) == set()
    # perfect_form: score ≥ 95 with ≥ 5 valid reps
    assert "perfect_form" not in _met([fact(0, d0, score=94.9)])
    assert "perfect_form" not in _met([fact(0, d0, score=99, valid=4)])
    assert "perfect_form" in _met([fact(0, d0, score=95, valid=5)])
    # no_knee_valgus: 50 clean valid squat reps, cumulative; valgus reps and other exercises don't count
    below = [fact(0, d0, valid=25), fact(1, d0, valid=24), fact(2, d0, valid=30, errors=("knee_valgus_right",)),
             fact(3, d0, ex="pushup", valid=30)]
    assert "no_knee_valgus" not in _met(below)
    st = E.badge_states(below + [fact(4, d0 + timedelta(days=1), valid=1)], date(2026, 10, 31))
    assert st["no_knee_valgus"]["met"] and st["no_knee_valgus"]["qualifying"].id == "s4"
    # streak_master: 7 consecutive days
    assert "streak_master" not in _met([fact(i, days[i]) for i in range(6)])
    assert "streak_master" in _met([fact(i, days[i]) for i in range(7)])
    # week_warrior: 5 in one Mon–Sun week (2026-09-07 is a Monday)
    mon = date(2026, 9, 7)
    assert "week_warrior" not in _met([fact(i, mon + timedelta(days=i)) for i in range(4)] + [fact(9, mon + timedelta(days=7))])
    assert "week_warrior" in _met([fact(i, mon + timedelta(days=i % 7)) for i in range(5)])
    # century: 100 valid reps
    assert "century" not in _met([fact(0, d0, valid=99)])
    assert "century" in _met([fact(0, d0, valid=60), fact(1, d0, valid=40)])
    # all_rounder: each selectable exercise (hidden ones don't count and aren't needed)
    allx = list(C.ALL_ROUNDER_EXERCISES)
    almost = [fact(i, d0, ex=e) for i, e in enumerate(allx[:-1])] + [fact(8, d0, ex="deadlift"), fact(9, d0, ex="hip_thrust")]
    assert "all_rounder" not in _met(almost)
    assert "all_rounder" in _met(almost + [fact(10, d0, ex=allx[-1])])


def test_form_master_needs_7_in_a_row_and_resets():
    d = [date(2026, 9, 1) + timedelta(days=i) for i in range(20)]
    six_then_reset = [fact(i, d[i], score=90) for i in range(6)] + [fact(6, d[6], score=85)] + \
                     [fact(7 + i, d[7 + i], score=90) for i in range(6)]
    st = E.badge_states(six_then_reset, d[19])
    assert not st["form_master"]["met"] and st["form_master"]["progress"] == 6
    assert E.badge_states(six_then_reset + [fact(19, d[19], score=86)], d[19])["form_master"]["met"]


def test_badge_awarded_once_with_its_xp(client, user, db):
    u, h = user
    for i in range(3):                                     # 3 different days: workouts count training days (2026-12-06)
        post(client, h, make_record(NOW - timedelta(days=2 + i)))
    rows = events(db, u.id)
    assert [e for e in rows if e[0] == "badge"] == [("badge", "first_session", 100)]
    m = me(client, h)
    first = next(b for b in m["badges"] if b["key"] == "first_session")
    ten = next(b for b in m["badges"] if b["key"] == "ten_sessions")
    assert first["earned"] and first["earned_at"] and ten["progress"] == 3 and ten["progress_percent"] == 30.0
    assert ten["remaining_text"] == "Work out on 7 more days"


def test_next_badge_message_matches_its_bar(client, user, db):
    """32/50 clean squats → the bar shows 64% and the message says 18 more, not "3 more"."""
    u, h = user
    quiet_week(db, u.id)
    post(client, h, make_record(NOW - timedelta(hours=2), reps=reps(32, 45), accuracy=45))
    m = me(client, h)
    nb = m["next_badge"]
    assert (nb["key"], nb["progress"], nb["target"], nb["progress_percent"]) == ("no_knee_valgus", 32, 50, 64.0)
    assert m["suggestion_message"] == "Complete 18 more clean squats to earn the No Knee Valgus badge and 500 XP"


def test_new_user_state(client, user):
    _, h = user
    m = me(client, h)
    assert (m["level"], m["xp_points"], m["level_title"], m["badges_earned"], m["badges_total"]) == (1, 0, "Beginner", 0, 9)
    assert len(m["active_challenges"]) == 3 and all(b["progress"] == 0 for b in m["badges"])
    assert m["suggestion_message"] == "Complete your first workout to earn 100 XP and your first badge"
    assert m["current_streak"] == 0


# ── weekly challenges ────────────────────────────────────────────────────────
def test_assignment_is_deterministic_and_shaped():
    ws = date(2026, 10, 12)
    a = E.assign_week("user-1", ws, {"squat", "pushup"}, 10)
    assert a == E.assign_week("user-1", ws, {"squat", "pushup"}, 10)
    keys = [x["key"] for x in a]
    assert len(set(keys)) == 3
    assert C.CHALLENGE_BY_KEY[keys[0]]["exercise"] in {"squat", "pushup"}
    assert keys[1] in C.CONSISTENCY_CHALLENGES
    assert keys[2] == "quality_3" or C.CHALLENGE_BY_KEY[keys[2]]["group"] == "form"
    # nothing done yet → squat
    assert C.CHALLENGE_BY_KEY[E.assign_week("user-2", ws, set(), 0)[0]["key"]]["exercise"] == "squat"
    # never the same set two weeks running
    for u in range(40):
        for w in range(6):
            wk = ws + timedelta(days=7 * w)
            prev = [x["key"] for x in E.assign_week(f"u{u}", wk - timedelta(days=7), {"squat"}, 10)]
            assert set(x["key"] for x in E.assign_week(f"u{u}", wk, {"squat"}, 10, prev)) != set(prev)


def test_new_users_get_easier_targets():
    ws = date(2026, 10, 12)
    for u in range(20):
        hard = E.assign_week(f"u{u}", ws, {"squat"}, 3)
        easy = E.assign_week(f"u{u}", ws, {"squat"}, 2)
        assert [x["key"] for x in hard] == [x["key"] for x in easy]
        assert [x["target"] for x in easy] == [max(1, round(x["target"] * 0.6)) for x in hard]


def test_no_lunge_anywhere():
    import json
    blob = json.dumps([C.CHALLENGES, C.BADGES]).lower()
    assert "lunge" not in blob


def quiet_week(db, uid, tz="UTC", when=None):
    """Pin this week's challenges to one that can't complete, so XP totals in a test are exact
    (a new user's 60% targets would otherwise let a first good session finish a challenge)."""
    _set_week(db, uid, E.week_start(G._local_date(when or NOW, tz)), "consistency_5", 999)


def _set_week(db, uid, ws, key, target, status="active"):
    db.execute(text("INSERT INTO user_challenges (user_id, challenge_key, week_start, target, progress, xp_reward, status) "
                    "VALUES (:u, :k, :w, :t, 0, :x, :s) ON CONFLICT DO NOTHING"),
               {"u": uid, "k": key, "w": ws, "t": target, "x": C.CHALLENGE_BY_KEY[key]["xp_reward"], "s": status})
    db.commit()


def test_challenge_completion_awards_once_and_expires_after_the_week(client, user, db):
    u, h = user
    tz = "Asia/Karachi"
    ws = E.week_start(G._local_date(NOW, tz))
    _set_week(db, u.id, ws, "volume_150", 12)
    # a stale challenge from two weeks ago that was never finished
    _set_week(db, u.id, ws - timedelta(days=14), "quality_3", 3)
    t = NOW - timedelta(minutes=30)
    post(client, h, make_record(t, tz=tz, reps=reps(8)))
    post(client, h, make_record(t + timedelta(minutes=5), tz=tz, reps=reps(8)))         # 16 ≥ 12 → completed
    post(client, h, make_record(t + timedelta(minutes=10), tz=tz, reps=reps(8)))
    assert len([e for e in events(db, u.id) if e[0] == "challenge"]) == 1
    rows = dict(db.execute(text("SELECT challenge_key, status FROM user_challenges WHERE user_id = :u"), {"u": u.id}).all())
    assert rows["volume_150"] == "completed" and rows["quality_3"] == "expired"
    ch = client.get(f"/api/v1/gamification/challenges?tz={tz}", headers=h).json()
    assert [c["title"] for c in ch["completed_this_month"]] == ["Volume Week"]
    assert [c["key"] for c in ch["active"]] == ["volume_150"] and ch["active"][0]["hint"] == "Completed"
    assert 2 <= len(ch["upcoming"]) <= 3


def test_week_boundary_is_local_karachi():
    # Sunday 23:30 Karachi belongs to that week; Monday 00:30 Karachi to the next
    sun = datetime(2026, 10, 18, 18, 30)       # = 23:30 PKT Sunday
    mon = datetime(2026, 10, 18, 19, 30)       # = 00:30 PKT Monday
    assert G._local_date(sun, "Asia/Karachi") == date(2026, 10, 18)
    assert E.week_start(G._local_date(mon, "Asia/Karachi")) == date(2026, 10, 19)
    # the challenge for the week of the 12th is over at Monday 00:00 Karachi
    week_end = G._utc(date(2026, 10, 19), G._zone("Asia/Karachi"))
    assert week_end == datetime(2026, 10, 18, 19, 0, tzinfo=timezone.utc)


# ── streak ───────────────────────────────────────────────────────────────────
def test_streak_follows_local_days(client, user):
    _, h = user
    tz = "Asia/Karachi"
    today_pk = G._local_date(NOW, tz)
    # 00:30 Karachi today = 19:30 UTC yesterday — it still counts for the Karachi day
    t = datetime.combine(today_pk, datetime.min.time()) - timedelta(hours=4, minutes=30)
    for d in (2, 1):
        post(client, h, make_record(t - timedelta(days=d), tz=tz))
    post(client, h, make_record(t, tz=tz))
    if t > NOW:
        pytest.skip("too early in the Karachi day for this check")
    m = me(client, h, tz)
    assert m["current_streak"] == 3 and m["best_streak"] == 3


# ── leaderboard ──────────────────────────────────────────────────────────────
def _named(db, uid, name):
    db.execute(text("INSERT INTO profiles (user_id, full_name) VALUES (:u, :n)"), {"u": uid, "n": name})
    db.commit()


def _board(client, h, period="week", **kw):
    q = "&".join(f"{k}={v}" for k, v in kw.items())
    r = client.get(f"/api/v1/gamification/leaderboard?period={period}&{q}", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_leaderboard_privacy_ties_and_opt_out(client, db):
    (a, ha), (b, hb), (c, hc) = make_user("zain@x.io"), make_user("sara@x.io"), make_user("omar@x.io")
    _named(db, a.id, "Zain Hamza Ahmed")
    _named(db, b.id, "Sara Khan")
    _named(db, c.id, "omar")
    for x in (a, b, c):
        quiet_week(db, x.id)
    t = NOW - timedelta(minutes=50)
    post(client, ha, make_record(t))                    # 70 + 100 badge = 170
    post(client, hb, make_record(t + timedelta(minutes=5)))      # same XP, later → ranked after, same rank
    post(client, hc, make_record(t + timedelta(minutes=10), reps=reps(10, 99), accuracy=99))   # more XP
    lb = _board(client, ha)
    names = [(r["rank"], r["display_name"], r["initials"]) for r in lb["rows"]]
    assert names == [(1, "Omar", "O"), (2, "Zain A.", "ZA"), (2, "Sara K.", "SK")]
    raw = str(lb).lower()
    for leak in ("@", "hamza", "ahmed", "khan", str(a.id), "email", "user_id"):
        assert leak not in raw, leak
    assert lb["me"]["rank"] == 2 and lb["me"]["percentile"] is None and lb["ranked_users"] == 3
    me_row = next(r for r in lb["rows"] if r["is_you"])
    assert me_row["xp"] == lb["me"]["xp"] and me_row["level"] == lb["me"]["level"] == me(client, ha)["level"]
    # rows' levels follow the formula from each user's TOTAL xp
    for r in lb["rows"]:
        assert r["level"] == C.level_for_xp(r["xp"])          # one period of history = the total here
    # opt out: gone from everyone else's list, own card says hidden
    assert client.put("/api/v1/users/me/leaderboard", json={"show": False}, headers=hc).status_code == 200
    assert [r["display_name"] for r in _board(client, ha)["rows"]] == ["Zain A.", "Sara K."]
    mine = _board(client, hc)["me"]
    assert mine["hidden"] and mine["rank"] is None
    assert client.get("/api/v1/users/me", headers=hc).json()["show_on_leaderboard"] is False
    client.put("/api/v1/users/me/leaderboard", json={"show": True}, headers=hc)
    assert _board(client, ha)["rows"][0]["display_name"] == "Omar"


def test_leaderboard_periods_trend_zero_xp_and_demo(client, db):
    (a, ha), (b, hb) = make_user(), make_user()
    demo, hd = make_user("demo@motionforge.local")
    _named(db, a.id, "Ali Raza")
    _named(db, b.id, "Bilal Tariq")
    last_month = NOW - timedelta(days=40)
    quiet_week(db, a.id, when=last_month)
    for x in (a, b, demo):
        quiet_week(db, x.id)
    post(client, ha, make_record(last_month, reps=reps(30, 99), accuracy=99))
    post(client, hb, make_record(NOW - timedelta(minutes=20)))
    post(client, hd, make_record(NOW - timedelta(minutes=10), reps=reps(50, 99), accuracy=99))
    week = _board(client, ha, "week")
    assert [r["display_name"] for r in week["rows"]] == ["Bilal T."]            # Ali: 0 XP this week → not ranked
    assert week["me"]["rank"] is None and week["me"]["xp"] == 0
    allt = _board(client, ha, "all")
    assert [r["display_name"] for r in allt["rows"]] == ["Ali R.", "Bilal T."]  # demo account never shown
    assert allt["rows"][0]["trend"] == "same" and allt["rows"][1]["trend"] == "new"
    # the demo account sees a demo-only board with itself in it
    d = _board(client, hd, "all")
    assert d["demo"] and [r["is_you"] for r in d["rows"]] == [True]


def test_leaderboard_percentile_and_paging(client, db):
    users = [make_user() for _ in range(12)]
    for i, (u, h) in enumerate(users):
        _named(db, u.id, f"User{i} Test")
        quiet_week(db, u.id)
        post(client, h, make_record(NOW - timedelta(minutes=60 - i), reps=reps(10 + i, 99), accuracy=99))
    lb = _board(client, users[0][1], "week", limit=5)
    assert lb["ranked_users"] == 12 and len(lb["rows"]) == 5 and lb["has_more"]
    assert lb["me"]["rank"] == 12 and lb["me"]["percentile"] == 100      # outside the page — still ranked
    assert _board(client, users[-1][1], "week")["me"]["percentile"] == 9  # ceil(1/12·100)
    page2 = _board(client, users[0][1], "week", limit=5, offset=5)
    assert [r["rank"] for r in page2["rows"]] == [6, 7, 8, 9, 10]


# ── deletion ─────────────────────────────────────────────────────────────────
def test_delete_revokes_xp_badges_and_challenge(client, user, db):
    u, h = user
    ws = E.week_start(G._local_date(NOW, "UTC"))
    _set_week(db, u.id, ws, "volume_150", 10)
    body = post(client, h, make_record(NOW - timedelta(minutes=30)))    # 10 valid → completes volume (target 10)
    assert me(client, h)["xp_points"] == 70 + 100 + 250
    assert client.delete(f"/api/v1/sessions/{body['id']}", headers=h).status_code == 204
    rows = events(db, u.id)
    assert sum(a for _, _, a in rows) == 0
    assert sorted(s for s, _, a in rows if a < 0) == ["revoke", "revoke", "revoke"]
    m = me(client, h)
    assert m["xp_points"] == 0 and m["badges_earned"] == 0 and m["total_sessions"] == 0
    st = db.execute(text("SELECT status, progress FROM user_challenges WHERE user_id = :u AND challenge_key = 'volume_150'"),
                    {"u": u.id}).one()
    assert st == ("active", 0)
    # earning it again later works (a fresh award, not blocked by the old one)
    post(client, h, make_record(NOW - timedelta(minutes=10)))
    assert me(client, h)["xp_points"] == 70 + 100 + 250


def test_deleting_a_non_qualifying_session_keeps_the_badge(client, user, db):
    u, h = user
    quiet_week(db, u.id)
    quiet_week(db, u.id, when=NOW - timedelta(days=1))
    first = post(client, h, make_record(NOW - timedelta(days=1)))
    second = post(client, h, make_record(NOW - timedelta(hours=1)))
    client.delete(f"/api/v1/sessions/{second['id']}", headers=h)
    m = me(client, h)
    assert m["badges_earned"] == 1 and m["xp_points"] == 70 + 100
    assert first["id"]


# ── ownership ────────────────────────────────────────────────────────────────
def test_no_endpoint_exposes_another_users_data(client, db):
    (a, ha), (b, hb) = make_user(), make_user()
    post(client, ha, make_record(NOW - timedelta(hours=1)))
    mb = me(client, hb)
    assert mb["xp_points"] == 0 and mb["badges_earned"] == 0 and mb["recent_xp_events"] == []
    assert client.get("/api/v1/gamification/challenges", headers=hb).json()["completed_this_month"] == []
    assert client.post(f"/api/v1/gamification/rebuild/{a.id}", headers=hb).status_code == 403
    assert client.get("/api/v1/gamification/me").status_code == 401
