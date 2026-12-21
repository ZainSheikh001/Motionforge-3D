"""Injury module Part A: tracker parity (shared fixture), the Start check-in stored in pain_checkins (migration 023, no
new migration), summary from saved sessions (form score only since 2026-12-09), per-user isolation, export and account
deletion."""
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import text

from app.injury import catalog as C
from app.injury import tracker
from app.profiles.models import Profile
from tests.conftest import make_record, make_user

FIX = json.loads((Path(__file__).parent / "fixtures" / "injury_tracker_cases.json").read_text(encoding="utf-8"))
API = "/api/v1/injury"
TZ = {"tz": "UTC"}


def _today():
    return datetime.now(timezone.utc).date()


def _checkin(client, h, consent=True, **body):
    if consent:                                            # D1: the one-time consent comes first
        client.post(f"{API}/consent", headers=h)
    return client.post(f"{API}/pain-checkins", json=body, params=TZ, headers=h)


def _rec(days_ago: float, reps, exercise="squat", active=60):
    start = (datetime.now(timezone.utc) - timedelta(days=days_ago)).replace(tzinfo=None, microsecond=0)
    return make_record(start, exercise=exercise, reps=reps, active_seconds=active)


def _rep(errors, valid=True, reason=None):
    return {"rep_number": None if not valid else 1, "valid": valid, "rejected_reason": reason, "accuracy_score": 80.0,
            "duration_ms": 2000, "key_metric": 95.0, "side": "body", "errors": errors}


VALGUS = {"key": "knee_valgus", "first_ms": 100, "peak_severity": 1.3, "duration_ms": 1000}


# ── tracker (pure) ───────────────────────────────────────────────────────────
def test_python_tracker_equals_the_shared_fixture():
    for c in FIX["cases"]:
        got = tracker.build_injury_summary(c["sessions"], now=FIX["now"], today=FIX["today"], history=c["history"],
                                           resets=c.get("resets", []))
        assert json.loads(json.dumps(got)) == c["expected"], c["name"]


def test_score_formula_hand_checked():
    s = {"exercise_type": "squat", "active_seconds": 60, "reps": [_rep([VALGUS])] * 3}
    assert tracker.session_scores(s)["regions"]["knee"]["score"] == 27.5      # 5 + 2.5 + 20
    assert C.RISK_PER_FLAG == 20


def test_flags_once_per_streak_and_history_threshold():
    e = {"key": "hip_sag", "duration_ms": 100}
    s = {"exercise_type": "pushup", "active_seconds": 60, "reps": [_rep([e])] * 6}
    assert tracker.session_scores(s)["regions"]["spine"]["flags"] == 1
    two = {**s, "reps": [_rep([e])] * 2}
    assert tracker.session_scores(two)["regions"]["spine"]["flags"] == 0
    assert tracker.session_scores(two, ["spine"])["regions"]["spine"]["flags"] == 1


def test_form_only_errors_and_different_movement_reps_add_nothing():
    s = {"exercise_type": "squat", "active_seconds": 60, "reps": [
        _rep([{"key": "partial_range", "duration_ms": 900}, {"key": "range", "duration_ms": 900}], False, "partial_range"),
        _rep([{"key": "knee_valgus", "duration_ms": 900}], False, "different_movement")] * 3}
    assert all(tracker.session_scores(s)["regions"][r]["score"] == 0 for r in C.REGIONS)


def test_pain_rules_are_gone_from_the_tracker():
    for name in ("pain_level", "pain_free", "red_flag", "pain_severity", "other_checkins"):
        assert not hasattr(tracker, name), name
    assert C.FEEL_SCORE == {"Low": 0, "Medium": 3, "High": 5}


# ── migration 023 ────────────────────────────────────────────────────────────
def test_migration_023_table(db):
    cols = {r[0] for r in db.execute(text("SELECT column_name FROM information_schema.columns WHERE table_name = 'pain_checkins'"))}
    assert {"user_id", "local_date", "region", "score", "sharp_pain", "swelling", "numbness", "pain_at_rest"} <= cols
    assert db.execute(text("SELECT relrowsecurity FROM pg_class WHERE relname = 'pain_checkins'")).scalar() is True


# ── API ──────────────────────────────────────────────────────────────────────
def test_save_list_and_replace_same_day(client):
    _, h = make_user()
    r = _checkin(client, h, region="knee", feel="High")
    assert r.status_code == 201 and r.json()["local_date"] == _today().isoformat()
    assert (r.json()["score"], r.json()["feel"]) == (5, "High")
    _checkin(client, h, region="knee", feel="Low")                          # same day → the LATEST answer replaces it
    _checkin(client, h, region="spine", feel="Medium", local_date=(_today() - timedelta(days=2)).isoformat())
    items = client.get(f"{API}/pain-checkins", params=TZ, headers=h).json()["items"]
    assert len(items) == 2
    knee = next(i for i in items if i["region"] == "knee")
    assert (knee["score"], knee["feel"]) == (0, "Low")
    # an old app's 0–10 check-in is still accepted (outbox) and read as a level
    old = _checkin(client, h, region="shoulder", score=6, swelling=True).json()
    assert old["feel"] == "High"


def test_checkin_validation(client):
    _, h = make_user()
    assert _checkin(client, h, region="knee").status_code == 422                    # no answer
    assert _checkin(client, h, region="knee", feel="Severe").status_code == 422
    assert _checkin(client, h, region="knee", score=11).status_code == 422
    assert _checkin(client, h, region="knee", score=-1).status_code == 422
    assert _checkin(client, h, region="ankle", score=2).status_code == 422
    assert _checkin(client, h, region="knee", score=2, mood="x").status_code == 422
    assert _checkin(client, h, region="knee", score=2, local_date=(_today() + timedelta(days=3)).isoformat()).status_code == 422
    assert client.get(f"{API}/summary").status_code == 401
    assert client.post(f"{API}/pain-checkins", json={"region": "knee", "score": 2}).status_code == 401


