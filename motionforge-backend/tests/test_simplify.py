"""Simplify the nutrition experience, checkpoint A (docs/nutrition-modes.md): everyone is Guided.

A saved "I'll manage my own plan" (coaching_style "self") stays in the database but is read as "guided" while
app.preferences.service.EVERYONE_GUIDED is True (the app's setting); the self-directed code is kept and tested
elsewhere with the `allow_self_mode` fixture.
"""
from app.preferences import service as P


def test_everyone_guided_is_on_in_the_app():
    assert P.EVERYONE_GUIDED is True


def test_a_saved_self_style_is_read_as_guided(client, user):
    from tests.test_phase5_coach import BASE, _seed_ready_user
    _, h = user
    _seed_ready_user(client, h)
    client.put("/api/v1/preferences", json={"coaching_style": "self"}, headers=h)
    prefs = client.get("/api/v1/preferences", headers=h).json()
    assert prefs["coaching_style"] == "self"                       # stored as the user chose: nothing rewritten
    body = client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    squat = {i["exercise"]: i for i in body["items"]}["squat"]
    assert body["coaching_style"] == "guided"
    assert squat["action"] == "proposal" and body["waiting"] == 1   # a suggestion to approve, not an insight


def test_levels_are_active_for_a_layer_on_user_who_chose_self(client, user):
    _, h = user
    client.put("/api/v1/preferences", json={"nutrition_enabled": True, "coaching_style": "self"}, headers=h)
    prefs = client.get("/api/v1/preferences", headers=h).json()
    assert prefs["levels_active"] is True and prefs["level"] in ("start", "build", "strong")


def test_the_self_mode_comes_back_when_switched_on(client, user, monkeypatch):
    monkeypatch.setattr(P, "EVERYONE_GUIDED", False)
    _, h = user
    client.put("/api/v1/preferences", json={"nutrition_enabled": True, "coaching_style": "self"}, headers=h)
    assert client.get("/api/v1/preferences", headers=h).json()["levels_active"] is False


# ── plan workouts vs free workouts (docs/nutrition-modes.md) ──────────────────
def _free_workout(client, h, days_ago, *, source="custom", injury="LOW"):
    import uuid
    from datetime import datetime, timedelta, timezone
    from tests.test_phase6b import make_record
    start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=days_ago, hours=1)
    # Joint Health #11: the Coach recomputes the level from the reps — a "HIGH" workout needs real knee faults
    errors = [{"key": "knee_valgus", "first_ms": 0, "peak_severity": 1.0, "duration_ms": 1500}] if injury.upper() == "HIGH" else []
    reps = [{"rep_number": i + 1, "valid": True, "accuracy_score": 92.0, "duration_ms": 1500, "key_metric": 95.0, "side": "body", "errors": errors} for i in range(10)]
    extra = dict(target={"sets": 3, "reps": 10, "rest_s": 90}, set_number=1, target_reached=True, group_id=str(uuid.uuid4())) if source == "custom" else {}
    rec = make_record(start, exercise="squat", reps=reps, accuracy=92.0, source=source, active_seconds=20 if errors else 60,
                      injury={"overall_score": 0, "overall_level": injury, "regions": {}, "flags": []}, **extra)
    r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert r.status_code == 201, r.text


def test_free_workouts_are_not_plan_progress(client):
    """Two strong weeks of CUSTOM sets: XP yes, but the Coach doesn't count them as plan days (no level up)."""
    from tests.test_phase6b import make_user, setup_user, review, workout
    _, h = make_user()
    setup_user(client, h, days=3)
    for d in (0, 2, 4, 7, 9, 11):
        _free_workout(client, h, d)
    assert review(client, h)["review"]["outcome"] != "progress"
    # the same weeks as PLAN workouts do level up (control)
    _, h2 = make_user()
    setup_user(client, h2, days=3)
    for d in (0, 2, 4, 7, 9, 11):
        workout(client, h2, d)
    assert review(client, h2)["review"]["outcome"] == "progress"


def test_free_workouts_still_count_for_safety(client):
    """A High injury level in a free workout still makes the Coach reduce: the body doesn't care if it was planned."""
    from tests.test_phase6b import make_user, setup_user, review, workout
    _, h = make_user(created_days_ago=14)
    setup_user(client, h, days=4)
    for d in (2, 4):
        workout(client, h, d)
    _free_workout(client, h, 0, injury="HIGH")
    assert review(client, h)["review"]["outcome"] == "reduce"
