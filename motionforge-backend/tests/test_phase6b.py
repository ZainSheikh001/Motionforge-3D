"""Checkpoint 6b: weekly levels (who, first level, sets), the weekly review (every outcome, the order, every
combination — a struggling or skipping user is never offered a level up), one change per week, approve / undo of
level and calorie changes, and habit XP (amounts, weekly cap, idempotent, revoke, layer OFF = nothing,
existing XP unchanged, nothing for eating less)."""
import itertools
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.coach import levels as L
from app.coach import weekly as W
from tests.conftest import make_record, make_user

# these tests cover the self-directed mode, switched off in the app by EVERYONE_GUIDED (docs/nutrition-modes.md)
pytestmark = pytest.mark.usefixtures("allow_self_mode")

# ── levels (pure) ─────────────────────────────────────────────────────────────
def test_first_level_comes_from_the_plan_days():
    assert [L.from_days(d) for d in (1, 2, 3, 4, 5, 6)] == ["start", "start", "start", "build", "strong", "strong"]
    assert L.effective(None, 4) == ("build", "plan_days") and L.effective("strong", 3) == ("strong", "saved")


def test_level_definitions_and_sets():
    assert {k: (v["sessions"], v["sets"]) for k, v in L.LEVELS.items()} == {"start": (3, (2, 2)), "build": (4, (3, 3)), "strong": (5, (3, 4))}
    assert L.sets_for("start", 4) == 2 and L.sets_for("build", 2) == 3 and L.sets_for("strong", 5) == 4 and L.sets_for("strong", 2) == 3
    assert L.step("start", -1) is None and L.step("strong", 1) is None and L.step("build", 1) == "strong"


# ── weekly review (pure) ──────────────────────────────────────────────────────
def inp(**kw):
    base = dict(level="build", planned=4, done=4, goal="maintain", target_kcal=2200, tdee=2600, bmr=1650,
                best_exercise="squat", best_reps=10, reps_band=(8, 12), age=30)
    base.update(kw)
    return W.WeeklyInputs(**base)


def test_reduce_on_pain():
    d = W.decide(inp(pain=True, pain_why="injury risk was High in a session"))
    assert (d.outcome, d.field, d.delta, d.from_value, d.to_value) == ("reduce", "level", -1, 2, 1)
    assert W.decide(inp(level="start", pain=True)).field is None                      # at Start: advice, no change
    assert W.decide(inp(answer_last_week="pain")).outcome == "reduce"


def test_simplify_and_ask_why_under_60_percent():
    d = W.decide(inp(done=2))                                                           # 2 / 4 = 50 %
    assert (d.outcome, d.ask_why, d.field, d.delta) == ("simplify", True, "level", -1)
    assert W.decide(inp(done=3)).outcome != "simplify"                                  # 75 %
    d = W.decide(inp(level="start", planned=3, done=1))
    assert (d.outcome, d.ask_why, d.field) == ("simplify", True, None)


def test_calorie_change_within_limits():
    d = W.decide(inp(weight_flat=True, goal="lose", target_kcal=2300, tdee=2600, bmr=1650))
    assert (d.outcome, d.field, d.delta, d.from_value, d.to_value) == ("calories", "kcal", -100, 2300, 2200)
    d = W.decide(inp(weight_flat=True, goal="lose", target_kcal=2100, tdee=2600, bmr=1650))   # already TDEE − 500
    assert (d.outcome, d.field, d.tips) == ("keep", None, ["activity_level", "log_everything"])
    assert "limit" not in d.message.lower() and "stays as it is" in d.message                 # neutral, no "limit reached"
    d = W.decide(inp(weight_flat=True, goal="lose", target_kcal=1700, tdee=2000, bmr=1650))   # BMR floor
    assert (d.outcome, d.field, d.tips) == ("keep", None, ["activity_level", "log_everything"])
    assert W.decide(inp(weight_flat=True, goal="maintain")).outcome == "keep"
    assert W.decide(inp(weight_flat=True, goal="lose", pregnant=True)).field is None
    assert W.decide(inp(weight_flat=True, goal="lose", age=16)).field is None


