"""Checkpoint 6c: the meal template library (only food_items, nutrition computed, tags), plans that respect the
user's own choices (cuisine, diet, allergies incl. free text, fallback), Swap / choose / hide, "What should I eat?",
"I ate something else" re-planning, rebalancing within limits, pregnancy, hide calories, layer off."""
import uuid
from datetime import datetime, timezone

import pytest

from app.meals import planner, rules
from app.meals.catalog import FOOD_ATTR, TEMPLATES
from tests.conftest import make_user

NUTS = ("kcal", "protein", "carbs", "fat")


def all_food_ids(entry):
    return [i["food_id"] for i in entry.get("items", [])]


def setup(client, h, *, cuisines=("south_asian",), diet=(), allergies=(), layer=True, **prof):
    body = dict(full_name="Meal Test", age=28, height_cm=170, weight_kg=68)
    body.update(prof)
    assert client.post("/api/v1/profile/me", json=body, headers=h).status_code == 201
    client.put("/api/v1/preferences", json={"nutrition_enabled": layer, "cuisines": list(cuisines), "diet_rules": list(diet),
                                            "allergies": list(allergies)}, headers=h)


def plan(client, h):
    r = client.get("/api/v1/meal-plan?tz=UTC", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def suggestion_foods(body):
    return {f for s in body["slots"] for f in all_food_ids(s)}


# ── library ───────────────────────────────────────────────────────────────────
def test_library_uses_only_food_items_and_is_tagged(db):
    from app.meals import service
    fs = service.foods(db)
    assert 40 <= len(TEMPLATES) <= 60
    ids = set()
    for t in service.templates():
        assert t["id"] not in ids
        ids.add(t["id"])
        assert t["cuisine"] in ("south_asian", "global_basics") and t["meal_type"] in ("breakfast", "main", "snack")
        for it in t["items"]:
            assert it["food_id"] in fs, it                                # every food is in food_items
            assert it["food_id"] in FOOD_ATTR                             # and has diet / allergen tags
        nut = planner.nutrients(planner.portion(t, fs, 1.0), fs)
        assert nut["kcal"] > 0                                            # computed from the table
    src = open(__import__("app.meals.catalog", fromlist=["x"]).__file__, encoding="utf-8").read()
    assert "kcal" not in src.split("TEMPLATES = [")[1]                    # no nutrition typed into templates


def test_diet_rules():
    assert not rules.diet_ok("pizza", {"halal"}) and not rules.diet_ok("sandwich", {"no_pork"})
    assert not rules.diet_ok("chicken_karahi", {"vegetarian"}) and not rules.diet_ok("omelette", {"vegetarian"})
    assert rules.diet_ok("palak_paneer", {"vegetarian"}) and rules.diet_ok("chicken_karahi", {"halal", "no_beef"})
    for unsure in ("nihari", "haleem", "pulao", "samosa", "burger", "seekh_kabab"):
        assert not rules.diet_ok(unsure, {"no_beef"})                     # unspecified / unknown meat → excluded
    assert not rules.diet_ok("not_a_food", set())


def test_free_text_allergy_matching():
    assert rules.term_matches("Mango", {"mango"}) and rules.term_matches("mangoes", {"mango"})
    assert rules.term_matches("almonds", {"almond", "cashew"})
    assert not rules.term_matches("nut", {"donut shop"})                 # whole words, not parts of words
    assert not rules.term_matches("pea", {"peanut"})                     # whole words only
    assert rules.cuisines_for(["middle_eastern"]) == ({"global_basics"}, rules.FALLBACK_MESSAGE)
    assert rules.cuisines_for(["south_asian", "middle_eastern"]) == ({"south_asian", "global_basics"}, None)
    assert rules.cuisines_for([]) == ({"global_basics"}, None)


# ── plans ─────────────────────────────────────────────────────────────────────
def test_two_users_get_different_plans_with_no_forbidden_foods(client):
    _, h1 = make_user()
    setup(client, h1, cuisines=("south_asian",), diet=("halal",))
    _, h2 = make_user()
    setup(client, h2, cuisines=("global_basics",), diet=("vegetarian",))
    p1, p2 = plan(client, h1), plan(client, h2)
    assert [s["template_id"] for s in p1["slots"]] != [s["template_id"] for s in p2["slots"]]
    assert all(s["status"] == "planned" for s in p1["slots"] + p2["slots"])
    for f in suggestion_foods(p1):
        assert not FOOD_ATTR[f]["pork"]
    for f in suggestion_foods(p2):
        assert FOOD_ATTR[f]["meat"] == "none" and not FOOD_ATTR[f]["egg"]
    assert all(s["cuisine"] == "global_basics" for s in p2["slots"])
    assert any(s["cuisine"] == "south_asian" for s in p1["slots"])


def test_unsupported_cuisine_gets_global_basics_and_the_message(client):
    _, h = make_user()
    setup(client, h, cuisines=("middle_eastern",))
    p = plan(client, h)
    assert p["message"] == "Showing global basics until your cuisine is added."
    assert all(s["cuisine"] == "global_basics" for s in p["slots"]) and all(s["status"] == "planned" for s in p["slots"])


@pytest.mark.parametrize("allergies,banned", [
    (["Peanuts", "Milk"], lambda f: {"peanut", "milk"} & set(FOOD_ATTR[f]["allergens"])),
    (["Mango"], lambda f: f == "mango"),
    (["Eggs", "Wheat / gluten"], lambda f: {"egg", "gluten"} & set(FOOD_ATTR[f]["allergens"])),
    (["almonds"], lambda f: "almond" in FOOD_ATTR[f]["words"]),
])
def test_allergies_never_in_any_suggestion(client, allergies, banned):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"), allergies=allergies)
    p = plan(client, h)
    seen = suggestion_foods(p)
    for slot in planner.SLOTS:
        sw = client.post("/api/v1/meal-plan/swap", json={"slot": slot, "tz": "UTC"}, headers=h).json()
        seen |= {f for o in sw["options"] for f in all_food_ids(o)}
    nx = client.get("/api/v1/meal-plan/next?tz=UTC", headers=h).json()
    seen |= {f for o in nx.get("options", []) for f in all_food_ids(o)}
    assert seen and not [f for f in seen if banned(f)]


def test_no_empty_slot_when_rules_leave_no_meal_of_that_type(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"), allergies=["Eggs", "Wheat / gluten"])
    p = plan(client, h)
    b = next(s for s in p["slots"] if s["slot"] == "breakfast")
    assert b["status"] == "planned" and b["lighter_option"] is True
    assert all(s["status"] == "planned" for s in p["slots"])


def test_an_allergy_we_cannot_check_excludes_mixed_dishes_and_says_so(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"), allergies=["kiwi"])
    p = plan(client, h)
    assert p["unmatched_allergies"] == ["kiwi"]
    assert suggestion_foods(p) <= rules.SIMPLE_FOODS


def test_swap_offers_three_allowed_options_with_labels_and_choose_rebalances(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",), diet=("halal", "no_beef"))
    before = plan(client, h)
    sw = client.post("/api/v1/meal-plan/swap", json={"slot": "lunch", "tz": "UTC"}, headers=h).json()
    assert len(sw["options"]) == 3 and sw["current"]["template_id"] not in {o["template_id"] for o in sw["options"]}
    for o in sw["options"]:
        assert o["labels"] and all(rules.diet_ok(f, {"halal", "no_beef"}) for f in all_food_ids(o))
        for it in o["items"]:
            if it["pieces"] is not None:
                assert it["pieces"] == int(it["pieces"]) and it["pieces"] >= 1      # whole pieces (roti, naan…)
        assert planner.SCALE[0] <= o["scale"] <= planner.SCALE[1]
    pick = sw["options"][1]
    after = client.post("/api/v1/meal-plan/choose", json={"slot": "lunch", "template_id": pick["template_id"], "tz": "UTC"}, headers=h).json()
    lunch = next(s for s in after["slots"] if s["slot"] == "lunch")
    assert lunch["template_id"] == pick["template_id"] and lunch["status"] == "chosen"
    # stable: reading again keeps the choice
    assert next(s for s in plan(client, h)["slots"] if s["slot"] == "lunch")["template_id"] == pick["template_id"]
    assert before["targets"] == after["targets"]


def test_dont_suggest_again(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",))
    p = plan(client, h)
    tid = next(s for s in p["slots"] if s["slot"] == "breakfast")["template_id"]
    after = client.post("/api/v1/meal-plan/hide", json={"template_id": tid, "tz": "UTC"}, headers=h).json()
    assert tid not in {s.get("template_id") for s in after["slots"]}
    for slot in planner.SLOTS:
        sw = client.post("/api/v1/meal-plan/swap", json={"slot": slot, "tz": "UTC"}, headers=h).json()
        assert tid not in {o["template_id"] for o in sw["options"]}


def test_day_is_near_its_targets_and_ate_something_else_replans(client):
    from tests.test_nutrition import item, meal
    _, h = make_user()
    setup(client, h, cuisines=("south_asian", "global_basics"))
    p = plan(client, h)
    tgt = p["targets"]["kcal"]
    assert 0.85 * tgt <= p["planned_total"]["kcal"] <= 1.15 * tgt
    # "I ate something else" for lunch: a big biryani logged as lunch
    day = datetime.now(timezone.utc).date().isoformat()
    r = client.post("/api/v1/meals", json=meal(day=day, timezone="UTC", meal_type="lunch", items=[item(grams=600)]), headers=h)
    assert r.status_code == 201, r.text
    p2 = plan(client, h)
    lunch = next(s for s in p2["slots"] if s["slot"] == "lunch")
    assert lunch["status"] == "eaten" and round(lunch["nutrients"]["kcal"]) == round(194 * 6)
    open_now = [s for s in p2["slots"] if s["status"] == "planned"]
    open_before = [s for s in p["slots"] if s["slot"] in {x["slot"] for x in open_now}]
    assert sum(s["nutrients"]["kcal"] for s in open_now) < sum(s["nutrients"]["kcal"] for s in open_before)   # re-planned smaller
    for s in open_now:
        assert planner.SCALE[0] <= s["scale"] <= planner.SCALE[1]
        assert all(v >= 0 for v in (s.get("slot_target") or {}).values())


def test_what_should_i_eat_fits_what_is_left(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",))
    nx = client.get("/api/v1/meal-plan/next?tz=UTC", headers=h).json()
    assert nx["slot"] in planner.SLOTS and nx["current"]["template_id"] and len(nx["options"]) <= 2
    assert nx["left"]["kcal"] > 0


def test_pregnancy_gives_meal_ideas_without_targets(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",))
    client.put("/api/v1/nutrition/profile", json={"pregnant_or_breastfeeding": True}, headers=h)
    p = plan(client, h)
    assert p["targets"] is None and p["targets_off"] is True
    assert all(s["status"] == "planned" and s["slot_target"] is None and s["scale"] == 1.0 for s in p["slots"])


def test_hide_calories_flag_and_labels_without_kcal(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",))
    client.put("/api/v1/nutrition/profile", json={"hide_calories": True}, headers=h)
    sw = client.post("/api/v1/meal-plan/swap", json={"slot": "dinner", "tz": "UTC"}, headers=h).json()
    assert sw["hide_calories"] is True and not any("kcal" in l for o in sw["options"] for l in o["labels"])


def test_diff_labels():
    cur = dict(kcal=600, protein=30)
    assert planner.diff_labels(dict(kcal=620, protein=32), cur) == ["≈ same"]
    assert planner.diff_labels(dict(kcal=610, protein=42), cur) == ["more protein"]
    assert planner.diff_labels(dict(kcal=480, protein=20), cur) == ["−10 g protein", "−120 kcal"]
    assert planner.diff_labels(dict(kcal=480, protein=20), cur, hide_kcal=True) == ["−10 g protein"]


def test_layer_off_has_no_meal_plan(client):
    _, h = make_user()
    setup(client, h, layer=False)
    assert client.get("/api/v1/meal-plan?tz=UTC", headers=h).status_code == 409


def test_split_validation_and_export(client):
    _, h = make_user()
    setup(client, h)
    ok = {"breakfast": 0.3, "lunch": 0.3, "snack": 0.1, "dinner": 0.3}
    assert client.put("/api/v1/preferences", json={"meal_split": ok}, headers=h).status_code == 200
    assert plan(client, h)["split"] == ok
    for bad in ({"breakfast": 0.9, "lunch": 0.1, "snack": 0, "dinner": 0}, {"breakfast": 0.5, "lunch": 0.5}):
        assert client.put("/api/v1/preferences", json={"meal_split": bad}, headers=h).status_code == 422
    exp = client.get("/api/v1/users/me/export", headers=h).json()["preferences"]
    assert "meal_plans" in exp and "template_feedback" in exp



def test_large_meals_are_never_forced_into_a_smaller_target(db):
    from app.meals import service
    fs = service.foods(db)
    tpls = service.templates()
    big = {"sa_karahi_naan", "sa_qorma_naan", "sa_nihari_naan"}
    for kcal in (450, 600, 750):
        target = dict(kcal=kcal, protein=30, carbs=80, fat=20)
        offered = {o["template_id"] for o in planner.rank(tpls, fs, "lunch", target, recent=set(), picks={}, exclude=set(), seed="t")}
        for t in tpls:
            if t["id"] in offered:
                smallest = planner.nutrients(planner.portion(t, fs, planner.SCALE[0]), fs)["kcal"]
                assert smallest <= kcal * planner.OVERSIZE, (t["id"], smallest, kcal)
        if kcal <= 600:
            assert not (offered & big)                                     # 856–926 kcal at 0.75× > 115 % of 450 / 600
    # a big target: they can be offered again
    offered = {o["template_id"] for o in planner.rank(tpls, fs, "lunch", dict(kcal=950, protein=40, carbs=100, fat=35),
                                                      recent=set(), picks={}, exclude=set(), seed="t")}
    assert offered & big
    # no targets (meal ideas): nothing is excluded for size
    assert {o["template_id"] for o in planner.rank(tpls, fs, "lunch", None, recent=set(), picks={}, exclude=set(), seed="t")} >= big


def test_small_user_api_never_sees_oversize_meals(client):
    _, h = make_user()
    setup(client, h, cuisines=("south_asian",), age=70, height_cm=150, weight_kg=45)   # a small, older user
    client.put("/api/v1/nutrition/profile", json={"sex": "female", "goal": "lose"}, headers=h)
    p = plan(client, h)
    for slot in planner.SLOTS:
        cur = next(s for s in p["slots"] if s["slot"] == slot)
        target = cur["slot_target"]["kcal"]
        sw = client.post("/api/v1/meal-plan/swap", json={"slot": slot, "tz": "UTC"}, headers=h).json()
        for o in [cur] + sw["options"]:
            assert o["nutrients"]["kcal"] <= target * 1.5 + 1                # scaled down, never a forced big meal
