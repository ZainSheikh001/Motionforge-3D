"""Gym / Athlete modes: session.mode is stored as sent (never derived from the exercise),
athlete_metrics round-trips (strict schema), and the analytics Mode filter."""
from datetime import date, datetime

from app.analytics import service as A
from tests.conftest import make_record

METRICS = {"reps_per_min": 18.5, "consistency_pct": 80, "fatigue": {"first_third_accuracy": 92, "last_third_accuracy": 78,
           "drop": 14, "message": "Your form dropped in the last reps; rest longer between sets."},
           "challenge": {"duration_s": 60, "score": 21, "personal_best": 21, "previous_best": 18, "new_best": True}}


def test_mode_is_stored_as_sent_for_the_same_exercise(client, user):
    _, h = user
    a = client.post("/api/v1/sessions/complete", json=make_record(exercise="squat", mode="athlete"), headers=h).json()
    g = client.post("/api/v1/sessions/complete", json=make_record(exercise="squat", mode="gym"), headers=h).json()
    assert (a["mode"], g["mode"]) == ("athlete", "gym")


def test_athlete_metrics_round_trip_and_show_in_history(client, user):
    _, h = user
    r = client.post("/api/v1/sessions/complete", json=make_record(mode="athlete", exercise="pushup", athlete_metrics=METRICS), headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["athlete_metrics"]["challenge"]["score"] == 21
    rows = client.get("/api/v1/sessions", headers=h).json()["items"]
    assert rows[0]["athlete_metrics"]["reps_per_min"] == 18.5
    # gym session: no metrics
    g = client.post("/api/v1/sessions/complete", json=make_record(mode="gym"), headers=h).json()
    assert g["athlete_metrics"] is None


def test_athlete_metrics_are_strict(client, user):
    _, h = user
    bad = {**METRICS, "frames": [1, 2]}
    assert client.post("/api/v1/sessions/complete", json=make_record(mode="athlete", athlete_metrics=bad), headers=h).status_code == 422
    bad2 = {**METRICS, "consistency_pct": 140}
    assert client.post("/api/v1/sessions/complete", json=make_record(mode="athlete", athlete_metrics=bad2), headers=h).status_code == 422


def test_analytics_mode_filter(client, user, monkeypatch):
    _, h = user
    monkeypatch.setattr(A, "_today", lambda tz: date(2026, 10, 12))
    for mode, n in (("gym", 2), ("athlete", 1)):
        for _ in range(n):
            assert client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, 12, 10), mode=mode), headers=h).status_code == 201
    get = lambda path: client.get(f"/api/v1/analytics/{path}", headers=h).json()
    assert get("overview")["total_sessions"] == 3
    assert get("overview?mode=gym")["total_sessions"] == 2
    assert get("overview?mode=athlete")["total_sessions"] == 1
    assert all(s["mode"] == "athlete" for s in get("overview?mode=athlete")["recent_sessions"])
    assert get("progress?period=week&mode=athlete")["totals"]["sessions"] == 1
    assert get("exercises?mode=gym")["exercises"][0]["sessions"] == 2
    assert client.get("/api/v1/analytics/overview?mode=rehab", headers=h).status_code == 422


def _challenge(score, **extra):
    return {"reps_per_min": float(score), "consistency_pct": 80, "fatigue": None,
            "challenge": {"duration_s": 60, "score": score, **extra}}


def test_challenge_personal_best_is_decided_by_the_server(client, user):
    _, h = user
    post = lambda ex, m: client.post("/api/v1/sessions/complete", json=make_record(mode="athlete", exercise=ex, athlete_metrics=m), headers=h).json()
    # the app's own guess (e.g. a stale browser value) is ignored
    first = post("pushup", _challenge(18, personal_best=400, new_best=False))["athlete_metrics"]["challenge"]
    assert (first["personal_best"], first["previous_best"], first["new_best"]) == (18, None, True)
    worse = post("pushup", _challenge(15))["athlete_metrics"]["challenge"]
    assert (worse["personal_best"], worse["previous_best"], worse["new_best"]) == (18, 18, False)
    better = post("pushup", _challenge(22))["athlete_metrics"]["challenge"]
    assert (better["personal_best"], better["previous_best"], better["new_best"]) == (22, 18, True)
    # per exercise, and a session without a challenge doesn't count
    other = post("squat", _challenge(9))["athlete_metrics"]["challenge"]
    assert other["new_best"] and other["previous_best"] is None
    post("pushup", {"reps_per_min": 30.0, "consistency_pct": None, "fatigue": None, "challenge": None})
    get = lambda ex: client.get(f"/api/v1/sessions/personal-best?exercise={ex}", headers=h).json()["personal_best"]
    assert (get("pushup"), get("squat"), get("dumbbell_side_bend")) == (22, 9, None)
    assert client.get("/api/v1/sessions/personal-best?exercise=lunge", headers=h).status_code == 422


def test_personal_best_is_per_user(client, user):
    from tests.conftest import make_user
    _, h = user
    client.post("/api/v1/sessions/complete", json=make_record(mode="athlete", exercise="pushup", athlete_metrics=_challenge(30)), headers=h)
    _, h2 = make_user()
    assert client.get("/api/v1/sessions/personal-best?exercise=pushup", headers=h2).json()["personal_best"] is None
