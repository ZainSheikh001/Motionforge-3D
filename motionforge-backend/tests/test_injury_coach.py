"""Injury Part B (I4): Coach + weekly review precedence, most cautious wins. Simple Joint Health (2026-12-09): from the
form SCORE only — 1 a joint at High → pause its exercises (no pain check-in rules any more) · (2 region High → −1 set:
kept in the gate, unreachable while High pauses) · no increases until 2 weeks at Low · 3 nutrition guards → hold ·
4 not enough data → none · 5 progress → +2 reps / level up. The `injury` flag off → behaviour unchanged."""
from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from app.coach import rules, weekly
from app.injury.coaching import InjuryContext, build_context, paused_regions
from tests.conftest import make_record, make_user
import pytest

# these tests cover the self-directed mode, switched off in the app by EVERYONE_GUIDED (docs/nutrition-modes.md)
pytestmark = pytest.mark.usefixtures("allow_self_mode")

# ── pure Coach rules ─────────────────────────────────────────────────────────
READY = dict(exercise="squat", sessions=3, accuracy=90.0, plan_sessions=6, plan_sets_reached=6, full_days=2)
PLAN = rules.Plan(sets=3, reps=10, reps_band=(8, 12))


def nut(**kw):
    base = dict(meal_days=5, intake_pct=95.0, below_tdee=100, protein_pct=90.0, weight_rate_pct=-0.3, age=30)
    return rules.Nutrition(**{**base, **kw})


DEFICIT = dict(intake_pct=70.0)
PAUSE_HIGH = {"knee": {"rule": "score_high", "score": 72.4, "ends": "2026-12-20", "advice": None, "professional": False}}


def ctx(**kw):
    return InjuryContext(**kw)


def test_a_high_joint_pauses_and_beats_everything():
    for stats, n in [(READY, nut()), (READY, nut(**DEFICIT)), ({**READY, "sessions": 0}, nut()),
                     (READY, rules.Nutrition(missing=["weight"]))]:
        d = rules.decide(rules.ExerciseStats(**stats), n, PLAN, ctx(paused=PAUSE_HIGH, high=["knee"]))
        assert (d.action, d.rule) == ("pause", "joint_pause")
        assert "knee form risk is High (score 72)" in d.message and d.field is None
        assert "pain" not in d.message and "medical professional" not in d.message
        assert "Low or Medium gives a lighter session" in d.message


def test_a_pause_only_stops_exercises_loading_that_region():
    d = rules.decide(rules.ExerciseStats(**{**READY, "exercise": "dumbbell_bicep_curl"}), nut(), PLAN, ctx(paused=PAUSE_HIGH))
    assert d.rule != "joint_pause"


def test_pauses_come_from_the_score_only_and_end_with_the_14_day_window():
    regions = {"knee": {"level": "High", "score": 70.0, "last_counted": "2026-12-06T21:30:00Z"},
               "spine": {"level": "Medium", "score": 40.0, "last_counted": "2026-12-06T21:30:00Z"},
               "shoulder": {"level": None, "score": None, "last_counted": None}}
    p = paused_regions(regions)
    assert list(p) == ["knee"] and p["knee"]["rule"] == "score_high" and p["knee"]["ends"] == "2026-12-20"
    from zoneinfo import ZoneInfo
    assert paused_regions(regions, tz=ZoneInfo("Asia/Karachi"))["knee"]["ends"] == "2026-12-21"   # 02:30 local
    assert paused_regions({**regions, "knee": {**regions["knee"], "level": "Medium"}}) == {}


def test_region_high_reduces_only_and_beats_deficit_and_progress():
    for n in (nut(), nut(**DEFICIT)):
        d = rules.decide(rules.ExerciseStats(**READY), n, PLAN, ctx(high=["knee"]))
        assert (d.action, d.rule, d.field, d.delta) == ("propose", "form_risk_high", "sets", -1)
        assert (d.from_value, d.to_value) == (3, 2)
    d = rules.decide(rules.ExerciseStats(**READY), nut(), rules.Plan(sets=2, reps=10, reps_band=(8, 12)), ctx(high=["knee"]))
    assert (d.action, d.rule, d.field) == ("hold", "form_risk_high", None)


