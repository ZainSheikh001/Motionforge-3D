"""A database built only from migrations/ (conftest.py) serves the profile endpoints: the plan
columns the model uses (workout_goal, days_per_week, workout_plan — migration 014) exist with the
same types and defaults as on Supabase."""
from sqlalchemy import text

from app.database import SessionLocal


def test_profile_plan_columns_come_from_migrations():
    db = SessionLocal()
    try:
        rows = db.execute(text(
            "SELECT column_name, data_type, character_maximum_length, column_default FROM information_schema.columns "
            "WHERE table_name = 'profiles' AND column_name IN ('workout_goal', 'days_per_week', 'workout_plan')")).all()
    finally:
        db.close()
    cols = {r[0]: r[1:] for r in rows}
    assert cols["workout_goal"][:2] == ("character varying", 20) and "strength" in cols["workout_goal"][2]
    assert cols["days_per_week"][0] == "integer" and cols["days_per_week"][2] == "4"
    assert cols["workout_plan"][0] == "jsonb"


def test_get_profile_on_a_fresh_db(client, user):
    _, h = user
    r = client.get("/api/v1/profile/me", headers=h)          # creates the profile on first read
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["workout_goal"] == "strength" and body["days_per_week"] == 4 and body["workout_plan"] is None


def test_plan_columns_round_trip(client, user):
    _, h = user
    assert client.post("/api/v1/profile/me", json={"full_name": "Sana K", "fitness_level": "beginner"}, headers=h).status_code == 201
    r = client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "stamina", "days_per_week": 5}, headers=h)
    assert r.status_code == 200, r.text
    r = client.patch("/api/v1/profile/me/workout-plan", json={"workout_plan": {"days": [{"day": "Mon", "exercises": ["squat"]}]}}, headers=h)
    assert r.status_code == 200, r.text
    body = client.get("/api/v1/profile/me", headers=h).json()
    assert (body["workout_goal"], body["days_per_week"]) == ("stamina", 5)
    assert body["workout_plan"]["days"][0]["exercises"] == ["squat"]


def test_training_days_are_saved_validated_and_cleared(client, user):
    """Training days (2026-12-09): the user picks 1–6 weekdays (0 = Sun); saved in workout_plan, no migration."""
    _, h = user
    assert client.post("/api/v1/profile/me", json={"full_name": "Day Picker"}, headers=h).status_code == 201
    r = client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": 3, "training_days": [6, 0, 3]}, headers=h)
    assert r.status_code == 200, r.text
    body = client.get("/api/v1/profile/me", headers=h).json()
    assert body["days_per_week"] == 3 and body["workout_plan"]["training_days"] == [0, 3, 6]
    for bad in ({"days_per_week": 7, "training_days": [0, 1, 2, 3, 4, 5, 6]},     # no rest day
                {"days_per_week": 2, "training_days": [1, 1]},                    # a day twice
                {"days_per_week": 1, "training_days": [7]},                       # not a weekday
                {"days_per_week": 3, "training_days": [1, 3]},                    # count doesn't match
                {"days_per_week": 0}):
        r = client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "strength", **bad}, headers=h)
        assert r.status_code == 422, (bad, r.text)
    # an older client sending only a count: the default days for that count again
    assert client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": 4}, headers=h).status_code == 200
    body = client.get("/api/v1/profile/me", headers=h).json()
    assert body["days_per_week"] == 4 and body["workout_plan"] is None
