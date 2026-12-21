"""Phase 5 Adaptive Coach: every rule (first match wins), every bound, the "no data" / missing-input
cases, the deficit guard, and approve / reject / undo / reset through the API with the audit trail.
The Coach only changes plan target sets / reps; the engine is never imported (checked at the end)."""
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.coach import rules as R
from tests.conftest import make_record, make_user

PLAN = R.Plan(sets=3, reps=10, reps_band=(8, 12))


def stats(**kw):
    base = dict(exercise="squat", sessions=3, accuracy=90.0, plan_sessions=6, plan_sets_reached=6, full_days=2,
                injury_levels=["low", "low", "low"], safety_rejects={})
    base.update(kw)
    return R.ExerciseStats(**base)


def nut(**kw):
    base = dict(meal_days=5, intake_pct=95.0, below_tdee=400, protein_pct=90.0, weight_rate_pct=-0.5)
    base.update(kw)
    return R.Nutrition(**base)


# ── rules ────────────────────────────────────────────────────────────────────
def test_rule0_missing_inputs_means_no_suggestion():
    d = R.decide(stats(), R.Nutrition(missing=["weight"]), PLAN)
    assert (d.action, d.rule) == ("none", "missing") and "weight" in d.message


@pytest.mark.parametrize("s, n", [(stats(sessions=1), nut()), (stats(sessions=0), nut()),
                                  (stats(sessions=1), nut(meal_days=0, intake_pct=None, protein_pct=None))])
def test_rule1_not_enough_workout_data_means_no_suggestion(s, n):
    d = R.decide(s, n, PLAN)
    assert (d.action, d.rule, d.field) == ("none", "no_data", None)
    assert d.message == f"Not enough data this week for squats: {s.sessions} of 2 sessions."


@pytest.mark.parametrize("n", [nut(intake_pct=79.0), nut(below_tdee=501), nut(weight_rate_pct=-1.2)])
def test_rule2_big_deficit_blocks_extra_volume_even_when_ready(n):
    d = R.decide(stats(), n, PLAN)                     # stats() alone would be "ready"
    assert (d.action, d.rule, d.delta) == ("hold", "deficit", None)
    assert "Eat closer to your target" in d.message


def test_rule2_deficit_and_struggling_gives_minus_one_set():
    d = R.decide(stats(accuracy=55.0), nut(intake_pct=70.0), PLAN)
    assert (d.action, d.rule, d.field, d.delta, d.from_value, d.to_value) == ("propose", "deficit", "sets", -1, 3, 2)


@pytest.mark.parametrize("s, phrase", [
    (stats(plan_sessions=5, plan_sets_reached=2), "2 of 5 sets"),        # set completion 40 %
    (stats(accuracy=58.0), "form averaged 58 %"),
    (stats(injury_levels=["low", "high"]), "injury risk was High"),
    (stats(safety_rejects={"knee_valgus": 3}), "3 reps were not counted for knees caving in"),
])
def test_rule3_struggling_gives_minus_one_set(s, phrase):
    d = R.decide(s, nut(), PLAN)
    assert (d.action, d.rule, d.field, d.delta, d.to_value) == ("propose", "struggling", "sets", -1, 2)
    assert phrase in d.message


def test_rule3_never_below_two_sets():
    d = R.decide(stats(accuracy=50.0), nut(), R.Plan(sets=2, reps=10, reps_band=(8, 12)))
    assert (d.action, d.rule, d.delta) == ("hold", "struggling", None)


def test_rule3_two_safety_rejects_are_not_enough():
    assert R.decide(stats(safety_rejects={"knee_valgus": 2}), nut(), PLAN).rule == "ready"


def test_rule4_ready_gives_plus_two_reps():
    d = R.decide(stats(), nut(), PLAN)
    assert (d.action, d.rule, d.field, d.delta, d.from_value, d.to_value) == ("propose", "ready", "reps", 2, 10, 12)
    assert d.message == "You reached all 3 sets of squats on 2 days at 90 % form; +2 reps (10 → 12)?"


