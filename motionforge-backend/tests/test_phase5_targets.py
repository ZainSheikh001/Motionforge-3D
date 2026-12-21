"""Phase 5: target maths (Mifflin-St Jeor, FAO PAL, NHLBI deficit, BMR floor, ISSN protein, IOM fat /
fibre), Journey maths (Compendium METs, moving average, weekly rate), and the targets / weight / Journey
API. Sources: ml-pipeline/food/nutrition/targets_sources.md."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.nutrition import journey, targets as T
from tests.conftest import make_record


# ── targets: pure maths ────────────────────────────────────────────────────────
def test_mifflin_st_jeor_published_equations():
    # 70 kg, 175 cm, 25 y: 700 + 1093.75 − 125 = 1668.75, then +5 / −161
    assert T.bmr(70, 175, 25, "male") == pytest.approx(1673.75)
    assert T.bmr(70, 175, 25, "female") == pytest.approx(1507.75)


def test_sex_not_given_uses_the_average_of_both_equations():
    assert T.SEX_UNKNOWN_S == -78
    assert T.bmr(70, 175, 25, "unspecified") == pytest.approx((1673.75 + 1507.75) / 2)
    assert T.daily_targets(weight_kg=70, height_cm=175, age=25)["sex_used"] == "unspecified"


def test_tdee_uses_the_fao_pal_values():
    assert T.ACTIVITY_PAL == {"sedentary": 1.40, "light": 1.53, "active": 1.76, "vigorous": 2.25}
    t = T.daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", activity="active")
    assert t["tdee"] == round(1673.75 * 1.76)
    assert t["targets"]["kcal"] == t["tdee"]                         # maintain


def test_lose_is_500_kcal_below_tdee_and_macros_follow():
    t = T.daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", activity="light", goal="lose")
    tdee = 1673.75 * 1.53
    assert t["targets"]["kcal"] == round(tdee - 500) == 2061
    assert t["deficit"] == 500
    assert t["targets"]["protein"] == 140                             # 2.0 g / kg (ISSN upper end)
    assert t["targets"]["fat"] == round(2061 * 0.25 / 9) == 57        # 25 % of kcal
    assert t["targets"]["carbs"] == round((2061 - 140 * 4 - 57 * 9) / 4)
    assert t["targets"]["fiber"] == round(2061 / 1000 * 14) == 29     # 14 g / 1000 kcal
    assert t["safe_rate_per_week"] == {"min_kg": 0.35, "max_kg": 0.7}  # 0.5–1 % of 70 kg


def test_lose_never_goes_below_bmr():
    # 45 kg, 150 cm, 70 y female: BMR 876.5, light TDEE 1341 → 841 would be below BMR
    t = T.daily_targets(weight_kg=45, height_cm=150, age=70, sex="female", activity="light", goal="lose")
    assert t["targets"]["kcal"] == round(876.5) == t["bmr"]
    assert t["deficit"] < 500 and "floor_bmr" in t["notes"]


def test_deficit_is_capped_at_500_whatever_the_tdee():
    for kg in (60, 90, 130):
        for act in T.ACTIVITIES:
            t = T.daily_targets(weight_kg=kg, height_cm=180, age=30, sex="male", activity=act, goal="lose")
            assert t["tdee"] - t["targets"]["kcal"] <= 501
            assert t["targets"]["kcal"] >= t["bmr"]


def test_gain_is_ten_percent_over_tdee():
    t = T.daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", activity="light", goal="gain")
    assert t["targets"]["kcal"] == round(1673.75 * 1.53 * 1.10)
    assert t["targets"]["protein"] == 140


def test_maintain_protein_is_issn_low_end():
    assert T.daily_targets(weight_kg=80, height_cm=180, age=30)["targets"]["protein"] == round(1.4 * 80)


def test_overrides_win_are_marked_and_a_kcal_below_bmr_is_kept_but_warned():
    t = T.daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", overrides={"kcal": 1200, "protein": 150, "fat": None})
    assert t["targets"]["kcal"] == 1200 and t["targets"]["protein"] == 150
    assert t["calculated"]["kcal"] != 1200
    assert t["set_by_you"] == ["kcal", "protein"]
    assert t["warnings"] == ["below_bmr"]


def test_bad_inputs_are_refused():
    with pytest.raises(ValueError):
        T.daily_targets(weight_kg=70, height_cm=175, age=25, goal="bulk")
    with pytest.raises(ValueError):
        T.daily_targets(weight_kg=70, height_cm=175, age=25, activity="couch")


def test_suggestions_from_the_existing_profile():
    assert T.suggest_goal("weight") == "lose" and T.suggest_goal("muscle") == "gain" and T.suggest_goal("strength") == "maintain"
    # Checkpoint 5 review: everyone defaults to light; active / vigorous only when the user picks them
    assert T.suggest_activity(3) == T.suggest_activity(5) == T.suggest_activity() == "light"


# ── Journey: pure maths ────────────────────────────────────────────────────────
def test_workout_kcal_is_met_times_kg_times_active_hours():
    assert journey.workout_kcal("squat", 70, 600) == pytest.approx(3.0 * 70 * 600 / 3600)          # 35 kcal
    assert journey.workout_kcal("dumbbell_bicep_curl", 70, 600) == pytest.approx(3.5 * 70 / 6)
    assert journey.workout_kcal("posture_analysis", 70, 600) is None
    assert journey.MET_CODE == {3.0: "02056", 3.5: "02054"}


def test_moving_average_uses_only_logged_days():
    d = date(2026, 11, 1)
    pts = [(d, 80.0), (d + timedelta(days=1), 79.0), (d + timedelta(days=8), 78.0)]
    assert journey.moving_average(pts) == [(d, 80.0), (d + timedelta(days=1), 79.5), (d + timedelta(days=8), 78.0)]


def test_weekly_rate_needs_two_logs_over_five_days():
    d = date(2026, 11, 20)
    assert journey.weekly_rate_pct([(d, 80.0)], d) is None
    assert journey.weekly_rate_pct([(d - timedelta(days=2), 80.0), (d, 79.0)], d) is None
    rate = journey.weekly_rate_pct([(d - timedelta(days=7), 80.0), (d, 79.2)], d)
    assert rate == pytest.approx(-0.8 / 79.6 * 100, abs=0.01)


# ── API ───────────────────────────────────────────────────────────────────────
def _profile(client, h, **kw):
    body = dict(full_name="Test User", age=25, height_cm=175, weight_kg=70, fitness_level="beginner")
    body.update(kw)
    assert client.post("/api/v1/profile/me", json=body, headers=h).status_code == 201


def test_targets_say_what_is_missing_without_a_profile(client, user):
    _, h = user
    r = client.get("/api/v1/nutrition/targets", headers=h).json()
    assert r["ready"] is False and set(r["missing"]) == {"weight", "height", "age"}


def test_targets_profile_round_trip_and_weight_log_wins(client, user):
    _, h = user
    _profile(client, h)
    t = client.get("/api/v1/nutrition/targets", headers=h).json()
    assert t["ready"] and t["sex_used"] == "unspecified" and t["weight_source"] == "profile"
    r = client.put("/api/v1/nutrition/profile", json={"sex": "male", "activity_level": "light", "goal": "lose",
                                                       "overrides": {"fiber": 35}}, headers=h)
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["targets"]["kcal"] == 2061 and t["targets"]["fiber"] == 35 and t["set_by_you"] == ["fiber"]
    # weekly report (2026-12-09): a single log doesn't move the targets; the 7-day average of a completed week with
    # ≥ 3 weigh-ins does (2026-11-16 is a Monday, long past)
    assert client.put("/api/v1/weights/2026-11-20", json={"kg": 72.0}, headers=h).status_code == 200
    t = client.get("/api/v1/nutrition/targets", headers=h).json()
    assert t["weight_source"] == "profile"
    for d, kg in (("2026-11-16", 72.4), ("2026-11-18", 72.2)):
        assert client.put(f"/api/v1/weights/{d}", json={"kg": kg}, headers=h).status_code == 200
    t = client.get("/api/v1/nutrition/targets", headers=h).json()
    assert t["weight_kg"] == 72.2 and t["weight_source"] == "weekly_average"


def test_profile_validation(client, user):
    _, h = user
    assert client.put("/api/v1/nutrition/profile", json={"sex": "other"}, headers=h).status_code == 422
    assert client.put("/api/v1/nutrition/profile", json={"overrides": {"kcal": 300}}, headers=h).status_code == 422
    assert client.put("/api/v1/nutrition/profile", json={"sex": "female", "photo": "x"}, headers=h).status_code == 422


def test_weight_log_is_one_per_day_idempotent_and_private(client, user):
    from tests.conftest import make_user
    _, h = user
    for kg in (80.0, 79.6):
        assert client.put("/api/v1/weights/2026-11-20", json={"kg": kg}, headers=h).status_code == 200
    assert client.get("/api/v1/weights", headers=h).json()["items"] == [{"date": "2026-11-20", "kg": 79.6}]
    assert client.put("/api/v1/weights/2026-11-21", json={"kg": 10}, headers=h).status_code == 422
    _, h2 = make_user()
    assert client.get("/api/v1/weights", headers=h2).json()["items"] == []
    assert client.delete("/api/v1/weights/2026-11-20", headers=h2).status_code == 404
    assert client.delete("/api/v1/weights/2026-11-20", headers=h).status_code == 204


def test_journey_days_without_meals_are_no_data_and_workouts_are_separate(client, user):
    _, h = user
    _profile(client, h)
    today = datetime.now(timezone.utc).date()
    from tests.test_nutrition import meal
    assert client.post("/api/v1/meals", json=meal(day=today.isoformat(), timezone="UTC"), headers=h).status_code == 201
    start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=1)
    assert client.post("/api/v1/sessions/complete", json=make_record(start, active_seconds=600), headers=h).status_code == 201
    j = client.get("/api/v1/nutrition/journey?weeks=1&tz=UTC", headers=h).json()
    days = {d["date"]: d for d in j["days"]}
    assert days[today.isoformat()]["kcal"] == round(194 * 3.75)
    assert days[today.isoformat()]["workout_kcal"] == round(3.0 * 70 * 600 / 3600)       # squat, 02056
    assert days[today.isoformat()]["target_kcal"] == j["targets"]["targets"]["kcal"]       # not raised by the workout
    others = [d for d in j["days"] if d["date"] != today.isoformat()]
    assert all(d["kcal"] is None for d in others)                                          # no data, never 0
    assert j["weeks_summary"][-1]["days_logged"] == 1



# ── Checkpoint 5b: safety rules ────────────────────────────────────────────────
def test_sedentary_is_fao_lower_limit():
    t = T.daily_targets(weight_kg=70, height_cm=175, age=25, sex="male", activity="sedentary")
    assert t["pal"] == 1.40 and t["tdee"] == round(1673.75 * 1.40)


def test_under_18_is_maintain_only():
    assert T.allowed_goals(16, 21.0) == ["maintain"]
    for g in ("lose", "gain"):
        t = T.daily_targets(weight_kg=60, height_cm=170, age=16, sex="female", goal=g)
        assert t["goal"] == "maintain" and t["deficit"] == 0 and "under_18_maintain" in t["notes"]
        assert t["targets"]["kcal"] == t["tdee"]
    assert T.suggest_goal("weight", 16, 21.0) == "maintain"


def test_underweight_cannot_lose():
    assert T.allowed_goals(30, 18.0) == ["maintain", "gain"]
    t = T.daily_targets(weight_kg=52, height_cm=172, age=30, sex="female", goal="lose")     # BMI 17.6
    assert t["goal"] == "maintain" and "underweight_no_lose" in t["notes"] and t["bmi"] == 17.6
    assert T.suggest_goal("weight", 30, 17.6) == "maintain"
    assert T.daily_targets(weight_kg=52, height_cm=172, age=30, goal="gain")["goal"] == "gain"


def test_older_adults_default_to_maintain_and_get_at_least_1_2_g_per_kg():
    assert T.suggest_goal("weight", 70, 27.0) == "maintain"
    assert "lose" in T.allowed_goals(70, 27.0)                     # only if they pick it
    t = T.daily_targets(weight_kg=80, height_cm=170, age=70, sex="male", overrides={"protein": 60})
    assert t["protein_floor"] == 96 and t["targets"]["protein"] == 96 and "protein_raised_65" in t["warnings"]


def test_bmi_30_caps_protein_at_the_bmi_30_weight():
    t = T.daily_targets(weight_kg=120, height_cm=170, age=40, sex="male", goal="lose")     # BMI 41.5
    w30 = 30 * 1.7 ** 2                                                                    # 86.7 kg
    assert "protein_capped_bmi30" in t["notes"] and t["protein_weight_kg"] == round(w30, 1)
    assert t["targets"]["protein"] == round(2.0 * w30)
    assert T.daily_targets(weight_kg=80, height_cm=180, age=40)["protein_weight_kg"] == 80   # BMI 24.7: unchanged


def test_older_floor_beats_the_bmi_cap():
    t = T.daily_targets(weight_kg=130, height_cm=160, age=70, sex="female")                # BMI 50.8
    assert t["targets"]["protein"] == round(1.2 * 130)


def test_api_refuses_goals_the_safety_rules_dont_allow(client, user):
    _, h = user
    _profile(client, h, age=16)
    r = client.put("/api/v1/nutrition/profile", json={"goal": "lose"}, headers=h)
    assert r.status_code == 422 and "under 18" in r.text
    assert client.get("/api/v1/nutrition/profile", headers=h).json()["allowed_goals"] == ["maintain"]


def test_pregnancy_turns_targets_off_but_logging_works(client, user):
    _, h = user
    _profile(client, h)
    r = client.put("/api/v1/nutrition/profile", json={"pregnant_or_breastfeeding": True}, headers=h).json()
    assert r["ready"] is False and r["off"] == "pregnancy" and "targets" not in r
    from tests.test_nutrition import meal
    assert client.post("/api/v1/meals", json=meal(), headers=h).status_code == 201
    hist = client.get("/api/v1/nutrition/target-history", headers=h).json()["items"]
    assert hist[-1]["kcal"] is None                                  # the day targets were turned off
    r = client.put("/api/v1/nutrition/profile", json={"pregnant_or_breastfeeding": False}, headers=h).json()
    assert r["ready"] is True


def test_partial_profile_update_keeps_other_fields(client, user):
    _, h = user
    _profile(client, h)
    client.put("/api/v1/nutrition/profile", json={"sex": "female", "goal": "lose", "overrides": {"fiber": 30}}, headers=h)
    client.put("/api/v1/nutrition/profile", json={"hide_calories": True}, headers=h)
    p = client.get("/api/v1/nutrition/profile", headers=h).json()
    assert (p["sex"], p["goal"], p["overrides"]["fiber"], p["hide_calories"]) == ("female", "lose", 30, True)


def test_screening_yes_no_only_and_clearance_advice(client, user):
    _, h = user
    assert client.get("/api/v1/nutrition/screening", headers=h).json()["screening"] is None
    r = client.put("/api/v1/nutrition/screening", json={"currently_active": False, "symptoms": False, "known_disease": False}, headers=h)
    assert r.json()["screening"]["clearance_advised"] is False
    for k in ("symptoms", "known_disease"):
        body = {"currently_active": True, "symptoms": False, "known_disease": False, k: True}
        assert client.put("/api/v1/nutrition/screening", json=body, headers=h).json()["screening"]["clearance_advised"] is True
    assert client.put("/api/v1/nutrition/screening", json={"currently_active": True, "symptoms": "chest pain", "known_disease": False},
                      headers=h).status_code == 422
    assert client.put("/api/v1/nutrition/screening", json={"currently_active": True, "symptoms": False, "known_disease": False,
                                                           "notes": "x"}, headers=h).status_code == 422


def test_target_history_past_days_keep_their_target(client, user, db):
    from app.nutrition.models import TargetHistory
    _, h = user
    _profile(client, h)
    today = datetime.now(timezone.utc).date()
    first = client.get("/api/v1/nutrition/targets?tz=UTC", headers=h).json()["targets"]["kcal"]
    row = db.query(TargetHistory).one()
    row.effective_date = today - timedelta(days=10)                 # as if saved 10 days ago
    db.commit()
    new = client.put("/api/v1/nutrition/profile?tz=UTC", json={"goal": "lose"}, headers=h).json()["targets"]["kcal"]
    assert new == first - 500
    hist = client.get("/api/v1/nutrition/target-history", headers=h).json()["items"]
    assert [x["kcal"] for x in hist] == [first, new] and hist[1]["effective_date"] == today.isoformat()
    j = client.get("/api/v1/nutrition/journey?weeks=4&tz=UTC", headers=h).json()
    by = {d["date"]: d["target_kcal"] for d in j["days"]}
    assert by[(today - timedelta(days=3)).isoformat()] == first and by[today.isoformat()] == new
    # no change → no new row
    client.get("/api/v1/nutrition/targets?tz=UTC", headers=h)
    assert len(client.get("/api/v1/nutrition/target-history", headers=h).json()["items"]) == 2


def test_target_on_uses_the_row_in_effect():
    from app.nutrition.journey_service import target_on
    from datetime import date as D
    hist = [{"effective_date": "2026-11-01", "kcal": 2000}, {"effective_date": "2026-11-10", "kcal": 1800}]
    assert target_on(hist, D(2026, 10, 20)) == 2000           # before the first row: the first row
    assert target_on(hist, D(2026, 11, 9)) == 2000
    assert target_on(hist, D(2026, 11, 10)) == 1800
    assert target_on([], D(2026, 11, 10)) is None
