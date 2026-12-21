"""POST /sessions/complete, history, ownership, delete."""
from sqlalchemy import text

from tests.conftest import make_record, make_user


def _count(db, table):
    return db.execute(text(f"SELECT COUNT(*) FROM {table}")).scalar()


def test_complete_session_saves_everything_in_one_go(client, user, db):
    _, h = user
    rec = make_record(injury={"overall_score": 72, "overall_level": "HIGH", "regions": {"knees": 72},
                              "flags": [{"risk_level": "high", "body_part": "knees", "description": "knee valgus repeated"}]},
                      error_counts={"knee_valgus_left": 3}, rejected_reasons={})
    r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "completed" and body["reps_valid"] == 10 and len(body["reps"]) == 10
    assert body["accuracy_avg"] == 85.0 and body["exercise_type"] == "squat"
    assert body["injury"]["flags"][0]["body_part"] == "knees"
    assert (_count(db, "workout_sessions"), _count(db, "exercise_sets"), _count(db, "rep_data"), _count(db, "injury_flags")) == (1, 1, 10, 1)


def test_complete_is_idempotent_on_client_session_id(client, user, db):
    _, h = user
    rec = make_record()
    a = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    b = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert a.status_code == 201 and b.status_code == 200
    assert a.json()["id"] == b.json()["id"]
    assert _count(db, "workout_sessions") == 1 and _count(db, "rep_data") == 10


def test_incomplete_sessions_are_saved_but_marked(client, user):
    _, h = user
    short = client.post("/api/v1/sessions/complete", json=make_record(active_seconds=12), headers=h).json()
    no_valid = client.post("/api/v1/sessions/complete", json=make_record(
        reps=[{"valid": False, "rejected_reason": "partial_range", "accuracy_score": 40.0, "errors": []}]), headers=h).json()
    assert short["status"] == "incomplete" and no_valid["status"] == "incomplete"
    rows = client.get("/api/v1/sessions", headers=h).json()
    assert rows["total"] == 2 and {r["status"] for r in rows["items"]} == {"incomplete"}


def test_validation_rejects_bad_records(client, user):
    _, h = user
    post = lambda rec: client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert post(make_record(exercise="lunge")).status_code == 422
    assert post(make_record(accuracy=101)).status_code == 422
    assert post(make_record(tz="Mars/Olympus")).status_code == 422
    # counts must match the reps list
    assert post(make_record(reps_valid=3)).status_code == 422
    # ≤ 500 reps
    many = [{"rep_number": i + 1, "valid": True, "accuracy_score": 80.0, "errors": []} for i in range(501)]
    assert post(make_record(reps=many)).status_code == 422


def test_landmark_like_fields_are_rejected(client, user):
    _, h = user
    post = lambda rec: client.post("/api/v1/sessions/complete", json=rec, headers=h)
    top = post(make_record(landmarks=[[0.1, 0.2, 0.3]] * 33))
    assert top.status_code == 422 and "raw pose data" in top.text
    rec = make_record()
    rec["reps"][0]["worldLandmarks"] = [{"x": 0, "y": 0, "z": 0}]
    nested = post(rec)
    assert nested.status_code == 422 and "reps.0.worldLandmarks" in nested.text
    assert post(make_record(frames=[1, 2, 3])).status_code == 422
    assert post(make_record(angle_stream=[90, 91])).status_code == 422
    # and any unknown field at all
    assert post(make_record(something_else=1)).status_code == 422


def test_payload_over_200kb_is_refused(client, user):
    _, h = user
    rec = make_record(app_version="x" * 10)
    rec["notes_pad"] = "y" * (210 * 1024)
    assert client.post("/api/v1/sessions/complete", json=rec, headers=h).status_code == 413


def test_other_users_sessions_are_404(client, user):
    _, ha = user
    _, hb = make_user()
    sid = client.post("/api/v1/sessions/complete", json=make_record(), headers=ha).json()["id"]
    assert client.get(f"/api/v1/sessions/{sid}", headers=hb).status_code == 404
    assert client.delete(f"/api/v1/sessions/{sid}", headers=hb).status_code == 404
    assert client.get("/api/v1/sessions", headers=hb).json()["total"] == 0
    ov = client.get("/api/v1/analytics/overview?tz=UTC", headers=hb).json()
    assert ov["total_sessions"] == 0 and ov["recent_sessions"] == []
    assert client.get(f"/api/v1/sessions/{sid}", headers=ha).status_code == 200