def test_rule4_reps_at_top_of_band_gives_plus_one_set():
    d = R.decide(stats(), nut(), R.Plan(sets=3, reps=12, reps_band=(8, 12)))
    assert (d.field, d.delta, d.from_value, d.to_value) == ("sets", 1, 3, 4)


def test_rule4_at_the_maximum_holds():
    d = R.decide(stats(), nut(), R.Plan(sets=5, reps=12, reps_band=(8, 12)))
    assert (d.action, d.rule) == ("hold", "ready")


@pytest.mark.parametrize("s, n", [
    (stats(full_days=1), nut()),                         # planned sets reached on only 1 day
    (stats(accuracy=84.0), nut()),
    (stats(injury_levels=["low", "moderate"]), nut()),   # risk must be Low
    (stats(), nut(protein_pct=79.0)),
    (stats(accuracy=None), nut()),
])
def test_rule5_otherwise_hold(s, n):
    d = R.decide(s, n, PLAN)
    assert (d.action, d.rule, d.delta) == ("hold", "hold", None)


def test_bounds_are_hard():
    assert R.bounded("sets", 1, 3, PLAN) == 4 and R.bounded("sets", -1, 3, PLAN) == 2
    assert R.bounded("reps", 2, 10, PLAN) == 12 and R.bounded("reps", -2, 10, PLAN) == 8
    assert R.bounded("sets", 2, 3, PLAN) is None          # more than ±1 set
    assert R.bounded("reps", 1, 10, PLAN) is None         # reps move by 2 exactly
    assert R.bounded("reps", 4, 8, PLAN) is None
    assert R.bounded("sets", 1, 5, PLAN) is None          # sets 2–5
    assert R.bounded("sets", -1, 2, PLAN) is None
    assert R.bounded("reps", 2, 12, PLAN) is None         # level band
    assert R.bounded("weight", 1, 3, PLAN) is None


def test_every_proposal_stays_inside_the_bounds():
    # exhaustively: any stats / nutrition / plan → a proposal never moves more than one step, never leaves the band
    for sets in range(2, 6):
        for reps in range(8, 13):
            plan = R.Plan(sets=sets, reps=reps, reps_band=(8, 12))
            for s in (stats(), stats(accuracy=50.0), stats(injury_levels=["high"])):
                for n in (nut(), nut(intake_pct=60.0)):
                    d = R.decide(s, n, plan)
                    if d.action == "propose":
                        assert abs(d.delta) == R.STEP[d.field]
                        lo, hi = R.SETS_RANGE if d.field == "sets" else plan.reps_band
                        assert lo <= d.to_value <= hi and d.to_value == d.from_value + d.delta
                        if n.intake_pct == 60.0:
                            assert d.delta < 0                     # no extra volume after a big deficit


def test_the_coach_never_imports_the_exercise_engine():
    root = Path(__file__).resolve().parents[1] / "app" / "coach"
    src = "".join(p.read_text(encoding="utf-8") for p in root.glob("*.py"))
    for name in ("movementValidator", "movementSession", "setTracker", "sessionScoring", "gamification"):
        assert name not in src


# ── API: approve / reject / undo ──────────────────────────────────────────────
BASE = [{"exercise": "squat", "sets": 3, "reps": 10, "reps_band": [8, 12]},
        {"exercise": "pushup", "sets": 3, "reps": 10, "reps_band": [8, 12]}]


