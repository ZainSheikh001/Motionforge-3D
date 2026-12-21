"""Migration 025 + the Claude Code food API: a meal item can be ANY food (custom_name, no food_id) with Claude's own
nutrients (portion_source "ai"). Physical checks still apply; the food-table density check only for table maths."""
from tests.conftest import make_user
from tests.test_nutrition import item, meal

AI = dict(name_source="photo", portion_source="ai", size_factor=1.0, oil_level=None, pieces=None, confidence=0.7)


def custom(name="salmon nigiri", grams=120.0, kcal=190.0, protein=11.0, carbs=28.0, fat=3.5, fiber=0.4, **kw):
    return {"food_id": None, "custom_name": name, "grams": grams, "kcal": kcal, "protein": protein, "carbs": carbs,
            "fat": fat, "fiber": fiber, **AI, **kw}


def test_a_custom_food_is_saved_and_read_back_with_its_name(client):
    _, h = make_user()
    r = client.post("/api/v1/meals", json=meal([custom(), item()]), headers=h)
    assert r.status_code == 201, r.text
    d = client.get("/api/v1/meals/daily", params={"date": "2026-11-26"}, headers=h).json()
    it = d["meals"][0]["items"][0]
    assert it["food_id"] is None and it["custom_name"] == "salmon nigiri" and it["kcal"] == 190.0
    assert d["totals"]["kcal"] == round(190.0 + 194.0 * 375 / 100, 1)          # counts in the day's totals


def test_a_known_food_with_claudes_own_numbers_is_accepted(client):
    _, h = make_user()
    # 375 g biryani at 2.2x the food table: rejected for table maths, accepted as Claude's estimate ("ai")
    hi = dict(item(), kcal=round(194.0 * 3.75 * 2.2, 1), portion_source="ai", custom_name="chicken biryani")
    assert client.post("/api/v1/meals", json=meal([dict(hi, portion_source="plate")]), headers=h).status_code == 422
    assert client.post("/api/v1/meals", json=meal([hi]), headers=h).status_code == 201


def test_physical_checks_still_apply_to_claudes_items(client):
    _, h = make_user()
    assert client.post("/api/v1/meals", json=meal([custom(grams=10, kcal=500)]), headers=h).status_code == 422   # > 9.1 kcal/g
    assert client.post("/api/v1/meals", json=meal([custom(grams=10, protein=8, carbs=8, fat=0)]), headers=h).status_code == 422


def test_an_item_needs_a_food_id_or_a_name(client):
    _, h = make_user()
    r = client.post("/api/v1/meals", json=meal([custom(name=None)]), headers=h)
    assert r.status_code == 422
    assert client.post("/api/v1/meals", json=meal([custom(name="  ")]), headers=h).status_code == 422