def test_delete_cascades_and_analytics_update(client, user, db):
    _, h = user
    rec = make_record(injury={"overall_score": 70, "overall_level": "HIGH", "regions": {},
                              "flags": [{"risk_level": "high", "body_part": "knees"}]})
    sid = client.post("/api/v1/sessions/complete", json=rec, headers=h).json()["id"]
    client.post("/api/v1/sessions/complete", json=make_record(), headers=h)
    assert client.get("/api/v1/analytics/overview?tz=UTC", headers=h).json()["total_sessions"] == 2
    assert client.delete(f"/api/v1/sessions/{sid}", headers=h).status_code == 204
    assert (_count(db, "workout_sessions"), _count(db, "exercise_sets"), _count(db, "rep_data"), _count(db, "injury_flags")) == (1, 1, 10, 0)
    assert client.get("/api/v1/analytics/overview?tz=UTC", headers=h).json()["total_sessions"] == 1
    assert client.get(f"/api/v1/sessions/{sid}", headers=h).status_code == 404


def test_history_filters_and_paging(client, user):
    from datetime import datetime
    _, h = user
    for d in range(1, 6):
        client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, d, 9)), headers=h)
    client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, 6, 9), exercise="pushup"), headers=h)
    page1 = client.get("/api/v1/sessions?limit=4&page=1", headers=h).json()
    assert page1["total"] == 6 and len(page1["items"]) == 4
    assert page1["items"][0]["started_at"].startswith("2026-10-06")        # newest first
    assert client.get("/api/v1/sessions?exercise=pushup", headers=h).json()["total"] == 1
    assert client.get("/api/v1/sessions?from=2026-10-03T00:00:00&to=2026-10-05T00:00:00", headers=h).json()["total"] == 2
    assert client.get("/api/v1/sessions?exercise=lunge", headers=h).status_code == 422


def test_requires_auth(client):
    assert client.get("/api/v1/sessions").status_code == 401
    assert client.post("/api/v1/sessions/complete", json=make_record()).status_code == 401


def test_outcome_decides_status_and_null_score_is_kept_null(client, user, today=None):
    from datetime import date, datetime
    from app.analytics import service as A
    _, h = user
    post = lambda rec: client.post("/api/v1/sessions/complete", json=rec, headers=h)
    # attempts but no valid rep → needs_work, not counted
    nw = post(make_record(datetime(2026, 10, 12, 8), outcome="needs_work", outcome_reason="no_valid_reps",
                          reps=[{"rep_number": 1, "valid": False, "rejected_reason": "partial_range", "accuracy_score": 40.0, "errors": []}])).json()
    assert nw["status"] == "incomplete" and nw["outcome"] == "needs_work"
    # 3 valid reps at 55 → still completed and counted: low scores are shown, not hidden
    low = post(make_record(datetime(2026, 10, 12, 9), outcome="completed", outcome_reason="low_score",
                           reps=[{"rep_number": i + 1, "valid": True, "accuracy_score": 55.0, "errors": []} for i in range(3)])).json()
    assert low["status"] == "completed" and low["accuracy_avg"] == 55.0
    # wrong exercise, no attempts at all → no score, stored as null (never 0 or 100)
    we = post(make_record(datetime(2026, 10, 12, 10), reps=[], accuracy=None, outcome="wrong_exercise",
                          mismatch_episodes=[{"detected_as": "dumbbell_bicep_curl", "start_ms": 1000, "duration_ms": 50000}]))
    assert we.status_code == 201, we.text
    assert we.json()["accuracy_avg"] is None and we.json()["status"] == "incomplete"
    ok = post(make_record(datetime(2026, 10, 12, 11), outcome="completed")).json()
    assert ok["status"] == "completed"
    # a record can't count itself in: outcome 'completed' with 0 valid reps stays incomplete
    cheat = post(make_record(datetime(2026, 10, 12, 12), outcome="completed",
                             reps=[{"valid": False, "rejected_reason": "partial_range", "accuracy_score": 40.0, "errors": []}])).json()
    assert cheat["status"] == "incomplete"
    assert post(make_record(outcome="great")).status_code == 422
    A_today = A._today
    A._today = lambda tz: date(2026, 10, 13)
    try:
        ov = client.get("/api/v1/analytics/overview?tz=UTC", headers=h).json()
    finally:
        A._today = A_today
    # the two completed ones, rep-weighted: (10 × 85 + 3 × 55) / 13
    assert ov["total_sessions"] == 2 and ov["avg_accuracy"] == round((10 * 85 + 3 * 55) / 13, 1)
    assert len(ov["recent_sessions"]) == 5 and ov["recent_sessions"][2]["accuracy_avg"] is None