def _seed_ready_user(client, h, *, kcal_meal=True):
    """Profile + 6 days of meals near target + 2 days of every planned squat set at 92 % → 'ready' for squats."""
    assert client.post("/api/v1/profile/me", json=dict(full_name="Coach Test", age=25, height_cm=175, weight_kg=70),
                       headers=h).status_code == 201
    # maintain target for this profile: ~2553 kcal, 98 g protein; one 'meal' of 1300 g biryani ≈ 2522 kcal, 118 g protein
    from tests.test_nutrition import meal, item
    today = datetime.now(timezone.utc).date()
    for k in range(6):
        d = (today - timedelta(days=k)).isoformat()
        assert client.post("/api/v1/meals", json=meal(day=d, timezone="UTC", items=[item(grams=1300.0)]), headers=h).status_code == 201
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    tgt = {"sets": 3, "reps": 10, "rest_s": 90}
    for day in (1, 2):
        g = str(uuid.uuid4())
        for n in (1, 2, 3):
            reps = [{"rep_number": i + 1, "valid": True, "accuracy_score": 92.0, "duration_ms": 1500, "key_metric": 95.0,
                     "side": "body", "errors": []} for i in range(10)]
            rec = make_record(now - timedelta(days=day, minutes=10 * n), reps=reps, accuracy=92.0, target=tgt, source="plan",
                              set_number=n, target_reached=True, group_id=g,
                              injury={"overall_score": 0, "overall_level": "LOW", "regions": {}, "flags": []})
            r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
            assert r.status_code == 201, r.text


def _review(client, h):
    r = client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_review_proposes_once_and_approve_then_undo(client, user):
    _, h = user
    _seed_ready_user(client, h)
    body = _review(client, h)
    items = {i["exercise"]: i for i in body["items"]}
    assert items["pushup"]["action"] == "none" and items["pushup"]["rule"] == "no_data"
    adj = items["squat"]["adjustment"]
    assert (adj["field"], adj["delta"], adj["from_value"], adj["to_value"], adj["status"]) == ("reps", 2, 10, 12, "proposed")
    assert "92 % form" in adj["reason"] and body["waiting"] == 1
    # a second review the same week: the same row, no new proposal
    again = _review(client, h)
    assert {i["exercise"]: i for i in again["items"]}["squat"]["adjustment"]["id"] == adj["id"]
    assert len(again["history"]) == 1

    r = client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["deltas"] == {"squat": {"sets": 0, "reps": 2}} and r.json()["waiting"] == 0
    assert client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h).status_code == 409

    r = client.post(f"/api/v1/coach/adjustments/{adj['id']}/undo", json={"tz": "UTC"}, headers=h)
    assert r.status_code == 200
    st = r.json()
    assert st["deltas"] == {}
    row = st["history"][0]
    assert row["status"] == "undone" and row["undone_at"] and row["decided_at"]
    assert [e["action"] for e in row["events"]] == ["proposed", "approved", "undone"]      # audit trail
    assert (row["from_value"], row["to_value"]) == (10, 12)
    # one change per exercise per week: no new squat proposal after the undo
    assert {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]["status"] == "undone"


def test_reject_then_undo_reopens_and_nothing_changes_without_approval(client, user):
    _, h = user
    _seed_ready_user(client, h)
    adj = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]
    assert client.get("/api/v1/coach/adjustments", headers=h).json()["deltas"] == {}       # proposed ≠ applied
    r = client.post(f"/api/v1/coach/adjustments/{adj['id']}/reject", headers=h).json()
    assert r["adjustment"]["status"] == "rejected" and r["deltas"] == {}
    r = client.post(f"/api/v1/coach/adjustments/{adj['id']}/undo", json={"tz": "UTC"}, headers=h).json()
    assert r["adjustment"]["status"] == "proposed"
    assert [e["action"] for e in r["adjustment"]["events"]] == ["proposed", "rejected", "reopened"]


def test_reset_to_plan_undoes_every_approved_change(client, user):
    _, h = user
    _seed_ready_user(client, h)
    adj = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]
    client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h)
    st = client.post("/api/v1/coach/adjustments/reset", headers=h).json()
    assert st["deltas"] == {} and st["history"][0]["events"][-1]["action"] == "reset"