def test_nutrition_guard_holds_before_not_enough_data_when_the_flag_is_on():
    few = rules.ExerciseStats(**{**READY, "sessions": 1})
    on = rules.decide(few, nut(**DEFICIT), PLAN, ctx())
    assert (on.action, on.rule) == ("hold", "deficit")
    off = rules.decide(few, nut(**DEFICIT), PLAN)                   # flag off: unchanged order
    assert (off.action, off.rule) == ("none", "no_data")


def test_not_enough_data_gives_no_suggestion():
    d = rules.decide(rules.ExerciseStats(**{**READY, "sessions": 1}), nut(), PLAN, ctx())
    assert (d.action, d.rule) == ("none", "no_data")


def test_progress_unless_the_region_is_still_recovering():
    d = rules.decide(rules.ExerciseStats(**READY), nut(), PLAN, ctx())
    assert (d.action, d.rule, d.field, d.delta) == ("propose", "ready", "reps", 2)
    d = rules.decide(rules.ExerciseStats(**READY), nut(), PLAN, ctx(recovering=["knee"]))
    assert (d.action, d.rule) == ("hold", "form_risk_recovery")
    curl = rules.decide(rules.ExerciseStats(**{**READY, "exercise": "dumbbell_bicep_curl"}), nut(), PLAN, ctx(recovering=["knee"]))
    assert curl.rule == "ready"                                    # the knee doesn't block curls


def test_flag_off_or_no_injury_data_is_unchanged():
    cases = [(READY, nut()), (READY, nut(**DEFICIT)), ({**READY, "accuracy": 50.0}, nut()), ({**READY, "sessions": 1}, nut())]
    for st, n in cases:
        a = rules.decide(rules.ExerciseStats(**st), n, PLAN)
        b = rules.decide(rules.ExerciseStats(**st), n, PLAN, ctx(used=False, paused=PAUSE_HIGH))
        assert (a.action, a.rule, a.field, a.delta, a.message) == (b.action, b.rule, b.field, b.delta, b.message)


def _summary(levels, status="ok"):
    return {"status": status, "regions": {r: {"level": levels.get(r, "Low")} for r in ("knee", "spine", "shoulder")}}


def test_recovery_needs_two_weeks_at_low():
    hi, md, lo = _summary({"knee": "High"}), _summary({"knee": "Medium"}), _summary({})
    assert build_context(md, hi, lo).recovering == ["knee"]          # was High last week, Medium now
    assert build_context(lo, md, hi).recovering == ["knee"]          # Low only 1 week
    assert build_context(lo, lo, hi).recovering == []                # 2 weeks Low: increases come back (no check-in needed)
    assert build_context(hi, lo, lo).recovering == [] and build_context(hi, lo, lo).high == ["knee"]
    c = build_context(md, hi, lo)
    assert c.change_lines() == ["Knee form risk went from High to Medium."]
    assert build_context(_summary({"knee": "High"}), lo, lo).paused["knee"]["rule"] == "score_high"


# ── pure weekly review ───────────────────────────────────────────────────────
def W(**kw):
    base = dict(level="build", planned=4, done=4, progressing_weeks=2, goal="lose", weight_flat=True, target_kcal=2000,
                tdee=2300, bmr=1500, injury_used=True)
    return weekly.WeeklyInputs(**{**base, **kw})


def test_weekly_pause_from_a_high_score():
    p = {"region": "knee", "rule": "score_high", "score": 71.6, "exercises": ["squat"]}
    d = weekly.decide(W(inj_pause=p))
    assert d.outcome == "reduce" and d.field is None
    assert "Your knee form risk is High (score 72). Pause squat" in d.message and "costs no XP" in d.message
    assert "pain" not in d.message and "check in" not in d.message