def test_summary_from_saved_sessions(client):
    _, h = make_user()
    assert client.get(f"{API}/summary", params=TZ, headers=h).json()["status"] == "not_enough_data"
    for d in (1, 3):
        assert client.post("/api/v1/sessions/complete", json=_rec(d, [_rep([VALGUS])] * 3), headers=h).status_code in (200, 201)
    client.post("/api/v1/sessions/complete", json=_rec(2, [_rep([VALGUS])] * 3, active=10), headers=h)   # too short
    s = client.get(f"{API}/summary", params=TZ, headers=h).json()
    assert s["status"] == "ok" and s["sessions_used"] == 2 and s["sessions_skipped"] == 1
    assert s["regions"]["knee"]["score"] == 27.5 and s["regions"]["knee"]["flags"] == 2
    assert s["overall"]["region"] == "knee" and s["overall"]["level"] == "Low"
    assert s["overall"]["trend"]["dir"] == "steady"
    flags = client.get(f"{API}/flags", params=TZ, headers=h).json()["items"]
    assert [f["key"] for f in flags] == ["knee_valgus", "knee_valgus"]


def test_injury_history_lowers_the_flag_threshold(client, db):
    u, h = make_user()
    db.add(Profile(user_id=u.id, full_name="T", injury_history="old knee injury"))
    db.commit()
    for d in (1, 2):
        client.post("/api/v1/sessions/complete", json=_rec(d, [_rep([VALGUS])] * 2), headers=h)
    s = client.get(f"{API}/summary", params=TZ, headers=h).json()
    assert s["history_regions"] == ["knee"] and s["regions"]["knee"]["flags"] == 2


def test_a_check_in_at_another_level_resets_the_score(client):
    """Score reset (2026-12-09): an answer at another level sets the joint's score to the band start; the same level
    keeps it; a joint with no score yet isn't reset (shoulder: squats don't load it)."""
    _, h = make_user()
    for d in (1, 2):
        client.post("/api/v1/sessions/complete", json=_rec(d, [_rep([])] * 3), headers=h)
    before = client.get(f"{API}/summary", params=TZ, headers=h).json()
    assert before["regions"]["spine"]["level"] == before["regions"]["knee"]["level"] == "Low"
    _checkin(client, h, region="spine", feel="High")
    _checkin(client, h, region="knee", feel="Low")                      # same level → unchanged
    _checkin(client, h, region="shoulder", feel="High")                 # no score → nothing to reset
    after = client.get(f"{API}/summary", params=TZ, headers=h).json()
    sp = after["regions"]["spine"]
    assert (sp["score"], sp["level"]) == (61.0, "High") and sp["reset"]["feel"] == "High" and sp["reset"]["from_score"] == 0
    assert after["regions"]["knee"] == before["regions"]["knee"] | {"reset": None} or after["regions"]["knee"]["reset"] is None
    assert after["regions"]["knee"]["score"] == before["regions"]["knee"]["score"]
    assert after["regions"]["shoulder"]["score"] is None
    assert after["paused"]["spine"]["rule"] == "score_high" and after["overall"]["level"] == "High"
    for k in ("advice", "advice_text", "other_pain", "pain_data"):
        assert k not in after


def test_a_check_in_saved_before_the_reset_rule_never_moves_a_score(db, client):
    """Old 0–10 pain check-ins (saved before catalog.RESET_SINCE) stay in the table and change nothing."""
    from sqlalchemy import text
    u, h = make_user()
    for d in (1, 2):
        client.post("/api/v1/sessions/complete", json=_rec(d, [_rep([])] * 3), headers=h)
    db.execute(text("INSERT INTO pain_checkins (user_id, local_date, region, score, created_at, updated_at) "
                    "VALUES (:u, :d, 'spine', 8, '2026-12-08T10:00:00Z', '2026-12-08T10:00:00Z')"),
               {"u": u.id, "d": _today() - timedelta(days=1)})
    db.commit()
    s = client.get(f"{API}/summary", params=TZ, headers=h).json()
    assert s["regions"]["spine"]["level"] == "Low" and s["regions"]["spine"]["reset"] is None


def test_user_a_cannot_read_user_b(client):
    _, ha = make_user()
    _, hb = make_user()
    _checkin(client, hb, region="knee", score=9, numbness=True)
    for d in (1, 2):
        client.post("/api/v1/sessions/complete", json=_rec(d, [_rep([VALGUS])] * 3), headers=hb)
    assert client.get(f"{API}/pain-checkins", params=TZ, headers=ha).json()["items"] == []
    assert client.get(f"{API}/flags", params=TZ, headers=ha).json()["items"] == []
    a = client.get(f"{API}/summary", params=TZ, headers=ha).json()
    assert a["status"] == "not_enough_data" and a["overall"]["level"] is None and "advice" not in a
    b = client.get(f"{API}/summary", params=TZ, headers=hb).json()
    assert b["overall"]["level"] is not None and len(b["flags"]) == 2          # a check-in never sets the level
    assert len(client.get(f"{API}/pain-checkins", params=TZ, headers=hb).json()["items"]) == 1


def test_export_and_account_deletion(client, db):
    u, h = make_user()
    _checkin(client, h, region="knee", score=2)
    d = client.get("/api/v1/users/me/export", headers=h).json()
    assert [p["region"] for p in d["pain_checkins"]] == ["knee"]
    assert client.delete("/api/v1/users/me", headers=h).status_code == 200
    assert db.execute(text("SELECT count(*) FROM pain_checkins WHERE user_id = :u"), {"u": u.id}).scalar() == 0
