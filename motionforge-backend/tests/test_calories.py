"""SRS FE-1: calories burned per session (app/analytics/calories.py; docs/srs_gaps_check.md)."""
from app.analytics import calories as C


def test_met_follows_pace_inside_the_compendium_range():
    assert C.met_for("squat", 0, 120) == 3.0                      # no valid reps → 02056 general
    assert C.met_for("squat", 20, 60) == 4.75                     # halfway between 10 and 30 reps / min
    assert C.met_for("pushup", 100, 60) == 6.5                    # clamped at 02057 high intensity
    assert C.met_for("dumbbell_bent_over_row", 8, 60) == 3.5      # 02054
    assert C.met_for("dumbbell_bicep_curl", 40, 60) == 6.0        # 02050
    assert C.met_for("posture_analysis", 10, 60) is None


def test_kcal_formula_and_default_weight():
    assert C.session_kcal("pushup", 10, 600, 80) == {"kcal": 40.0, "met": 3.0, "weight_kg": 80.0, "default_weight": False}
    d = C.session_kcal("pushup", 10, 600, None)
    assert d["kcal"] == 35.0 and d["weight_kg"] == 70.0 and d["default_weight"] is True
    assert C.session_kcal("squat", 5, 0, 70) is None
    assert C.session_kcal("posture_analysis", 5, 60, 70) is None


# ── SRS FE-2: GET /analytics/calories ────────────────────────────────────────
from datetime import datetime, timedelta, timezone  # noqa: E402

from tests.conftest import make_record, make_user  # noqa: E402


def _save(client, h, days_ago, **kw):
    start = datetime.now(timezone.utc).replace(tzinfo=None, hour=10, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    r = client.post("/api/v1/sessions/complete", json=make_record(start, **kw), headers=h)
    assert r.status_code == 201, r.text


def _cal(client, h, period="week"):
    r = client.get("/api/v1/analytics/calories", params={"period": period, "tz": "UTC"}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_empty_state_never_fakes_data(client):
    _, h = make_user()
    body = _cal(client, h)
    assert body["sessions"] == 0 and body["total_kcal"] == 0 and body["delta_kcal"] is None
    assert body["delta_text"] == "First week" and all(b["kcal"] == 0 for b in body["buckets"])


def test_week_total_matches_the_sessions_and_first_week_without_history(client):
    _, h = make_user()
    client.post("/api/v1/profile/me", json=dict(full_name="Cal", age=30, height_cm=175, weight_kg=80), headers=h)
    _save(client, h, 0, active_seconds=120)                                  # 10 valid squats in 2 min = 5 / min → 3.0
    body = _cal(client, h)
    expected = C.session_kcal("squat", 10, 120, 80)["kcal"]                   # 3.0 × 80 × 2/60 = 8
    assert body["sessions"] == 1 and body["total_kcal"] == round(expected)
    assert sum(b["kcal"] for b in body["buckets"]) == round(expected)
    assert body["total_text"] == f"This week: {round(expected)} kcal"
    assert body["delta_text"] == "First week" and body["default_weight"] is False


def test_change_vs_the_previous_week_is_real(client):
    _, h = make_user()                                                       # no profile weight → 70 kg
    _save(client, h, 0, active_seconds=600)
    _save(client, h, 7, active_seconds=300)
    body = _cal(client, h)
    now = round(C.session_kcal("squat", 10, 600, None)["kcal"])
    before = round(C.session_kcal("squat", 10, 300, None)["kcal"])
    assert body["prev_total_kcal"] == before and body["delta_kcal"] == now - before
    assert body["delta_text"] == f"+{now - before} kcal vs last week"
    assert body["default_weight"] is True and body["weight_kg"] == 70.0


def test_incomplete_and_posture_sessions_add_nothing(client):
    _, h = make_user()
    _save(client, h, 0, active_seconds=10)                                   # too short → not completed
    _save(client, h, 0, exercise="posture_analysis", reps=[], active_seconds=300)
    assert _cal(client, h)["sessions"] == 0


# ── SRS D: calories per exercise add up to the chart total ──────────────────
def test_per_exercise_kcal_adds_up_to_the_chart_total(client):
    _, h = make_user()
    client.post("/api/v1/profile/me", json=dict(full_name="Cal", age=30, height_cm=175, weight_kg=73), headers=h)
    _save(client, h, 0, active_seconds=137)
    _save(client, h, 0, active_seconds=211, exercise="pushup")
    _save(client, h, 0, active_seconds=95, exercise="pushup")
    body = _cal(client, h)
    ex = body["by_exercise"]
    assert set(ex) == {"squat", "pushup"} and ex["pushup"]["sessions"] == 2
    assert sum(e["kcal"] for e in ex.values()) == body["total_kcal"] == sum(b["kcal"] for b in body["buckets"])
    # each session rounded once (half up) — the same number the Session Summary shows
    per = [int(C.session_kcal(e, 10, s, 73)["kcal"] + 0.5) for e, s in (("squat", 137), ("pushup", 211), ("pushup", 95))]
    assert body["total_kcal"] == sum(per) and ex["squat"]["kcal"] == per[0]


# ── consistency: Journey, Analytics and the Session Summary agree ────────────
def _three_sessions(client, h):
    _save(client, h, 0, active_seconds=137)                                   # 10 valid squats
    _save(client, h, 0, active_seconds=30, exercise="pushup")                 # 10 push-ups in 30 s = 20 / min → MET 4.75
    _save(client, h, 0, active_seconds=211, exercise="dumbbell_bicep_curl")


def _journey_today(client, h):
    j = client.get("/api/v1/nutrition/journey?weeks=1&tz=UTC", headers=h).json()
    return j, next(d for d in j["days"] if d["date"] == j["today"])


def _analytics_today(client, h):
    body = _cal(client, h, "week")
    today = datetime.now(timezone.utc).date().isoformat()
    return body, next(b for b in body["buckets"] if b["key"] == today)


def test_journey_analytics_and_summary_agree_for_the_same_sessions(client):
    _, h = make_user()
    client.post("/api/v1/profile/me", json=dict(full_name="Same", age=30, height_cm=175, weight_kg=82), headers=h)
    _three_sessions(client, h)
    # the Session Summary shows Math.round(session_kcal) per session = session_kcal_whole (parity-tested in the frontend)
    summary = [C.session_kcal_whole(e, 10, s, 82) for e, s in (("squat", 137), ("pushup", 30), ("dumbbell_bicep_curl", 211))]
    j, jday = _journey_today(client, h)
    body, aday = _analytics_today(client, h)
    assert jday["workout_kcal"] == aday["kcal"] == body["total_kcal"] == sum(summary)
    assert j["burn_weight_kg"] == 82.0 and j["burn_default_weight"] is False
    assert C.met_for("pushup", 10, 30) == 4.75 and C.met_for("squat", 10, 137) == 3.0       # pace-adjusted on Journey too


def test_without_a_weight_every_screen_uses_70_kg_and_says_so(client):
    _, h = make_user()                                                        # no profile at all
    _three_sessions(client, h)
    summary = [C.session_kcal_whole(e, 10, s, None) for e, s in (("squat", 137), ("pushup", 30), ("dumbbell_bicep_curl", 211))]
    j, jday = _journey_today(client, h)
    body, aday = _analytics_today(client, h)
    assert jday["workout_kcal"] == aday["kcal"] == sum(summary)
    assert j["burn_default_weight"] is True and j["burn_weight_kg"] == 70.0 and body["default_weight"] is True
