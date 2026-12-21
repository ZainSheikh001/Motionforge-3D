"""GET /users/me/export — the caller's own data only, as a JSON download (D-2)."""
import json
from datetime import datetime

from tests.conftest import make_record, make_user


def test_export_contains_only_my_data(client):
    me, h = make_user()
    other, ho = make_user()
    client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, 12, 10, 0)), headers=h)
    client.post("/api/v1/sessions/complete", json=make_record(datetime(2026, 10, 13, 10, 0)), headers=ho)
    r = client.get("/api/v1/users/me/export", headers=h)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("application/json")
    assert "attachment" in r.headers.get("content-disposition", "")
    d = r.json()
    assert d["account"]["email"] == me.email
    assert len(d["sessions"]) == 1 and d["xp_events"] and d["badges"][0]["badge_key"] == "first_session"
    assert {"profile", "challenges", "exported_at", "export_version"} <= d.keys()
    body = json.dumps(d)
    assert other.email not in body and str(other.id) not in body
    assert "hashed_password" not in body


def test_export_requires_login(client):
    assert client.get("/api/v1/users/me/export").status_code == 401


def test_export_includes_my_meals_only(client):
    from tests.test_nutrition import meal
    me, h = make_user()
    _, ho = make_user()
    client.post("/api/v1/meals", json=meal(day="2026-11-25"), headers=h)
    client.post("/api/v1/meals", json=meal(day="2026-11-26", mode="text"), headers=h)
    client.post("/api/v1/meals", json=meal(), headers=ho)
    d = client.get("/api/v1/users/me/export", headers=h).json()
    assert [m["local_date"] for m in d["meals"]] == ["2026-11-25", "2026-11-26"]
    assert d["meals"][0]["items"][0]["food_id"] == "chicken_biryani" and d["meals"][0]["totals"]["kcal"] == 727.5
    assert client.get("/api/v1/users/me/export", headers=ho).json()["meals"].__len__() == 1


def test_export_includes_weights_targets_settings_and_coach_decisions(client):
    _, h = make_user()
    _, ho = make_user()
    client.put("/api/v1/weights/2026-11-25", json={"kg": 72.4}, headers=h)
    client.put("/api/v1/weights/2026-11-25", json={"kg": 90}, headers=ho)
    client.put("/api/v1/nutrition/profile", json={"sex": "female", "goal": "lose"}, headers=h)
    d = client.get("/api/v1/users/me/export", headers=h).json()
    assert d["weights"] == [{"date": "2026-11-25", "kg": 72.4}]
    assert d["nutrition_profile"]["sex"] == "female" and d["nutrition_profile"]["goal"] == "lose"
    assert d["plan_adjustments"] == []
    assert d["health_screening"] is None
    client.put("/api/v1/nutrition/screening", json={"currently_active": True, "symptoms": False, "known_disease": True}, headers=h)
    d = client.get("/api/v1/users/me/export", headers=h).json()
    assert d["health_screening"]["known_disease"] is True and d["health_screening"]["clearance_advised"] is True
    assert "target_history" in d


def test_deleting_the_user_removes_screening_and_target_history(client, db):
    from sqlalchemy import text
    u, h = make_user()
    client.post("/api/v1/profile/me", json={"full_name": "A B", "age": 30, "height_cm": 170, "weight_kg": 70}, headers=h)
    client.put("/api/v1/nutrition/screening", json={"currently_active": True, "symptoms": False, "known_disease": False}, headers=h)
    client.get("/api/v1/nutrition/targets", headers=h)
    q = "SELECT (SELECT count(*) FROM health_screenings WHERE user_id = :u), (SELECT count(*) FROM target_history WHERE user_id = :u)"
    assert tuple(db.execute(text(q), {"u": u.id}).one()) == (1, 1)
    assert client.delete("/api/v1/users/me", headers=h).status_code in (200, 204)
    assert tuple(db.execute(text(q), {"u": u.id}).one()) == (0, 0)
