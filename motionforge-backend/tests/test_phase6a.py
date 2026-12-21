"""Checkpoint 6a: the suggested workout window (design-choice rules, pure), preferences API (partial updates,
set-up steps, no inferred diet rules, layer OFF for users without a row), "I'll manage my own plan" (insights
only, no proposals stored), export and deletion."""
import pytest
from sqlalchemy import text

from app.preferences import window as W
from tests.conftest import make_user

# these tests cover the self-directed mode, switched off in the app by EVERYONE_GUIDED (docs/nutrition-modes.md)
pytestmark = pytest.mark.usefixtures("allow_self_mode")


# ── workout window (pure) ─────────────────────────────────────────────────────
def test_preferred_time_when_free():
    w = W.suggest(wake="07:00", work_start="09:00", work_end="17:00", meals=["08:00", "13:00", "20:00"], preferred="18:00")
    assert (w["start"], w["end"], w["reason"]) == ("18:00", "18:30", "preferred")


def test_preferred_inside_work_moves_to_after_work():
    w = W.suggest(wake="07:00", work_start="09:00", work_end="17:00", meals=["13:00"], preferred="10:00", session_min=40)
    assert (w["start"], w["end"], w["reason"]) == ("17:00", "17:40", "after_work")


def test_meal_blocks_the_next_hour():
    # dinner at 17:30 blocks 17:30–18:30; preferred 17:45 overlaps → after work: 17:00–17:30 ends as dinner starts
    w = W.suggest(wake="07:00", work_start="09:00", work_end="17:00", meals=["17:30"], preferred="17:45", session_min=30)
    assert (w["start"], w["reason"]) == ("17:00", "after_work")
    # a 45-min session doesn't fit before dinner → after the meal block
    w = W.suggest(wake="07:00", work_start="09:00", work_end="17:00", meals=["17:30"], preferred="17:45", session_min=45)
    assert (w["start"], w["reason"]) == ("18:30", "after_work")
    assert W.MEAL_BLOCK_MIN == 60


def test_a_session_ending_exactly_at_a_meal_is_fine():
    w = W.suggest(wake="06:00", work_start=None, work_end=None, meals=["19:00"], preferred="18:30", session_min=30)
    assert (w["start"], w["reason"]) == ("18:30", "preferred")


def test_night_shift_wraps_past_midnight():
    # works 22:00–06:00, wakes 14:00: preferred 23:00 is at work → the first free slot from waking
    w = W.suggest(wake="14:00", work_start="22:00", work_end="06:00", meals=["14:30", "19:00"], preferred="23:00")
    assert (w["reason"], w["start"]) == ("first_free", "14:00")         # 14:00–14:30, before the 14:30 meal
    w = W.suggest(wake="14:00", work_start="22:00", work_end="06:00", meals=["14:30", "19:00"], preferred="23:00", session_min=45)
    assert (w["reason"], w["start"]) == ("first_free", "15:30")


def test_never_after_latest_end_or_before_waking():
    w = W.suggest(wake="08:00", work_start=None, work_end=None, meals=[], preferred="23:00", session_min=45)
    assert w["reason"] == "first_free" and w["start"] == "08:00"
    w = W.suggest(wake="08:00", work_start=None, work_end=None, meals=[], preferred="06:00")
    assert w["start"] == "08:00"


def test_no_free_slot_keeps_the_preferred_time_and_says_so():
    w = W.suggest(wake="06:00", work_start="06:00", work_end="22:30", meals=[], preferred="12:00", session_min=60)
    assert (w["start"], w["reason"]) == ("12:00", "no_free_slot")


def test_session_length_is_clamped_and_defaults():
    assert W.suggest(wake=None, work_start=None, work_end=None, meals=[], preferred="18:00")["session_min"] == 30
    assert W.suggest(wake=None, work_start=None, work_end=None, meals=[], preferred="18:00", session_min=500)["session_min"] == 120


@pytest.mark.parametrize("wake,ws,we,meals,pref,mins", [
    ("07:00", "09:00", "17:00", ["08:00", "13:00", "20:00"], "18:00", 30),
    ("05:30", "08:00", "16:00", ["06:00", "12:30", "19:30"], "13:00", 45),
    ("14:00", "22:00", "06:00", ["14:30", "19:00"], "23:00", 30),
    ("09:00", None, None, ["10:00", "14:00", "21:00"], None, 20),
])
def test_window_never_overlaps_work_or_the_hour_after_a_meal_unless_no_slot(wake, ws, we, meals, pref, mins):
    w = W.suggest(wake=wake, work_start=ws, work_end=we, meals=meals, preferred=pref, session_min=mins)
    if w["reason"] == "no_free_slot":
        return
    s, e = W.hm(w["start"]), W.hm(w["end"])
    busy = W._busy(W.hm(wake), (W.hm(ws), W.hm(we)) if ws else None, [W.hm(m) for m in meals])
    assert all(e <= a or s >= b for a, b in busy)


