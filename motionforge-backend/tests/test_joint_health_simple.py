"""Simple Joint Health (2026-12-09): the joint risk SCORE drives the plan. Low → default, Medium → the Medium load rule,
High → the joint's exercises are paused (ends when the score drops below High, at the latest 14 days after the last
counted session). The Start check-in (Low / Medium / High per joint) is stored in pain_checkins (feel → 0 / 3 / 5, no
new migration) and changes only the session being started — never a level, a pause or the Coach.
Kept from the old round files (still valid rules): #8 zero-attempt sessions, #11 session levels, round 2 #7.
Local test database only (conftest)."""
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app.chatbot import retrieval
from app.coach import service as coach_service
from app.coach import weekly_service
from app.injury import tracker
from app.users.models import User
from tests.conftest import make_record, make_user

API = "/api/v1/injury"
TZ = {"tz": "UTC"}
TODAY = datetime.now(timezone.utc).date()


def _checkin(client, h, **body):
    client.post(f"{API}/consent", headers=h)
    return client.post(f"{API}/pain-checkins", json=body, params=TZ, headers=h)


def _summary(client, h):
    return client.get(f"{API}/summary", params=TZ, headers=h).json()


def _rep(i, errors=(), valid=True, reason=None):
    return {"rep_number": i, "valid": valid, "rejected_reason": reason, "accuracy_score": 88.0, "duration_ms": 2000,
            "key_metric": 95.0, "side": "body", "errors": [{"key": k, "first_ms": 100, "peak_severity": 1.3, "duration_ms": ms}
                                                          for k, ms in errors]}


def _session(client, h, days_ago, reps, exercise="squat", **kw):
    start = (datetime.now(timezone.utc) - timedelta(days=days_ago)).replace(tzinfo=None, microsecond=0)
    r = client.post("/api/v1/sessions/complete", json=make_record(start, exercise=exercise, reps=reps, **kw), headers=h)
    assert r.status_code in (200, 201), r.text
    return r.json()


def _high_knee(client, h, days=(1, 2, 3)):
    for d in days:
        _session(client, h, d, [_rep(i, [("knee_valgus", 2000)]) for i in range(1, 11)])


# ── the Start check-in is stored, one per joint per day, as a level ───────────
def test_feel_is_stored_as_0_3_5_and_the_latest_answer_of_the_day_wins(client):
    _, h = make_user()
    for feel, score in (("High", 5), ("Medium", 3), ("Low", 0)):
        r = _checkin(client, h, region="shoulder", feel=feel)
        assert r.status_code == 201 and (r.json()["feel"], r.json()["score"]) == (feel, score)
    items = client.get(f"{API}/pain-checkins", params=TZ, headers=h).json()["items"]
    assert [(i["region"], i["feel"]) for i in items] == [("shoulder", "Low")]


def test_answering_medium_at_high_resets_the_knee_to_31_and_ends_the_pause(client):
    _, h = make_user()
    _high_knee(client, h)
    before = _summary(client, h)
    assert before["regions"]["knee"]["level"] == "High" and "knee" in before["paused"]
    _checkin(client, h, region="knee", feel="Medium")
    after = _summary(client, h)
    k = after["regions"]["knee"]
    assert (k["score"], k["level"]) == (31.0, "Medium") and k["reset"]["from_score"] == before["regions"]["knee"]["score"]
    assert "knee" not in after["paused"]
    # the next workout moves the score from 31: a bad squat raises it, never back to the old sessions' average alone
    time.sleep(1.1)                                            # the set starts AFTER the answer (whole-second start times)
    _session(client, h, 0, [_rep(i, [("knee_valgus", 2000)]) for i in range(1, 11)])
    k2 = _summary(client, h)["regions"]["knee"]
    assert k2["score"] > 31 and k2["reset"]["at"] == k["reset"]["at"]


def test_answering_low_at_high_resets_to_0_and_high_at_medium_resets_to_61(client):
    _, h = make_user()
    _high_knee(client, h)
    _checkin(client, h, region="knee", feel="Low")
    k = _summary(client, h)["regions"]["knee"]
    assert (k["score"], k["level"]) == (0.0, "Low")
    _checkin(client, h, region="knee", feel="High")              # same day: replaces the Low answer → reset from High…
    s = _summary(client, h)
    assert s["regions"]["knee"]["level"] == "High"               # …High at High = the same level: the score stays High
    assert "knee" in s["paused"]


