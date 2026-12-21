"""Show-only meal plan: today + the week (docs/nutrition_simple_2_plan.md, item 1; app/meals/week.py)."""
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.meals import planner, rules, service, week
from tests.conftest import make_user
from tests.test_nutrition import meal
from tests.test_phase6c import setup


def get_week(client, h, start=None):
    r = client.get("/api/v1/meal-plan/week", params={"tz": "UTC", **({"start": start} if start else {})}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def today_utc() -> date:
    return datetime.now(timezone.utc).date()


def test_week_is_mon_to_sun_with_4_meals_and_a_total(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"))
    w = get_week(client, h)
    assert w["start"] == (today_utc() - timedelta(days=today_utc().weekday())).isoformat()
    assert [d["date"] for d in w["days"]] == [(date.fromisoformat(w["start"]) + timedelta(days=i)).isoformat() for i in range(7)]
    assert w["today"] == today_utc().isoformat() and w["targets_note"] == "current"
    for d in w["days"]:
        assert [s["slot"] for s in d["slots"]] == list(planner.SLOTS)
        assert all(s["name"] and s["items"] and s["nutrients"]["kcal"] > 0 for s in d["slots"])
        assert d["total"]["kcal"] == pytest.approx(sum(s["nutrients"]["kcal"] for s in d["slots"]), abs=0.5)


def test_same_user_same_date_same_plan_and_logging_food_never_changes_it(client, db):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"))
    before = get_week(client, h)
    assert get_week(client, h) == before                                         # deterministic
    day = before["today"]
    client.post("/api/v1/meals", json=meal(day=day, meal_type="breakfast"), headers=h)   # food logged …
    client.post("/api/v1/meal-plan/choose", json={"slot": "lunch", "template_id": before["days"][0]["slots"][3]["template_id"],
                                                  "tz": "UTC"}, headers=h)       # … and an old-style choice made
    assert get_week(client, h) == before                                         # the plan doesn't change


def test_today_in_the_week_equals_the_day_function(client, db):
    u, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"))
    w = get_week(client, h)
    ctx = service.context(db, u, today_utc())
    direct = week.plan_day(ctx["allowed"], ctx["foods"], ctx["day_target"], ctx["split"], str(u.id), today_utc())
    assert next(d for d in w["days"] if d["date"] == w["today"]) == direct


def test_the_endpoint_writes_nothing(client, db):
    u, h = make_user()
    setup(client, h)
    count = lambda: db.execute(text("select (select count(*) from meal_plans where user_id = :u) + "      # noqa: E731
                                    "(select count(*) from template_feedback where user_id = :u)"), {"u": str(u.id)}).scalar_one()
    n = count()
    get_week(client, h)
    get_week(client, h, start=(today_utc() + timedelta(days=7)).isoformat())
    assert count() == n


def test_layer_off_has_no_week(client):
    _, h = make_user()
    setup(client, h, layer=False)
    assert client.get("/api/v1/meal-plan/week?tz=UTC", headers=h).status_code == 409


@pytest.mark.parametrize("cuisines,diet,allergies", [
    (("south_asian", "global_basics"), (), ()),
    (("south_asian",), ("halal",), ()),
    (("global_basics",), (), ()),
    (("south_asian", "global_basics"), ("vegetarian",), ()),
    (("south_asian", "global_basics"), (), ("Milk", "Eggs")),
    (("south_asian",), ("vegetarian",), ("Peanuts", "Wheat / gluten")),
])
def test_no_meal_twice_within_3_days_over_60_days(db, cuisines, diet, allergies):
    """Pure check over 60 days; repeats are only allowed through the labelled fallback, and are counted."""
    foods = service.foods(db)
    cs, _ = rules.cuisines_for(list(cuisines))
    tags, free = rules.allergy_tags(list(allergies))
    allowed = [t for t in service.templates() if rules.template_allowed(
        t, cuisines=cs, diet=set(diet), allergen_tags=tags, free_terms=free, unmatched_terms=rules.unmatched(free, foods),
        foods=foods, hidden=set())]
    target = dict(kcal=2000, protein=110, carbs=240, fat=65)
    start = date(2026, 12, 7)
    days = [week.plan_day(allowed, foods, target, planner.SPLIT, "user-x", start + timedelta(days=i)) for i in range(60)]
    picks = [[s["template_id"] for s in d["slots"] if s["template_id"]] for d in days]
    labelled = sum(s["repeat"] for d in days for s in d["slots"])
    clashes = 0
    for i in range(60):
        assert len(picks[i]) == len(set(picks[i]))                               # never twice in one day
        if i >= 2:                                                              # every repeat within 3 days is labelled,
            window = set(picks[i - 1]) | set(picks[i - 2])                      # and only repeats are
            assert [s["repeat"] for s in days[i]["slots"] if s["template_id"]] == [t in window for t in picks[i]], i
            clashes += sum(t in window for t in picks[i])
    if not diet and not allergies:
        assert labelled == 0                                                    # the normal case: never a repeat
    print(f"{cuisines} {diet} {allergies}: {len(allowed)} meals, 3-day clashes {clashes}, labelled repeats {labelled}")


def test_week_respects_diet_and_allergies(client):
    from app.meals.catalog import FOOD_ATTR
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"), diet=("vegetarian",), allergies=("Peanuts", "Milk"))
    w = get_week(client, h)
    seen = {i["food_id"] for d in w["days"] for s in d["slots"] for i in s["items"]}
    assert seen
    assert not [f for f in seen if {"peanut", "milk"} & set(FOOD_ATTR[f]["allergens"])]
    assert all(rules.diet_ok(f, {"vegetarian"}) for f in seen)