# ── preferences API ───────────────────────────────────────────────────────────
def test_existing_users_have_the_layer_off_and_nothing_set_up(client, user):
    _, h = user
    p = client.get("/api/v1/preferences", headers=h).json()
    assert p["nutrition_enabled"] is False and p["setup_done"] is False and p["saved"] is False
    assert p["diet_rules"] == [] and p["cuisines"] == [] and p["coaching_style"] == "guided"


def test_partial_updates_and_setup_steps(client, user):
    _, h = user
    r = client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers=h).json()
    assert r["nutrition_enabled"] and not r["setup_done"]
    client.put("/api/v1/preferences", json={"step": "food", "cuisines": ["south_asian"], "diet_rules": ["halal", "no_pork"],
                                            "allergies": [" peanuts ", "peanuts", "", "shellfish"]}, headers=h)
    client.put("/api/v1/preferences", json={"step": "goal"}, headers=h)
    r = client.put("/api/v1/preferences", json={"step": "routine", "wake_time": "06:30", "work_start": "09:00", "work_end": "17:00",
                                                "meal_times": ["20:00", "08:00", "13:30"], "workout_time": "18:00"}, headers=h).json()
    assert r["setup_steps"] == ["goal", "food", "routine"] and r["diet_rules"] == ["halal", "no_pork"]
    assert r["allergies"] == ["peanuts", "shellfish"] and r["meal_times"] == ["08:00", "13:30", "20:00"]
    assert r["nutrition_enabled"] is True                       # untouched by the later partial updates
    win = {"start": "18:00", "end": "18:30", "reason": "preferred", "session_min": 30}
    r = client.put("/api/v1/preferences", json={"step": "window", "workout_window": win, "finish": True}, headers=h).json()
    assert r["setup_done"] and r["workout_window"]["start"] == "18:00" and r["setup_steps"][-1] == "window"


def test_validation(client, user):
    _, h = user
    for body in ({"diet_rules": ["keto"]}, {"cuisines": ["italian"]}, {"wake_time": "7am"}, {"meal_times": ["25:00"]},
                 {"coaching_style": "boss"}, {"country": "PK"}, {"meal_times": ["08:00"] * 7}):
        assert client.put("/api/v1/preferences", json=body, headers=h).status_code == 422, body


def test_nothing_is_inferred_from_country_or_language(client, user):
    _, h = user
    client.post("/api/v1/profile/me", json={"full_name": "Ali Khan", "age": 30, "height_cm": 175, "weight_kg": 75}, headers=h)
    r = client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers={**h, "Accept-Language": "ur-PK"}).json()
    assert r["diet_rules"] == [] and r["cuisines"] == []


def test_window_preview(client, user):
    _, h = user
    r = client.post("/api/v1/preferences/workout-window", json={"wake_time": "07:00", "work_start": "09:00", "work_end": "17:00",
                                                                 "meal_times": ["13:00"], "workout_time": "10:00", "session_min": 40}, headers=h)
    assert r.status_code == 200 and r.json()["start"] == "17:00"


def test_preferences_are_private_exported_and_deleted(client, db):
    u, h = make_user()
    _, h2 = make_user()
    client.put("/api/v1/preferences", json={"diet_rules": ["vegetarian"], "nutrition_enabled": True}, headers=h)
    assert client.get("/api/v1/preferences", headers=h2).json()["diet_rules"] == []
    assert client.get("/api/v1/users/me/export", headers=h).json()["preferences"]["diet_rules"] == ["vegetarian"]
    assert client.delete("/api/v1/users/me", headers=h).status_code in (200, 204)
    assert db.execute(text("SELECT count(*) FROM user_preferences WHERE user_id = :u"), {"u": u.id}).scalar() == 0


# ── "I'll manage my own plan": insights only ──────────────────────────────────
def test_self_directed_users_get_insights_and_no_proposal_rows(client, user):
    from tests.test_phase5_coach import BASE, _seed_ready_user
    _, h = user
    _seed_ready_user(client, h)
    client.put("/api/v1/preferences", json={"coaching_style": "self"}, headers=h)
    body = client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    squat = {i["exercise"]: i for i in body["items"]}["squat"]
    assert squat["action"] == "insight" and "+2 reps (10 → 12)" in squat["message"] and body["coaching_style"] == "self"
    assert body["history"] == [] and body["waiting"] == 0
    # back to guided: the proposal is made
    client.put("/api/v1/preferences", json={"coaching_style": "guided"}, headers=h)
    body = client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    assert {i["exercise"]: i for i in body["items"]}["squat"]["action"] == "proposal" and body["waiting"] == 1