def test_no_meals_logged_means_no_suggestion(client, user):
    _, h = user
    assert client.post("/api/v1/profile/me", json=dict(full_name="A B", age=25, height_cm=175, weight_kg=70), headers=h).status_code == 201
    body = _review(client, h)
    assert all(i["action"] == "none" and i["rule"] == "no_data" for i in body["items"])
    assert body["history"] == []


def test_missing_profile_means_no_suggestion(client, user):
    _, h = user
    body = _review(client, h)
    assert all(i["rule"] == "missing" for i in body["items"])


def test_other_users_cannot_touch_a_suggestion(client, user):
    _, h = user
    _seed_ready_user(client, h)
    adj = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]
    _, h2 = make_user()
    for act in ("approve", "reject", "undo"):
        assert client.post(f"/api/v1/coach/adjustments/{adj['id']}/{act}", json={}, headers=h2).status_code == 404


def test_last_weeks_proposal_expires(client, user, db):
    from app.coach.models import PlanAdjustment
    _, h = user
    _seed_ready_user(client, h)
    adj = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]
    row = db.get(PlanAdjustment, uuid.UUID(adj["id"]))
    row.week_start = row.week_start - timedelta(days=7)
    db.commit()
    assert client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h).status_code == 409
    db.expire_all()
    assert db.get(PlanAdjustment, uuid.UUID(adj["id"])).status == "expired"


def test_review_validation(client, user):
    _, h = user
    bad = [{"exercise": "plank", "sets": 3, "reps": 10, "reps_band": [8, 12]}]
    assert client.post("/api/v1/coach/review", json={"plan": bad}, headers=h).status_code == 422
    bad = [{"exercise": "squat", "sets": 3, "reps": 10, "reps_band": [12, 8]}]
    assert client.post("/api/v1/coach/review", json={"plan": bad}, headers=h).status_code == 422


def test_reviews_at_the_same_time_make_one_proposal_and_no_error(client, user):
    from concurrent.futures import ThreadPoolExecutor
    _, h = user
    _seed_ready_user(client, h)
    with ThreadPoolExecutor(max_workers=4) as ex:
        codes = list(ex.map(lambda _: client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h), range(4)))
    assert [r.status_code for r in codes] == [200] * 4
    ids = {next(i for i in r.json()["items"] if i["exercise"] == "squat")["adjustment"]["id"] for r in codes}
    assert len(ids) == 1
    assert len(client.get("/api/v1/coach/adjustments", headers=h).json()["history"]) == 1



# ── Checkpoint 5b: workout-only Coach (no meal logs) and the increase gates ───────
NO_MEALS = dict(meal_days=1, intake_pct=None, below_tdee=None, protein_pct=None)


def test_workout_only_struggling_gives_minus_one_set_labelled():
    d = R.decide(stats(accuracy=55.0), nut(**NO_MEALS), PLAN)
    assert (d.action, d.field, d.delta) == ("propose", "sets", -1)
    assert d.message.endswith("(based on workouts only)") and d.inputs["basis"] == "workouts"


def test_workout_only_ready_needs_a_weight_trend_that_is_not_falling_fast():
    d = R.decide(stats(), nut(**NO_MEALS, weight_rate_pct=None), PLAN)
    assert (d.action, d.rule) == ("hold", "workout_only_hold") and "log your weight" in d.message
    d = R.decide(stats(), nut(**NO_MEALS, weight_rate_pct=-1.3), PLAN)
    assert (d.action, d.rule) == ("hold", "workout_only_hold") and "falling 1.3 %" in d.message
    d = R.decide(stats(), nut(**NO_MEALS, weight_rate_pct=-0.4), PLAN)
    assert (d.action, d.field, d.delta, d.to_value) == ("propose", "reps", 2, 12)
    assert d.message.endswith("(based on workouts only)")


