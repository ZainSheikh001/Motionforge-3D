"""Nutrition API: meal -> database -> daily totals, idempotent saves (outbox retries), edit / delete,
ownership, validation (no image data, impossible values), feedback, settings, the food_items seed."""
import uuid
from pathlib import Path

from sqlalchemy import text

from tests.conftest import make_user

ROOT = Path(__file__).resolve().parents[2]


def item(food_id="chicken_biryani", grams=375.0, **kw):
    # nutrients exactly as the app computes them: per-100 g value x grams / 100 (chicken_biryani: 194 kcal,
    # 9.1 P, 23.8 C, 6.7 F, 0.8 fibre per 100 g — food_items.csv)
    per = {"chicken_biryani": (194.0, 9.1, 23.8, 6.7, 0.8), "roti": None}
    if food_id in per and per[food_id]:
        k, p, c, f, fb = per[food_id]
        base = dict(kcal=round(k * grams / 100, 1), protein=round(p * grams / 100, 1), carbs=round(c * grams / 100, 1),
                    fat=round(f * grams / 100, 1), fiber=round(fb * grams / 100, 1))
    else:
        base = dict(kcal=kw.pop("kcal"), protein=kw.pop("protein"), carbs=kw.pop("carbs"), fat=kw.pop("fat"), fiber=kw.pop("fiber", None))
    return {"food_id": food_id, "grams": grams, "name_source": "photo", "portion_source": "default_serving",
            "confidence": 0.91, **base, **kw}


def meal(items=None, day="2026-11-26", **kw):
    m = dict(client_meal_id=str(uuid.uuid4()), eaten_at=f"{day}T08:30:00Z", timezone="Asia/Karachi", local_date=day,
             meal_type="lunch", mode="photo", app_version="test", items=[item()] if items is None else items)
    m.update(kw)
    return m


def _food(db, fid):
    return db.execute(text("SELECT kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g FROM food_items WHERE id = :i"), {"i": fid}).one()


def test_seed_loaded_and_matches_the_pipeline_copy(db):
    assert db.execute(text("SELECT COUNT(*) FROM food_items")).scalar() == 63
    k = _food(db, "chicken_biryani")
    assert float(k[0]) == 194.0 and float(k[3]) == 6.7
    seed = (ROOT / "ml-pipeline" / "food" / "nutrition" / "food_items_seed.sql").read_text(encoding="utf-8")
    mig = (ROOT / "motionforge-backend" / "migrations" / "017_food_items_seed.sql").read_text(encoding="utf-8")
    assert mig.endswith(seed), "017 is out of date: copy nutrition/food_items_seed.sql again"


def test_meal_to_database_to_daily_totals(client, user, db):
    """Integration: two meals on one local day + one on the next -> the day's totals are their sum."""
    _, h = user
    roti = _food(db, "roti")
    r_item = dict(food_id="roti", grams=80.0, pieces=2, kcal=round(float(roti[0]) * 0.8, 1), protein=round(float(roti[1]) * 0.8, 1),
                  carbs=round(float(roti[2]) * 0.8, 1), fat=round(float(roti[3]) * 0.8, 1), fiber=round(float(roti[4]) * 0.8, 1),
                  name_source="text", portion_source="text")
    a = client.post("/api/v1/meals", json=meal([item()]), headers=h)
    b = client.post("/api/v1/meals", json=meal([r_item], mode="text", meal_type="dinner"), headers=h)
    c = client.post("/api/v1/meals", json=meal([item(grams=200.0)], day="2026-11-27"), headers=h)
    assert (a.status_code, b.status_code, c.status_code) == (201, 201, 201), a.text + b.text + c.text
    d = client.get("/api/v1/meals/daily", params={"date": "2026-11-26"}, headers=h).json()
    assert d["meal_count"] == 2
    exp = {k: round(a.json()["totals"][k] + b.json()["totals"][k], 1) for k in ("kcal", "protein", "carbs", "fat", "fiber")}
    assert d["totals"] == exp
    assert d["totals"]["kcal"] == round(727.5 + round(float(roti[0]) * 0.8, 1), 1)
    days = client.get("/api/v1/meals/days", params={"from": "2026-11-20", "to": "2026-11-30"}, headers=h).json()["days"]
    assert [x["date"] for x in days] == ["2026-11-27", "2026-11-26"] and days[0]["totals"]["kcal"] == 388.0
    assert db.execute(text("SELECT COUNT(*) FROM meal_items")).scalar() == 3


def test_save_is_idempotent_on_client_meal_id(client, user, db):
    _, h = user
    m = meal()
    first = client.post("/api/v1/meals", json=m, headers=h)
    again = client.post("/api/v1/meals", json=m, headers=h)
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["id"] == again.json()["id"]
    assert db.execute(text("SELECT COUNT(*) FROM meal_logs")).scalar() == 1
    assert db.execute(text("SELECT COUNT(*) FROM meal_items")).scalar() == 1