def test_plateau_at_the_limit_api_shows_the_checks(client):
    _, h = make_user(created_days_ago=14)
    setup_user(client, h, days=4)
    client.put("/api/v1/nutrition/profile?tz=UTC", json={"sex": "male", "goal": "lose"}, headers=h)     # default = TDEE − 500
    today = datetime.now(timezone.utc).date()
    for k in range(0, 21, 2):
        client.put(f"/api/v1/weights/{(today - timedelta(days=k)).isoformat()}", json={"kg": 70.0}, headers=h)
    for d in (0, 2, 4):
        workout(client, h, d)
    r = review(client, h)["review"]
    assert (r["outcome"], r["adjustment"], r["tips"]) == ("keep", None, ["activity_level", "log_everything"])


def test_a_pending_per_exercise_suggestion_does_not_block_and_is_replaced(client):
    from tests.test_phase5_coach import BASE, _seed_ready_user
    _, h = make_user(created_days_ago=14)
    _seed_ready_user(client, h)
    client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h)            # a pending +2 reps
    client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers=h)
    body = client.post("/api/v1/coach/weekly-review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    assert "One change per week" not in body["review"]["message"]
    old = [x for x in body["history"] if not x["rule"].startswith("weekly_")]
    assert old and old[0]["status"] == "expired" and old[0]["events"][-1]["action"] == "expired"


def test_progress_two_weeks_level_up_or_reps():
    d = W.decide(inp(progressing_weeks=2))
    assert (d.outcome, d.field, d.delta, d.from_value, d.to_value) == ("progress", "level", 1, 2, 3)
    d = W.decide(inp(level="strong", planned=5, done=5, progressing_weeks=2))
    assert (d.outcome, d.field, d.exercise, d.to_value) == ("progress", "reps", "squat", 12)
    assert W.decide(inp(progressing_weeks=1)).outcome == "keep"


def test_safety_on_top_of_progress():
    assert W.decide(inp(progressing_weeks=2, clearance_advised=True)).field is None
    d = W.decide(inp(progressing_weeks=2, age=70))                                       # 65+: no level up → +2 reps
    assert (d.field, d.delta) == ("reps", 2)
    assert W.decide(inp(progressing_weeks=2, age=70, weeks_since_increase=1)).field is None
    assert W.decide(inp(progressing_weeks=2, pregnant=True)).field is None


def test_keep_otherwise():
    d = W.decide(inp())
    assert (d.outcome, d.field) == ("keep", None)


def test_every_combination_order_and_never_level_up_a_failing_user():
    for level, pain, done, flat, prog, clearance, preg, age, goal in itertools.product(
            ("start", "build", "strong"), (False, True), (0, 2, 3, 5), (None, False, True), (0, 1, 2),
            (False, True), (False, True), (16, 30, 70), ("lose", "maintain")):
        planned = L.LEVELS[level]["sessions"]
        i = inp(level=level, planned=planned, done=min(done, planned), pain=pain, weight_flat=flat, progressing_weeks=prog,
                clearance_advised=clearance, pregnant=preg, age=age, goal=goal, target_kcal=2300, tdee=2600, bmr=1650)
        d = W.decide(i)
        skipping = i.done / planned < 0.6
        expected = "reduce" if pain else "simplify" if skipping else None
        if expected:
            assert d.outcome == expected
        if pain or skipping:
            assert d.delta is None or d.delta < 0                                        # never an increase
        if d.field == "level" and d.delta == 1:
            assert not (pain or skipping or clearance or preg or age >= 65) and prog >= 2
        if d.field == "kcal":
            assert goal == "lose" and flat and d.to_value >= max(1650, 2600 - 500) and not preg and age >= 18
        if d.tips:
            assert d.outcome == "keep" and d.field is None
        if d.field:
            assert d.field in ("level", "kcal", "reps")                                  # ONE change, never two


# ── API helpers ───────────────────────────────────────────────────────────────
PLAN = [{"exercise": "squat", "sets": 3, "reps": 10, "reps_band": [8, 12]}, {"exercise": "pushup", "sets": 3, "reps": 10, "reps_band": [8, 12]}]


def setup_user(client, h, *, days=4, layer=True, style="guided", **prof):
    body = dict(full_name="Level Test", age=25, height_cm=175, weight_kg=70)
    body.update(prof)
    assert client.post("/api/v1/profile/me", json=body, headers=h).status_code == 201
    client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": days, "fitness_level": "beginner"}, headers=h)
    client.put("/api/v1/preferences", json={"nutrition_enabled": layer, "coaching_style": style}, headers=h)


def workout(client, h, days_ago, *, acc=92.0, injury="LOW", ex="squat", reached=True, set_number=1, group_id=None, minutes=0):
    start = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=days_ago, hours=1) + timedelta(minutes=minutes)
    # Joint Health #11 (2026-12-07): the Coach recomputes a session's level from its reps — a "HIGH" workout needs real faults
    errors = [{"key": "knee_valgus", "first_ms": 0, "peak_severity": 1.0, "duration_ms": 1500}] if injury.upper() == "HIGH" else []
    reps = [{"rep_number": i + 1, "valid": True, "accuracy_score": acc, "duration_ms": 1500, "key_metric": 95.0, "side": "body", "errors": errors} for i in range(10)]
    rec = make_record(start, exercise=ex, reps=reps, accuracy=acc, target={"sets": 3, "reps": 10, "rest_s": 90}, source="plan", set_number=set_number,
                      target_reached=reached, group_id=group_id or str(uuid.uuid4()), active_seconds=20 if errors else 60, injury={"overall_score": 0, "overall_level": injury, "regions": {}, "flags": []})
    r = client.post("/api/v1/sessions/complete", json=rec, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def planned_session(client, h, days_ago, *, ex="squat"):
    """All 3 planned sets of one session (one group_id), 5 minutes apart."""
    g = str(uuid.uuid4())
    return [workout(client, h, days_ago, ex=ex, set_number=n, group_id=g, minutes=5 * n) for n in (1, 2, 3)]


def review(client, h):
    r = client.post("/api/v1/coach/weekly-review", json={"tz": "UTC", "plan": PLAN}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


# ── who gets levels ───────────────────────────────────────────────────────────
def test_only_layer_on_guided_users_get_levels_and_existing_plans_are_unchanged(client):
    for layer, style, active in ((False, "guided", False), (True, "self", False), (True, "guided", True)):
        _, h = make_user()
        setup_user(client, h, days=5, layer=layer, style=style)
        p = client.get("/api/v1/preferences", headers=h).json()
        assert p["levels_active"] is active and (p["level"] == "strong") is active
        code = client.post("/api/v1/coach/weekly-review", json={"tz": "UTC", "plan": PLAN}, headers=h).status_code
        assert code == (200 if active else 409)
    # a user who never touched the layer: no preferences row, no level, plan days untouched
    _, h = make_user()
    setup_user(client, h, days=3, layer=False)
    assert client.get("/api/v1/profile/me", headers=h).json()["days_per_week"] == 3


def test_first_level_is_read_from_days_without_writing_anything(client, db):
    u, h = make_user()
    setup_user(client, h, days=3)
    p = client.get("/api/v1/preferences", headers=h).json()
    assert (p["level"], p["level_source"], p["level_info"]["sessions"]) == ("start", "plan_days", 3)
    assert db.execute(text("SELECT level FROM user_preferences WHERE user_id = :u"), {"u": u.id}).scalar() is None


# ── weekly review through the API ─────────────────────────────────────────────
def test_progress_level_up_approve_changes_level_keeps_days_and_undo_reverts(client):
    _, h = make_user()
    setup_user(client, h, days=3)                                     # Start
    for d in (0, 2, 4, 7, 9, 11):
        workout(client, h, d)
    body = review(client, h)
    adj = body["review"]["adjustment"]
    assert body["review"]["outcome"] == "progress" and (adj["field"], adj["from_value"], adj["to_value"]) == ("level", 1, 2)
    r = client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h)
    assert r.status_code == 200, r.text
    p = client.get("/api/v1/preferences", headers=h).json()
    # training days (2026-12-09): the user's own workout days stay; the level changes the sets only
    assert p["level"] == "build" and client.get("/api/v1/profile/me", headers=h).json()["days_per_week"] == 3
    assert "Build (3 sets per exercise)" in body["review"]["message"] and "sessions a week" not in body["review"]["message"]
    client.post(f"/api/v1/coach/adjustments/{adj['id']}/undo", json={"tz": "UTC"}, headers=h)
    assert client.get("/api/v1/preferences", headers=h).json()["level"] == "start"
    assert client.get("/api/v1/profile/me", headers=h).json()["days_per_week"] == 3
    # one review a week: the same row again, never a second change
    again = review(client, h)
    assert again["review"]["adjustment"]["id"] == adj["id"] and again["review"]["adjustment"]["status"] == "undone"


def test_reduce_on_pain_api(client):
    _, h = make_user(created_days_ago=14)
    setup_user(client, h, days=4)
    for d in (0, 2, 4):
        workout(client, h, d, injury="HIGH" if d == 0 else "LOW")
    body = review(client, h)
    assert body["review"]["outcome"] == "reduce" and body["review"]["adjustment"]["to_value"] == 1


def test_simplify_asks_why_and_stores_the_answer(client):
    _, h = make_user(created_days_ago=14)
    setup_user(client, h, days=4)
    workout(client, h, 1)
    body = review(client, h)
    assert body["review"]["outcome"] == "simplify" and body["review"]["ask_why"] is True
    assert client.post("/api/v1/coach/weekly-review/answer", json={"tz": "UTC", "answer": "time"}, headers=h).json() == {"answer": "time"}
    assert client.post("/api/v1/coach/weekly-review/answer", json={"tz": "UTC", "answer": "lazy"}, headers=h).status_code == 422


def test_calorie_change_approve_and_undo(client):
    _, h = make_user(created_days_ago=14)
    setup_user(client, h, days=4)
    t = client.put("/api/v1/nutrition/profile?tz=UTC", json={"sex": "male", "goal": "lose"}, headers=h).json()
    client.put("/api/v1/nutrition/profile?tz=UTC", json={"overrides": {"kcal": t["tdee"] - 200}}, headers=h)
    today = datetime.now(timezone.utc).date()
    for k in range(0, 21, 2):
        client.put(f"/api/v1/weights/{(today - timedelta(days=k)).isoformat()}", json={"kg": 70.0}, headers=h)
    for d in (0, 2, 4):
        workout(client, h, d)
    adj = review(client, h)["review"]["adjustment"]
    assert (adj["field"], adj["delta"], adj["to_value"]) == ("kcal", -100, t["tdee"] - 300)
    client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h)
    assert client.get("/api/v1/nutrition/profile", headers=h).json()["overrides"]["kcal"] == t["tdee"] - 300
    client.post(f"/api/v1/coach/adjustments/{adj['id']}/undo", json={"tz": "UTC"}, headers=h)
    assert client.get("/api/v1/nutrition/profile", headers=h).json()["overrides"]["kcal"] == t["tdee"] - 200


