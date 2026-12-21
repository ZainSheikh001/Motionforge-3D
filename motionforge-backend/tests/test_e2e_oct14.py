"""Regression tests from the manual end-to-end run (squat, 14 Oct) — built from the real session's
rows (359d4798…): 10 valid reps at 100 %, 1 rejected partial-range rep, error_counts
{range_body: 1, knee_valgus: 8} (the knee cues fired between reps — no rep carries them),
score 65.9, 195 s active."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from app.gamification import catalog as C
from app.gamification import engine as E
from app.gamification import service as G
from tests.conftest import make_record

NOW = datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)


def real_session(started=None, **kw):
    reps = [{"rep_number": None, "valid": False, "rejected_reason": "partial_range", "accuracy_score": 50.0, "key_metric": 117.4,
             "errors": [{"key": "range"}]}]
    reps += [{"rep_number": i + 1, "valid": True, "accuracy_score": 100.0, "key_metric": 80.0, "errors": []} for i in range(10)]
    return make_record(started or NOW - timedelta(hours=1), tz="Asia/Karachi", reps=reps, accuracy=65.9, active_seconds=195,
                       error_counts={"range_body": 1, "knee_valgus": 8}, rejected_reasons={"partial_range": 1},
                       outcome="completed", **kw)


def quiet_week(db, uid, when=None):
    ws = E.week_start(G._local_date(when or NOW, "Asia/Karachi"))
    db.execute(text("INSERT INTO user_challenges (user_id, challenge_key, week_start, target, progress, xp_reward, status) "
                    "VALUES (:u, 'consistency_5', :w, 999, 0, 300, 'active') ON CONFLICT DO NOTHING"), {"u": uid, "w": ws})
    db.commit()


# ── bug 3: session XP ────────────────────────────────────────────────────────
def test_session_xp_of_the_real_session_is_100_not_120():
    amount, bd = E.compute_session_xp({"status": "completed", "accuracy_avg": 65.9, "reps": real_session()["reps"],
                                       "error_counts": {"range_body": 1, "knee_valgus": 8}})
    # base 50 + 10 reps ≥ 90 % × 5; no perfect set (the session had 8 knee errors); score ≤ 90
    assert amount == 100
    assert (bd["base"], bd["rep_xp"], bd["perfect_set_xp"], bd["perfect_session_xp"]) == (50, 50, 0, 0)
    # range bookkeeping alone isn't a form error: the same session without the knee cues keeps it
    clean = E.compute_session_xp({"status": "completed", "accuracy_avg": 65.9, "reps": real_session()["reps"],
                                  "error_counts": {"range_body": 1}})
    assert clean[1]["perfect_set_xp"] == 20


def test_summary_shows_the_exact_ledger_breakdown(client, user, db):
    u, h = user
    quiet_week(db, u.id)
    body = client.post("/api/v1/sessions/complete", json=real_session(), headers=h).json()
    ge = body["gamification_events"]
    assert ge["xp_earned"] == 100
    assert ge["breakdown"] == {"base": 50, "rep_xp": 50, "perfect_set_xp": 0, "perfect_session_xp": 0}
    row = db.execute(text("SELECT amount, breakdown FROM xp_events WHERE user_id = :u AND source = 'session'"), {"u": u.id}).one()
    assert row.amount == ge["xp_earned"] and row.breakdown["rep_xp"] == ge["breakdown"]["rep_xp"]


def test_recompute_corrects_an_old_award_in_the_ledger(client, user, db):
    u, h = user
    quiet_week(db, u.id)
    sid = client.post("/api/v1/sessions/complete", json=real_session(), headers=h).json()["id"]
    # what the old rules wrote: +20 perfect set → 120
    db.execute(text("""UPDATE xp_events SET amount = 120, breakdown = breakdown || '{"perfect_set_xp": 20}'::jsonb
                       WHERE user_id = :u AND source = 'session'"""), {"u": u.id})
    db.commit()
    from app.users.models import User
    G.rebuild_profile(db, db.get(User, u.id), recompute=True)
    db.commit()
    rows = db.execute(text("SELECT source, source_id, amount FROM xp_events WHERE user_id = :u AND source_id LIKE :s ORDER BY amount"),
                      {"u": u.id, "s": f"{sid}%"}).all()
    assert [(r.source, r.amount) for r in rows] == [("revoke", -120), ("session", 100), ("session", 120)]
    ge = client.get(f"/api/v1/sessions/{sid}", headers=h).json()["gamification_events"]
    assert ge["xp_earned"] == 100 and ge["breakdown"]["perfect_set_xp"] == 0 and ge["breakdown"]["corrected"]
    # idempotent: recomputing again changes nothing
    before = db.execute(text("SELECT COUNT(*), SUM(amount) FROM xp_events WHERE user_id = :u"), {"u": u.id}).one()
    G.rebuild_profile(db, db.get(User, u.id), recompute=True)
    db.commit()
    assert db.execute(text("SELECT COUNT(*), SUM(amount) FROM xp_events WHERE user_id = :u"), {"u": u.id}).one() == before


# ── bug 4: Clean Knees counts only valid reps without knee_valgus* ───────────
def test_clean_knees_counts_only_valid_reps_without_valgus():
    ch = C.CHALLENGE_BY_KEY["clean_knees_30"]
    day = datetime(2026, 10, 14, 10, tzinfo=timezone.utc)
    reps = [E.Rep(True, 95, ("knee_valgus_left",))] * 4 + [E.Rep(True, 95, ())] * 6 + [E.Rep(False, 40, ())] * 3
    f = E.Fact(id="s1", exercise="squat", started_at=day, ended_at=day, local_date=day.date(), score=80, reps=reps)
    assert E.challenge_progress(ch, [f], 30)[0] == 6                 # 4 valgus reps and 3 rejected reps excluded
    # the real session: its rows carry no knee_valgus on any rep, so all 10 valid reps count
    real = [E.Rep(r["valid"], r["accuracy_score"], tuple(e["key"] for e in r["errors"])) for r in real_session()["reps"]]
    f2 = E.Fact(id="s2", exercise="squat", started_at=day, ended_at=day, local_date=day.date(), score=65.9, reps=real)
    assert E.challenge_progress(ch, [f2], 30)[0] == 10
    # other exercises never count
    f3 = E.Fact(id="s3", exercise="pushup", started_at=day, ended_at=day, local_date=day.date(), score=90, reps=[E.Rep(True, 95, ())] * 9)
    assert E.challenge_progress(ch, [f3], 30)[0] == 0


# ── bug 5: one next goal ─────────────────────────────────────────────────────
def test_next_goal_takes_title_xp_progress_and_message_from_one_goal():
    week_warrior = {"key": "week_warrior", "name": "Week Warrior", "description": "x", "xp_reward": 150,
                    "progress": 3, "target": 5, "progress_percent": 60.0}
    clean_knees = {"key": "clean_knees_30", "title": "Clean Knees", "description": "y", "xp_reward": 300, "unit": "clean squats",
                   "progress": 15, "target": 18, "progress_percent": 83.3}
    g = E.next_goal(week_warrior, [clean_knees], True)                 # the challenge is closer
    assert (g["type"], g["name"], g["xp_reward"], g["progress_percent"]) == ("challenge", "Clean Knees", 300, 83.3)
    assert g["message"] == "Complete 3 more clean squats to finish Clean Knees and earn 300 XP"
    g = E.next_goal(week_warrior, [{**clean_knees, "progress": 5, "progress_percent": 27.8}], True)   # the badge is closer
    assert (g["type"], g["name"], g["xp_reward"], g["progress_percent"]) == ("badge", "Week Warrior", 150, 60.0)
    assert "Week Warrior" in g["message"] and "150 XP" in g["message"] and "2 more" in g["message"]
    assert E.next_goal(None, [], False)["key"] == "first_session"


def test_me_returns_a_consistent_next_goal(client, user, db):
    u, h = user
    client.post("/api/v1/sessions/complete", json=real_session(), headers=h)
    m = client.get("/api/v1/gamification/me?tz=Asia/Karachi", headers=h).json()
    g = m["next_goal"]
    assert g and m["suggestion_message"] == g["message"]
    assert str(g["xp_reward"]) in g["message"] and g["name"] in g["message"]


# ── bug 9: hidden from the leaderboard ───────────────────────────────────────
def test_hidden_user_has_no_rank_in_any_period_and_is_excluded_for_others(client, db):
    from tests.conftest import make_user
    (a, ha), (b, hb) = make_user(), make_user()
    for u, hh in ((a, ha), (b, hb)):
        db.execute(text("INSERT INTO profiles (user_id, full_name) VALUES (:u, :n)"), {"u": u.id, "n": f"User {str(u.id)[:4]}"})
        db.commit()
        client.post("/api/v1/sessions/complete", json=make_record(NOW - timedelta(hours=1)), headers=hh)
    assert client.put("/api/v1/users/me/leaderboard", json={"show": False}, headers=ha).json() == {"show_on_leaderboard": False}
    for period in ("week", "month", "all"):
        mine = client.get(f"/api/v1/gamification/leaderboard?period={period}", headers=ha).json()
        assert mine["me"]["hidden"] and mine["me"]["rank"] is None and mine["me"]["percentile"] is None, period
        assert not any(r["is_you"] for r in mine["rows"]), period
        theirs = client.get(f"/api/v1/gamification/leaderboard?period={period}", headers=hb).json()
        assert theirs["ranked_users"] == 1 and [r["is_you"] for r in theirs["rows"]] == [True], period