def test_weekly_high_reduces_one_set_and_never_deepens_the_deficit():
    d = weekly.decide(W(inj_high_region="knee", inj_high_exercise="squat", inj_high_sets=3))
    assert (d.outcome, d.field, d.exercise, d.delta, d.from_value, d.to_value) == ("reduce", "sets", "squat", -1, 3, 2)
    assert d.field != "kcal"
    d = weekly.decide(W(inj_high_region="knee", inj_high_exercise="squat", inj_high_sets=2))
    assert d.outcome == "reduce" and d.field is None
    # weight flat on a "lose" goal would normally give −100 kcal; at High it never does
    assert weekly.decide(W(inj_high_region="knee")).field != "kcal"
    assert weekly.decide(W()).field == "kcal"                       # same inputs without High: the calorie step


def test_weekly_nutrition_guard_and_recovery_block_a_level_up():
    clean = dict(weight_flat=False)
    assert weekly.decide(W(**clean)).outcome == "progress"
    d = weekly.decide(W(**clean, nutrition_guard="weight falling 1.4 % a week"))
    assert d.outcome == "keep" and "weight falling" in d.message
    d = weekly.decide(W(**clean, inj_recovering=["knee"]))
    assert d.outcome == "keep" and "No increases yet" in d.message


def test_weekly_check_in_line_and_old_proxy_fallback():
    d = weekly.decide(W(weight_flat=False, progressing_weeks=0, inj_changes=["Knee form risk went from High to Medium."]))
    assert d.message.endswith("Knee form risk went from High to Medium.")
    old = weekly.decide(W(injury_used=False, pain=True, pain_why="injury risk was High in a session"))
    assert old.outcome == "reduce" and "injury risk was high" in old.message.lower()
    new = weekly.decide(W(pain=True, pain_why="injury risk was High in a session", weight_flat=False))
    assert new.outcome == "progress"                                # the new data replaces the proxy


# ── API ──────────────────────────────────────────────────────────────────────
PLAN_BODY = [{"exercise": "squat", "sets": 3, "reps": 10, "reps_band": [8, 12]},
             {"exercise": "dumbbell_bicep_curl", "sets": 3, "reps": 10, "reps_band": [8, 12]}]


def _checkin(client, h, **body):
    client.post("/api/v1/injury/consent", headers=h)     # D1: consent first (idempotent)
    return client.post("/api/v1/injury/pain-checkins", json=body, params={"tz": "UTC"}, headers=h)


def _sessions(client, h, n=3, exercise="squat"):
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    for d in range(n):
        client.post("/api/v1/sessions/complete", json=make_record(now - timedelta(days=d + 1), exercise=exercise), headers=h)


VALGUS = [{"rep_number": i + 1, "valid": True, "accuracy_score": 80.0, "duration_ms": 2000, "key_metric": 95.0,
           "side": "body", "errors": [{"key": "knee_valgus", "duration_ms": 2000}]} for i in range(10)]


def _high_knee(client, h):
    """3 squat sessions with the knee caving in on every rep → knee form risk 70 (High)."""
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    for d in range(3):
        client.post("/api/v1/sessions/complete", json=make_record(now - timedelta(days=d + 1), reps=VALGUS), headers=h)