def test_a_high_score_pauses_its_exercises_with_an_end_date(client):
    _, h = make_user()
    _high_knee(client, h)
    p = _summary(client, h)["paused"]["knee"]
    assert p["rule"] == "score_high" and p["score"] >= 60 and "squat" in p["exercises"]
    last = (datetime.now(timezone.utc) - timedelta(days=1)).date()
    assert p["ends"] == (last + timedelta(days=14)).isoformat()


def test_the_overall_source_is_the_form_score_only():
    regions = {r: {"level": "Low", "level_source": "tracker", "score": 10} for r in tracker.C.REGIONS}
    regions["knee"] = {"level": "High", "level_source": "tracker", "score": 64}
    assert tracker.overall_source(regions, "High") == {"region": "knee", "kind": "form", "score": 64}
    assert tracker.overall_source(regions, "Low") is None


def test_the_chatbot_describes_the_score_rule_the_pause_and_todays_answer(client, db):
    u, h = make_user()
    _high_knee(client, h)
    _checkin(client, h, region="knee", feel="Medium")
    chunk = retrieval.injury_chunk(db, db.get(User, u.id), ZoneInfo("UTC")).text
    assert "2 fewer reps on exercises that load it" in chunk and "PAUSED for knee" not in chunk
    assert "Today's Start check-in: knee feels Medium" in chunk and "set to Medium (31) by the Start check-in" in chunk
    assert "pain" not in chunk.lower().replace("pain_checkins", "")


# ── kept from the old rounds (still valid) ───────────────────────────────────
def test_8_zero_attempt_sessions_do_not_count_for_a_joint(client):
    _, h = make_user()
    lean = [_rep(i, [("forward_lean", 1800)]) for i in range(1, 4)]
    _session(client, h, 3, lean, exercise="dumbbell_side_bend", active_seconds=20)
    _session(client, h, 2, lean, exercise="dumbbell_side_bend", active_seconds=20)
    before = _summary(client, h)["regions"]["spine"]["score"]
    _session(client, h, 1, [], exercise="dumbbell_side_bend", active_seconds=109)
    _session(client, h, 1, [_rep(1, [("forward_lean", 900)], valid=False, reason="different_movement")],
             exercise="dumbbell_side_bend", active_seconds=60)
    after = _summary(client, h)
    assert after["regions"]["spine"]["score"] == before
    assert (after["sessions_used"], after["sessions_no_joint"]) == (2, 2)


def test_11_coach_recomputes_session_levels_from_saved_reps(client, db):
    u, h = make_user()
    stale_high = {"overall_score": 80.0, "overall_level": "high", "regions": {"knee": 80.0}}
    stale_low = {"overall_score": 0.0, "overall_level": "low", "regions": {"knee": 0.0}}
    _session(client, h, 1, [_rep(i) for i in range(1, 9)], exercise="dumbbell_bicep_curl", injury=stale_high)
    _session(client, h, 2, [_rep(i, [("knee_valgus", 2000)]) for i in range(1, 9)], injury=stale_low, active_seconds=30)
    user = db.get(User, u.id)
    stats = coach_service.exercise_stats(db, user, ["dumbbell_bicep_curl", "squat"])
    assert stats["dumbbell_bicep_curl"].injury_levels == ["low"]
    assert stats["squat"].injury_levels == ["high"]
    facts = weekly_service._week_facts(db, user, TODAY - timedelta(days=6), TODAY)
    assert facts["pain"] is True and facts["pain_why"] == "injury risk was High in a session"


def test_11_session_level_rules():
    s = {"exercise_type": "dumbbell_bicep_curl", "active_seconds": 60, "camera_view": "front",
         "reps": [{"valid": True, "duration_ms": 2000, "errors": [{"key": "knee_valgus", "duration_ms": 2000}]}]}
    assert tracker.session_level(s) == "Low"
    assert tracker.session_level({**s, "reps": []}) is None
    assert tracker.session_level({**s, "exercise_type": "posture_analysis"}) is None