def test_one_change_per_week_blocks_a_second_change(client):
    from tests.test_phase5_coach import BASE, _seed_ready_user
    _, h = make_user(created_days_ago=14)
    _seed_ready_user(client, h)                                       # Phase 5 data: squat ready
    adj = {i["exercise"]: i for i in client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h).json()["items"]}["squat"]["adjustment"]
    client.post(f"/api/v1/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h)   # +2 reps approved
    client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers=h)                 # now a level user
    body = client.post("/api/v1/coach/weekly-review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    assert body["review"]["adjustment"] is None and "One change per week" in body["review"]["message"]


def test_weekly_users_get_no_per_exercise_proposals(client):
    from tests.test_phase5_coach import BASE, _seed_ready_user
    _, h = make_user()
    _seed_ready_user(client, h)
    client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers=h)
    body = client.post("/api/v1/coach/review", json={"tz": "UTC", "plan": BASE}, headers=h).json()
    assert body["history"] == [] and all(i.get("rule") in ("weekly", "no_data", "hold", "missing") or i["action"] != "proposal" for i in body["items"])


# ── habit XP ──────────────────────────────────────────────────────────────────
def meal_on(client, h, day, grams=375.0):
    from tests.test_nutrition import meal, item
    r = client.post("/api/v1/meals", json=meal(day=day.isoformat(), timezone="UTC", items=[item(grams=grams)]), headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def xp_sources(db, uid):
    return dict(db.execute(text("SELECT source, COALESCE(SUM(amount), 0) FROM xp_events WHERE user_id = :u GROUP BY 1"), {"u": uid}).all())


def test_habit_amounts_once_per_day_and_session(client, db):
    u, h = make_user()
    setup_user(client, h, days=4)
    client.get("/api/v1/nutrition/targets?tz=UTC", headers=h)        # a target-history row (protein target)
    today = datetime.now(timezone.utc).date()
    meal_on(client, h, today, grams=1100)                            # 100 g protein ≥ the 98 g target, kcal within 110 % (2026-12-06)
    s = client.post("/api/v1/habits/sync", headers=h).json()
    assert s["week_xp"] == 10                                         # protein met; only 1 meal → no "day logged"
    meal_on(client, h, today, grams=100)
    planned_session(client, h, 0)
    s = client.post("/api/v1/habits/sync", headers=h).json()
    labels = sorted(e["label"] for e in s["entries"])
    assert labels == ["Habit: day logged (2+ meals)", "Habit: planned session done", "Habit: protein target met"]
    assert s["week_xp"] == 35 and s["amounts"] == {"log_day": 10, "plan_session": 15, "protein": 10}
    # idempotent
    assert client.post("/api/v1/habits/sync", headers=h).json()["week_xp"] == 35
    assert db.execute(text("SELECT count(*) FROM xp_events WHERE user_id = :u AND source = 'habit'"), {"u": u.id}).scalar() == 3
    # the cache = SUM(ledger)
    total = db.execute(text("SELECT SUM(amount) FROM xp_events WHERE user_id = :u"), {"u": u.id}).scalar()
    assert client.get("/api/v1/gamification/me?tz=UTC", headers=h).json()["xp_points"] == total


def test_no_protein_habit_when_calories_are_far_over_target(client, db):
    """E2E 2026-12-06: the protein habit was awarded on a day at 219 % of the calorie target. Not above 110 % any more."""
    u, h = make_user()
    setup_user(client, h, days=4)
    client.get("/api/v1/nutrition/targets?tz=UTC", headers=h)
    today = datetime.now(timezone.utc).date()
    meal_on(client, h, today, grams=2500)                            # 228 g protein, ~4,850 kcal
    s = client.post("/api/v1/habits/sync", headers=h).json()
    assert "Habit: protein target met" not in [e["label"] for e in s["entries"]]


def test_habit_weekly_cap_150(client, db):
    u, h = make_user()
    setup_user(client, h, days=4)
    from app.nutrition.journey import week_start
    ws = week_start(datetime.now(timezone.utc).date()) - timedelta(days=7)      # last full week
    for k in range(7):
        d = ws + timedelta(days=k)
        meal_on(client, h, d)
        meal_on(client, h, d)
    for k in range(6):
        planned_session(client, h, (datetime.now(timezone.utc).date() - (ws + timedelta(days=k))).days)
    client.post("/api/v1/habits/sync", headers=h)
    week = db.execute(text("""SELECT SUM(amount) FROM xp_events WHERE user_id = :u AND source = 'habit'
                              AND (breakdown->>'day')::date BETWEEN :a AND :b"""), {"u": u.id, "a": ws, "b": ws + timedelta(days=6)}).scalar()
    assert week == 150                                                # 7 × 10 + 6 × 15 = 160 → capped at 150


def test_habit_plan_xp_is_per_planned_session_not_per_set(client, db):
    """+15 once per planned SESSION (its last set reached), not per set; the weekly cap stays 150."""
    u, h = make_user()
    setup_user(client, h, days=4)
    g = str(uuid.uuid4())
    workout(client, h, 0, set_number=1, group_id=g, minutes=0)
    workout(client, h, 0, set_number=2, group_id=g, minutes=5)
    s = client.post("/api/v1/habits/sync", headers=h).json()
    assert s["week_xp"] == 0                                          # sets 1 and 2 of 3: the session isn't done yet
    workout(client, h, 0, set_number=3, group_id=g, minutes=10)
    s = client.post("/api/v1/habits/sync", headers=h).json()
    assert s["week_xp"] == 15 and [e["label"] for e in s["entries"]] == ["Habit: planned session done"]
    planned_session(client, h, 0, ex="pushup")                        # a second planned session the same day: +15
    assert client.post("/api/v1/habits/sync", headers=h).json()["week_xp"] == 30
    rows = db.execute(text("SELECT source_id FROM xp_events WHERE user_id = :u AND source = 'habit'"), {"u": u.id}).scalars().all()
    assert len(rows) == 2 and all(r.startswith("plan_session:") for r in rows)
    from app.habits import service as hs
    assert hs.XP["plan_session"] == 15 and hs.WEEKLY_CAP == 150


def test_deleting_a_meal_revokes_its_habit_xp(client, db):
    u, h = make_user()
    setup_user(client, h, days=4)
    today = datetime.now(timezone.utc).date()
    meal_on(client, h, today)
    m2 = meal_on(client, h, today)
    assert client.post("/api/v1/habits/sync", headers=h).json()["week_xp"] == 10
    client.delete(f"/api/v1/meals/{m2['id']}", headers=h)
    assert client.post("/api/v1/habits/sync", headers=h).json()["week_xp"] == 0
    assert db.execute(text("SELECT count(*) FROM xp_events WHERE user_id = :u AND source = 'revoke' AND source_id LIKE 'habit:%'"),
                      {"u": u.id}).scalar() == 1                    # a revoke row; the award row is never edited


def test_layer_off_awards_nothing_and_existing_xp_is_unchanged(client, db):
    u, h = make_user()
    setup_user(client, h, days=4, layer=False)
    today = datetime.now(timezone.utc).date()
    meal_on(client, h, today); meal_on(client, h, today)
    workout(client, h, 0)
    before = xp_sources(db, u.id)
    assert client.post("/api/v1/habits/sync", headers=h).json()["active"] is False
    assert xp_sources(db, u.id) == before and "habit" not in before
    # switching the layer on adds ONLY habit events: session / badge / challenge XP stay identical
    client.put("/api/v1/preferences", json={"nutrition_enabled": True}, headers=h)
    client.post("/api/v1/habits/sync", headers=h)
    after = xp_sources(db, u.id)
    assert {k: v for k, v in after.items() if k != "habit"} == before and after["habit"] > 0


def test_nothing_rewards_eating_less_or_weight_lost(client, db):
    u, h = make_user()
    setup_user(client, h, days=4)
    today = datetime.now(timezone.utc).date()
    for k in range(0, 14, 2):
        client.put(f"/api/v1/weights/{(today - timedelta(days=k)).isoformat()}", json={"kg": 80 - k * 0.5}, headers=h)
    meal_on(client, h, today, grams=50)                              # a tiny day
    s = client.post("/api/v1/habits/sync", headers=h).json()
    assert s["week_xp"] == 0                                          # no XP for eating little or for losing weight
    kinds = {e.split(":")[0] for (e,) in db.execute(text("SELECT source_id FROM xp_events WHERE user_id = :u AND source = 'habit'"), {"u": u.id})}
    assert kinds <= {"log_day", "plan_session", "protein"}


def test_two_habit_syncs_at_once_never_fail(client, db):
    """E2E 2026-12-06: the Nutrition page fired two /habits/sync together → a duplicate-key 500 (seen as a CORS error)."""
    from concurrent.futures import ThreadPoolExecutor
    u, h = make_user()
    setup_user(client, h, days=4)
    client.get("/api/v1/nutrition/targets?tz=UTC", headers=h)
    today = datetime.now(timezone.utc).date()
    meal_on(client, h, today, grams=1100)
    meal_on(client, h, today, grams=100)
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(lambda _: client.post("/api/v1/habits/sync", headers=h).status_code, range(4)))
    assert codes == [200, 200, 200, 200], codes
    assert db.execute(text("SELECT count(*) FROM xp_events WHERE user_id = :u AND source = 'habit'"), {"u": u.id}).scalar() == 2