def test_edit_and_delete(client, user):
    _, h = user
    mid = client.post("/api/v1/meals", json=meal(), headers=h).json()["id"]
    r = client.put(f"/api/v1/meals/{mid}", json={"meal_type": "dinner", "items": [item(grams=300.0, portion_source="user", name_source="user")]}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["meal_type"] == "dinner" and r.json()["totals"]["kcal"] == 582.0 and len(r.json()["items"]) == 1
    assert client.delete(f"/api/v1/meals/{mid}", headers=h).status_code == 204
    assert client.get(f"/api/v1/meals/{mid}", headers=h).status_code == 404
    assert client.get("/api/v1/meals/daily", params={"date": "2026-11-26"}, headers=h).json()["totals"]["kcal"] == 0


def test_users_only_see_their_own_meals(client, user):
    _, h = user
    _, h2 = make_user()
    m = meal()
    mid = client.post("/api/v1/meals", json=m, headers=h).json()["id"]
    assert client.get(f"/api/v1/meals/{mid}", headers=h2).status_code == 404
    assert client.delete(f"/api/v1/meals/{mid}", headers=h2).status_code == 404
    assert client.get("/api/v1/meals", headers=h2).json()["meals"] == []
    assert client.post("/api/v1/meals", json=m, headers=h2).status_code == 409      # someone else's client_meal_id
    assert client.get("/api/v1/meals").status_code == 401


def test_validation_refuses_bad_records(client, user):
    _, h = user
    bad = [
        meal([item(food_id="unicorn_stew", kcal=10, protein=1, carbs=1, fat=1)]),     # not in food_items
        meal([item(grams=100.0) | {"kcal": 950.0}]),                                   # > 9.1 kcal per g
        meal([item(grams=100.0) | {"kcal": 500.0}]),                                   # 2.6x the table value
        meal([item(grams=100.0) | {"protein": 90.0, "carbs": 30.0}]),                  # macros heavier than the food
        meal([item() | {"image": "data:image/jpeg;base64,AAAA"}]),                    # image data: unknown field
        meal(photo="AAAA"),                                                            # same at meal level
        meal([]),                                                                      # no items
        meal(eaten_at="2026-11-26T08:30:00"),                                          # no timezone
        meal(mode="video"),
    ]
    for b in bad:
        assert client.post("/api/v1/meals", json=b, headers=h).status_code == 422, b
    big = meal(note="x" * 40000)
    assert client.post("/api/v1/meals", json=big, headers=h).status_code == 413


def test_oil_level_and_size_changes_within_the_allowed_range_are_accepted(client, user):
    _, h = user
    it = item(grams=262.5, size_factor=0.7, oil_level="more")
    it["fat"] = round(it["fat"] * 1.13, 1)
    it["kcal"] = round(it["kcal"] + 9 * (it["fat"] - round(6.7 * 2.625, 1)), 1)
    assert client.post("/api/v1/meals", json=meal([it]), headers=h).status_code == 201


def test_feedback_is_idempotent_and_holds_only_prediction_and_choice(client, user, db):
    _, h = user
    ev = dict(client_event_id=str(uuid.uuid4()), predicted_top1="pulao", predicted_top3=["pulao", "chicken_biryani", "plain_rice"],
              chosen_dish="chicken_biryani", confidence=0.61, model_version="siglip-b16-q4 + classifier 2026-11-23",
              created_at="2026-11-26T08:31:00Z")
    assert client.post("/api/v1/nutrition/feedback", json={"events": [ev]}, headers=h).json() == {"saved": 1, "skipped": 0}
    assert client.post("/api/v1/nutrition/feedback", json={"events": [ev]}, headers=h).json() == {"saved": 0, "skipped": 1}
    assert client.post("/api/v1/nutrition/feedback", json={"events": [ev | {"client_event_id": str(uuid.uuid4()), "crop": "AAAA"}]},
                       headers=h).status_code == 422
    cols = {r[0] for r in db.execute(text("SELECT column_name FROM information_schema.columns WHERE table_name = 'nutrition_feedback'"))}
    assert cols == {"id", "user_id", "client_event_id", "predicted_top1", "predicted_top3", "chosen_dish", "confidence", "model_version", "created_at"}


def test_settings_default_plate_only_and_update(client, user):
    _, h = user
    assert client.get("/api/v1/nutrition/settings", headers=h).json() == {"plate_diameter_cm": 26.0, "coin_id": None}
    r = client.put("/api/v1/nutrition/settings", json={"plate_diameter_cm": 28, "coin_id": "pk_rs_5"}, headers=h)
    assert r.json() == {"plate_diameter_cm": 28.0, "coin_id": "pk_rs_5"}
    assert client.put("/api/v1/nutrition/settings", json={"plate_diameter_cm": 28, "coin_id": "us_quarter"}, headers=h).status_code == 422
    assert client.put("/api/v1/nutrition/settings", json={"plate_diameter_cm": 80}, headers=h).status_code == 422


def test_deleting_the_user_removes_their_meals(client, db):
    u, h = make_user()
    client.post("/api/v1/meals", json=meal(), headers=h)
    db.execute(text("DELETE FROM users WHERE id = :i"), {"i": str(u.id)})
    db.commit()
    assert db.execute(text("SELECT COUNT(*) FROM meal_logs")).scalar() == 0
    assert db.execute(text("SELECT COUNT(*) FROM meal_items")).scalar() == 0