def test_workout_only_never_adds_a_set():
    d = R.decide(stats(), nut(**NO_MEALS, weight_rate_pct=0.1), R.Plan(sets=3, reps=12, reps_band=(8, 12)))
    assert (d.action, d.delta) == ("hold", None)


def test_workout_only_skips_the_meal_based_deficit_rule():
    # intake numbers from 1 logged day must not trigger the deficit rule
    d = R.decide(stats(), nut(meal_days=1, intake_pct=40.0, below_tdee=1500, protein_pct=30.0, weight_rate_pct=0.0), PLAN)
    assert (d.action, d.delta) == ("propose", 2)


def test_clearance_advised_blocks_increases_not_decreases():
    d = R.decide(stats(), nut(clearance_advised=True), PLAN)
    assert (d.action, d.rule) == ("hold", "clearance") and "clearance from a doctor" in d.message
    assert R.decide(stats(accuracy=50.0), nut(clearance_advised=True), PLAN).delta == -1


def test_pregnancy_blocks_increases_and_is_workout_only():
    n = nut(**NO_MEALS, targets_off=True, weight_rate_pct=0.0)
    d = R.decide(stats(), n, PLAN)
    assert (d.action, d.rule) == ("hold", "pregnancy")
    assert R.decide(stats(accuracy=50.0), n, PLAN).delta == -1


def test_older_adults_plus_two_reps_at_most_every_two_weeks_never_a_set():
    assert R.decide(stats(), nut(age=70), PLAN).delta == 2
    for weeks in (0, 1):
        d = R.decide(stats(), nut(age=70, weeks_since_increase=weeks), PLAN)
        assert (d.action, d.rule) == ("hold", "older_pace")
    assert R.decide(stats(), nut(age=70, weeks_since_increase=2), PLAN).delta == 2
    d = R.decide(stats(), nut(age=70), R.Plan(sets=3, reps=12, reps_band=(8, 12)))
    assert (d.action, d.delta) == ("hold", None)                       # top of band: no +1 set
    assert R.decide(stats(), nut(age=64), R.Plan(sets=3, reps=12, reps_band=(8, 12))).delta == 1


def test_gates_never_let_a_proposal_leave_the_bounds():
    for n in (nut(**NO_MEALS, weight_rate_pct=0.0), nut(age=70), nut(clearance_advised=True), nut(**NO_MEALS, targets_off=True)):
        for sets in range(2, 6):
            for reps in range(8, 13):
                d = R.decide(stats(), n, R.Plan(sets=sets, reps=reps, reps_band=(8, 12)))
                if d.action == "propose":
                    assert d.field == "reps" and d.delta == 2 and 8 <= d.to_value <= 12


def test_api_workout_only_suggestion_with_weight_logs(client, user):
    _, h = user
    _seed_ready_user(client, h)
    # remove the meals: the Coach must still suggest, from workouts + weight logs
    for m in client.get("/api/v1/meals", headers=h).json()["meals"]:
        client.delete(f"/api/v1/meals/{m['id']}", headers=h)
    today = datetime.now(timezone.utc).date()
    for k, kg in ((10, 70.4), (5, 70.2), (0, 70.1)):
        client.put(f"/api/v1/weights/{(today - timedelta(days=k)).isoformat()}", json={"kg": kg}, headers=h)
    adj = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]["adjustment"]
    assert (adj["field"], adj["delta"]) == ("reps", 2) and adj["reason"].endswith("(based on workouts only)")
    assert adj["inputs"]["basis"] == "workouts"


def test_api_clearance_blocks_the_increase(client, user):
    _, h = user
    _seed_ready_user(client, h)
    client.put("/api/v1/nutrition/screening", json={"currently_active": True, "symptoms": True, "known_disease": False}, headers=h)
    item = {i["exercise"]: i for i in _review(client, h)["items"]}["squat"]
    assert item["action"] == "hold" and item["rule"] == "clearance"