def test_coach_api_pause_only_with_the_flag(client):
    _, h = make_user()
    _high_knee(client, h)
    off = client.post("/api/v1/coach/review", json={"plan": PLAN_BODY, "tz": "UTC"}, headers=h).json()
    assert all(i.get("rule") != "joint_pause" for i in off["items"])
    on = client.post("/api/v1/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    by = {i["exercise"]: i for i in on["items"]}
    assert by["squat"]["action"] == "pause" and by["dumbbell_bicep_curl"]["action"] != "pause"


def test_a_check_in_never_pauses_and_a_pause_costs_no_xp_and_no_plan_progress(client, db):
    u, h = make_user()
    _sessions(client, h, exercise="dumbbell_bicep_curl")             # curls: the knee stays unscored
    _checkin(client, h, region="knee", feel="High")                      # the Start check-in changes today's session only
    _checkin(client, h, region="knee", score=9, sharp_pain=True)         # an old-app check-in: stored, no effect either
    assert client.get("/api/v1/injury/summary", params={"tz": "UTC"}, headers=h).json()["paused"] == {}
    q = text("SELECT coalesce(sum(amount), 0) FROM xp_events WHERE user_id = :u")
    _high_knee(client, h)
    db.expire_all()
    xp = db.execute(q, {"u": u.id}).scalar()
    progress = client.get("/api/v1/sessions", headers=h).json()["total"]
    client.post("/api/v1/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h)
    s = client.get("/api/v1/injury/summary", params={"tz": "UTC"}, headers=h).json()
    assert s["paused"]["knee"]["rule"] == "score_high" and "squat" in s["paused"]["knee"]["exercises"]
    db.expire_all()
    assert db.execute(q, {"u": u.id}).scalar() == xp
    assert client.get("/api/v1/sessions", headers=h).json()["total"] == progress


def test_a_pending_increase_is_withdrawn_by_a_pause(client, db):
    _, h = make_user()
    _sessions(client, h, exercise="dumbbell_bicep_curl")             # curls: the knee stays unscored
    from app.coach.service import review
    from app.users.models import User
    me = db.execute(text("SELECT id FROM users ORDER BY created_at DESC LIMIT 1")).scalar()
    user = db.get(User, me)
    # a +2 reps proposal already waiting this week
    from app.coach.models import PlanAdjustment
    from app.nutrition import journey
    from app.nutrition.journey_service import local_today
    wk = journey.week_start(local_today("UTC"))
    db.add(PlanAdjustment(user_id=user.id, week_start=wk, exercise="squat", field="reps", delta=2, from_value=10, to_value=12,
                          rule="ready", reason="test", inputs={}, status="proposed", events=[]))
    db.commit()
    _high_knee(client, h)
    out = review(db, user, PLAN_BODY, "UTC", injury=True)
    by = {i["exercise"]: i for i in out["items"]}
    assert by["squat"]["action"] == "pause"
    st = db.execute(text("SELECT status FROM plan_adjustments WHERE user_id = :u AND exercise = 'squat'"), {"u": user.id}).scalar()
    assert st == "expired"


def test_weekly_api_high_region_pauses_its_exercises(client, db):
    u, h = make_user(created_days_ago=14)
    client.patch("/api/v1/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": 4,   # Build: 3 sets
                                                          "fitness_level": "beginner"}, headers=h)
    client.put("/api/v1/preferences", json={"nutrition_enabled": True, "coaching_style": "guided"}, headers=h)
    _high_knee(client, h)                    # knee: 100·20000/60000 + 50·20000/60000 + 20 = 70 → High
    s = client.get("/api/v1/injury/summary", params={"tz": "UTC"}, headers=h).json()
    assert s["regions"]["knee"]["level"] == "High"
    off = client.post("/api/v1/coach/weekly-review", json={"plan": PLAN_BODY, "tz": "UTC"}, headers=h).json()
    assert off["review"]["outcome"] != "reduce" or "form risk" not in off["review"]["message"]
    db.execute(text("DELETE FROM weekly_reviews WHERE user_id = :u"), {"u": u.id})
    db.execute(text("DELETE FROM plan_adjustments WHERE user_id = :u"), {"u": u.id})
    db.commit()
    on = client.post("/api/v1/coach/weekly-review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    assert on["review"]["outcome"] == "reduce" and "Your knee form risk is High" in on["review"]["message"]
    assert "Pause squat" in on["review"]["message"] and not on["review"].get("adjustment")
