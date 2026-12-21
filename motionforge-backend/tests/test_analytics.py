"""Analytics endpoints: local-calendar buckets, rep-weighted accuracy, exclusions, key metrics,
performance."""
import time
import uuid
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import text

from app.analytics import service as A
from app.database import engine
from tests.conftest import make_record


@pytest.fixture
def today(monkeypatch):
    """Pin "today" (in whatever timezone the request uses) so results don't depend on the clock."""
    def set_(d: date):
        monkeypatch.setattr(A, "_today", lambda tz: d)
    return set_


def save(client, h, **kw):
    r = client.post("/api/v1/sessions/complete", json=make_record(**kw), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def test_streak_uses_the_local_calendar_across_timezones(client, user, today):
    _, h = user
    # 10:00 UTC = 15:00 Karachi on the 11th and 12th; 19:30 UTC on the 12th = 00:30 Karachi on the 13th
    for ts in (datetime(2026, 10, 11, 10), datetime(2026, 10, 12, 10), datetime(2026, 10, 12, 19, 30)):
        save(client, h, started_at=ts, tz="Asia/Karachi")
    today(date(2026, 10, 13))
    ov = client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()
    assert ov["current_streak_days"] == 3 and ov["best_streak_days"] == 3     # in UTC it would be 2
    today(date(2026, 10, 14))                                                  # no session yet today
    assert client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()["current_streak_days"] == 3
    today(date(2026, 10, 15))
    assert client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()["current_streak_days"] == 0


def test_accuracy_is_rep_weighted_and_excludes_incomplete(client, user, today):
    _, h = user
    rep = lambda acc: {"valid": True, "accuracy_score": acc, "errors": []}
    save(client, h, started_at=datetime(2026, 10, 10, 9), reps=[{**rep(90.0), "rep_number": i + 1} for i in range(10)])
    save(client, h, started_at=datetime(2026, 10, 11, 9), reps=[{**rep(60.0), "rep_number": i + 1} for i in range(30)])
    save(client, h, started_at=datetime(2026, 10, 11, 12), active_seconds=5,                    # incomplete
         reps=[{**rep(10.0), "rep_number": 1}])
    save(client, h, started_at=datetime(2026, 10, 11, 13), exercise="posture_analysis",         # not an exercise
         reps=[{**rep(20.0), "rep_number": 1}])
    today(date(2026, 10, 12))
    ov = client.get("/api/v1/analytics/overview?tz=UTC", headers=h).json()
    assert ov["avg_accuracy"] == 67.5                 # (90×10 + 60×30) / 40, not (90 + 60) / 2
    assert ov["total_sessions"] == 2 and ov["total_valid_reps"] == 40
    assert ov["avg_accuracy_prev"] is None and ov["avg_accuracy_text"] == "First 30 days, keep going"
    assert len(ov["recent_sessions"]) == 4            # history still shows every session
    ex = client.get("/api/v1/analytics/exercises?period=month&tz=UTC", headers=h).json()["exercises"]
    assert [e["exercise_type"] for e in ex] == ["squat"] and ex[0]["sessions"] == 2   # Oct 10–11 are last week


def test_accuracy_delta_against_previous_30_days(client, user, today):
    _, h = user
    save(client, h, started_at=datetime(2026, 9, 1, 9), reps=[{"rep_number": 1, "valid": True, "accuracy_score": 70.0, "errors": []}])
    save(client, h, started_at=datetime(2026, 10, 10, 9), reps=[{"rep_number": 1, "valid": True, "accuracy_score": 80.0, "errors": []}])
    today(date(2026, 10, 12))
    ov = client.get("/api/v1/analytics/overview?tz=UTC", headers=h).json()
    assert ov["avg_accuracy"] == 80.0 and ov["avg_accuracy_prev"] == 70.0 and ov["avg_accuracy_text"] == "+10.0% vs last 30 days"


def test_progress_week_buckets_and_best_bucket_tie_break(client, user, today):
    _, h = user
    rep = lambda n, acc: [{"rep_number": i + 1, "valid": True, "accuracy_score": acc, "errors": []} for i in range(n)]
    save(client, h, started_at=datetime(2026, 10, 12, 9), reps=rep(10, 88.0))     # Mon
    save(client, h, started_at=datetime(2026, 10, 13, 9), reps=rep(25, 88.0))     # Tue — same accuracy, more reps
    save(client, h, started_at=datetime(2026, 10, 14, 9), reps=rep(40, 80.0))     # Wed
    today(date(2026, 10, 15))
    p = client.get("/api/v1/analytics/progress?period=week&tz=UTC", headers=h).json()
    assert [b["label"] for b in p["buckets"]] == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    assert [b["sessions"] for b in p["buckets"]][:4] == [1, 1, 1, 0]
    assert p["buckets"][3]["accuracy"] is None                     # no fake values on empty days
    assert p["best_bucket"]["label"] == "Tue"
    assert p["totals"]["sessions"] == 3 and p["totals"]["valid_reps"] == 75
    assert p["totals"]["accuracy"] == round((88 * 35 + 80 * 40) / 75, 1)
    m = client.get("/api/v1/analytics/progress?period=month&tz=UTC", headers=h).json()
    assert [b["label"] for b in m["buckets"]] == ["W1", "W2", "W3", "W4", "W5"] and m["buckets"][1]["sessions"] == 3


def test_errors_merge_sides_and_rank(client, user, today):
    _, h = user
    save(client, h, started_at=datetime(2026, 10, 12, 9), error_counts={"knee_valgus_left": 3, "knee_valgus_right": 2, "forward_lean": 4})
    save(client, h, started_at=datetime(2026, 10, 13, 9), exercise="dumbbell_bicep_curl", error_counts={"elbow_drift_left": 1})
    today(date(2026, 10, 14))
    e = client.get("/api/v1/analytics/errors?period=week&tz=UTC", headers=h).json()["errors"]
    assert e[0] == {"key": "knee_valgus", "label": "Knee valgus", "count": 5, "sides": {"left": 3, "right": 2}, "trend": 5}
    assert [x["key"] for x in e] == ["knee_valgus", "forward_lean", "elbow_drift"]
    only_curl = client.get("/api/v1/analytics/errors?period=week&exercise=dumbbell_bicep_curl&tz=UTC", headers=h).json()["errors"]
    assert [x["key"] for x in only_curl] == ["elbow_drift"]
    ex = client.get("/api/v1/analytics/exercises?period=week&tz=UTC", headers=h).json()["exercises"]
    assert next(x for x in ex if x["exercise_type"] == "squat")["top_error"]["label"] == "Knee valgus"


def test_key_metric_weekly_medians(client, user, today):
    _, h = user
    rep = lambda km: {"valid": True, "accuracy_score": 85.0, "key_metric": km, "errors": []}
    w1 = [100.0, 104.0, 110.0]           # median 104
    w2 = [92.0, 96.0, 98.0, 99.0]        # median 97
    save(client, h, started_at=datetime(2026, 10, 6, 9), reps=[{**rep(k), "rep_number": i + 1} for i, k in enumerate(w1)])
    save(client, h, started_at=datetime(2026, 10, 13, 9), reps=[{**rep(k), "rep_number": i + 1} for i, k in enumerate(w2)])
    today(date(2026, 10, 14))
    km = client.get("/api/v1/analytics/key-metrics?weeks=8&tz=UTC", headers=h).json()["exercises"]
    sq = km[0]
    assert sq["exercise_type"] == "squat" and [w["median"] for w in sq["weeks"]] == [104.0, 97.0]
    assert sq["better"] == "lower" and sq["trend"] == "improving" and sq["unit"] == "°"


def test_analytics_stay_fast_with_1000_sessions(client, user, today):
    """< 300 ms per endpoint for a user with 1,000 sessions (SQL aggregation, not Python loops)."""
    u, h = user
    with engine.begin() as c:
        c.execute(text("""
            INSERT INTO workout_sessions (id, user_id, client_session_id, mode, exercise_type, started_at, ended_at,
                timezone, duration_seconds, active_seconds, overall_score, total_reps, reps_valid, reps_rejected,
                status, error_counts)
            SELECT gen_random_uuid(), :uid, gen_random_uuid(), 'gym',
                   (ARRAY['squat','deadlift','dumbbell_bicep_curl','hip_thrust','pushup','dumbbell_side_bend','dumbbell_bent_over_row'])[1 + g % 7],
                   TIMESTAMP '2024-01-01' + g * INTERVAL '17 hours', TIMESTAMP '2024-01-01' + g * INTERVAL '17 hours' + INTERVAL '5 min',
                   'Asia/Karachi', 300, 240, 70 + (g % 25), 12, 11, 1,
                   CASE WHEN g % 20 = 0 THEN 'incomplete' ELSE 'completed' END,
                   jsonb_build_object('knee_valgus_left', g % 3, 'forward_lean', g % 2)
            FROM generate_series(1, 1000) g"""), {"uid": u.id})
        c.execute(text("""
            INSERT INTO exercise_sets (id, session_id, user_id, exercise_type, rep_count)
            SELECT gen_random_uuid(), id, user_id, exercise_type, 11 FROM workout_sessions WHERE user_id = :uid"""), {"uid": u.id})
        c.execute(text("""
            INSERT INTO rep_data (set_id, attempt_index, rep_number, accuracy_score, key_metric, valid)
            SELECT es.id, r, r + 1, 80, 90 + r, TRUE FROM exercise_sets es, generate_series(0, 10) r WHERE es.user_id = :uid"""), {"uid": u.id})
    today(date(2026, 4, 20))
    urls = ["overview?tz=Asia/Karachi", "progress?period=week&tz=Asia/Karachi", "progress?period=month&tz=Asia/Karachi",
            "exercises?period=month&tz=Asia/Karachi", "errors?period=month&tz=Asia/Karachi", "key-metrics?weeks=8&tz=Asia/Karachi"]
    for u_ in urls:
        client.get(f"/api/v1/analytics/{u_}", headers=h)              # warm-up
        t0 = time.perf_counter()
        r = client.get(f"/api/v1/analytics/{u_}", headers=h)
        ms = (time.perf_counter() - t0) * 1000
        assert r.status_code == 200, r.text
        print(f"PERF {u_.split("?")[0]:12s} {ms:6.1f} ms")
        assert ms < 300, f"{u_} took {ms:.0f} ms"
    assert client.get("/api/v1/analytics/overview?tz=Asia/Karachi", headers=h).json()["total_sessions"] == 950
