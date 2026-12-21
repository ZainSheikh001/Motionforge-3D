"""Injury module Part C: alignment rules R1–R7 (backend parts), robustness A1–A5, B3, B6, B7, C1, D1."""
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import text

from app.coach import rules, weekly
from app.injury import catalog as C
from app.injury import tracker
from app.injury.coaching import InjuryContext, gate, paused_days, paused_regions
from scripts.injury_behaviour_sim import run as behaviour_run
from tests.conftest import make_record, make_user
import pytest

# these tests cover the self-directed mode, switched off in the app by EVERYONE_GUIDED (docs/nutrition-modes.md)
pytestmark = pytest.mark.usefixtures("allow_self_mode")

API = "/api/v1"
TZ = {"tz": "UTC"}
READY = dict(exercise="squat", sessions=3, accuracy=90.0, plan_sessions=6, plan_sets_reached=6, full_days=2)
PLAN = rules.Plan(sets=3, reps=8, reps_band=(8, 12))
PLAN_BODY = [{"exercise": "squat", "sets": 3, "reps": 8, "reps_band": [8, 12]},
             {"exercise": "dumbbell_bicep_curl", "sets": 3, "reps": 8, "reps_band": [8, 12]}]


def nut(**kw):
    return rules.Nutrition(**{**dict(meal_days=5, intake_pct=95.0, below_tdee=100, protein_pct=90.0, weight_rate_pct=-0.3, age=30), **kw})


def W(**kw):
    base = dict(level="start", planned=3, done=3, progressing_weeks=2, goal="maintain", weight_flat=False, injury_used=True)
    return weekly.WeeklyInputs(**{**base, **kw})


def checkin(client, h, **body):
    client.post(f"{API}/injury/consent", headers=h)
    return client.post(f"{API}/injury/pain-checkins", json=body, params=TZ, headers=h)


def sessions(client, h, days=(1, 2, 3), reps=None, exercise="squat", view="front"):
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    for d in days:
        client.post(f"{API}/sessions/complete", json=make_record(now - timedelta(days=d), exercise=exercise, reps=reps,
                                                                  camera_view=view), headers=h)


def knee_reps(n=12, ms=2000):
    return [{"rep_number": i + 1, "valid": True, "accuracy_score": 85.0, "duration_ms": 2100, "key_metric": 95.0,
             "side": "body", "errors": [{"key": "knee_valgus", "duration_ms": ms}] if i % 4 != 3 else []} for i in range(n)]


# ── R1 Medium: no increases (both paths), a level up still allowed with the message ─────────────────────
def test_r1_coach_holds_increases_for_a_medium_region():
    d = rules.decide(rules.ExerciseStats(**READY), nut(), PLAN, InjuryContext(medium=["knee"]))
    assert (d.action, d.rule) == ("hold", "form_risk_medium") and "Medium" in d.message
    curl = rules.decide(rules.ExerciseStats(**{**READY, "exercise": "dumbbell_bicep_curl"}), nut(), PLAN, InjuryContext(medium=["knee"]))
    assert curl.rule == "ready" and curl.delta == 2
    cut = rules.decide(rules.ExerciseStats(**{**READY, "accuracy": 50.0}), nut(), PLAN, InjuryContext(medium=["knee"]))
    assert cut.delta == -1                                     # Medium never blocks a reduction


def test_r1_weekly_level_up_keeps_medium_exercises_and_says_so():
    hold = [dict(exercise="squat", exercise_name="squats", region="knee", sets=2, reps=8, from_level="start")]
    d = weekly.decide(W(inj_holds=hold))
    assert d.outcome == "progress" and d.field == "level"
    assert d.message.endswith("Squats stay at 2 × 8 while knee form risk is Medium.")
    assert d.inputs["inj_holds"][0]["from_level"] == "start"
    d = weekly.decide(W(level="strong", best_exercise="squat", best_reps=8, best_exercise_hold="Squats: no increase while your knee form risk is Medium."))
    assert d.outcome == "keep" and "no increase while your knee" in d.message


# ── R2 paused days are not skipped days ──────────────────────────────────────
def test_r2_paused_days_are_left_out_of_the_60_percent_step():
    assert weekly.decide(W(done=1, progressing_weeks=0)).outcome == "simplify"             # 1 of 3
    d = weekly.decide(W(done=1, progressing_weeks=0, inj_paused_days=4))                    # 3 − round(3·4/7) = 1
    assert d.outcome != "simplify"
    high = {date(2026, 11, d): {"knee"} for d in (20, 21, 22, 23)} | {date(2026, 11, 24): {"spine"}}
    assert paused_days(high, date(2026, 11, 18), date(2026, 11, 24), {"knee"}) == 4              # 20, 21, 22, 23


# ── R3 habit XP: pauses never count against it; check-ins earn no XP ───────────
def test_r3_checkins_earn_no_xp_and_a_pause_costs_none(client, db):
    u, h = make_user()
    sessions(client, h)
    q = text("SELECT count(*), coalesce(sum(amount), 0) FROM xp_events WHERE user_id = :u")
    before = db.execute(q, {"u": u.id}).one()
    checkin(client, h, region="knee", feel="High")
    checkin(client, h, region="spine", feel="Low", local_date=(datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat())
    client.post(f"{API}/habits/sync", headers=h)
    db.expire_all()
    assert db.execute(q, {"u": u.id}).one() == before


# ── R5 self-directed: a High joint pauses for every coaching style; a check-in changes nothing ─────────
def test_r5_self_directed_users_get_the_pause_and_the_reset_too(client):
    _, h = make_user()
    client.put(f"{API}/preferences", json={"nutrition_enabled": True, "coaching_style": "self"}, headers=h)
    sessions(client, h, reps=knee_reps())                       # knee 78 → High → paused
    out = client.post(f"{API}/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    sq = next(i for i in out["items"] if i["exercise"] == "squat")
    assert sq["action"] == "pause" and sq["rule"] == "joint_pause"
    checkin(client, h, region="knee", feel="Low")               # resets the knee to 0 (Low) → the pause ends
    out = client.post(f"{API}/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    assert next(i for i in out["items"] if i["exercise"] == "squat")["action"] != "pause"


# ── R6 every selectable exercise is mapped ───────────────────────────────────
def test_r6_every_selectable_exercise_has_regions():
    from app.injury.service import SELECTABLE
    for e in SELECTABLE:
        assert C.EXERCISE_REGIONS.get(e), e


# ── A1 / A2 safety: a joint turning High mid-week pauses at once, never blocked by the week's change ─────
def test_a1_a2_high_mid_week_pauses_at_once_for_a_weekly_user(client, db):
    u, h = make_user(created_days_ago=14)
    client.patch(f"{API}/profile/me/preferences", json={"workout_goal": "strength", "days_per_week": 4, "fitness_level": "beginner"}, headers=h)
    client.put(f"{API}/preferences", json={"nutrition_enabled": True, "coaching_style": "guided"}, headers=h)
    wr = client.post(f"{API}/coach/weekly-review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    adj = wr["review"]["adjustment"]                            # this week's one change (a level down: no sessions yet)
    assert adj is not None
    assert client.post(f"{API}/coach/adjustments/{adj['id']}/approve", json={"tz": "UTC"}, headers=h).status_code == 200
    sessions(client, h, days=(0.1, 0.2, 0.3), reps=knee_reps())  # knee turns High mid-week (78)
    out = client.post(f"{API}/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    sq = next(i for i in out["items"] if i["exercise"] == "squat")
    assert sq["action"] == "pause" and sq["rule"] == "joint_pause"
    assert client.get(f"{API}/injury/summary", params=TZ, headers=h).json()["paused"]["knee"]["rule"] == "score_high"


# ── A3 a skipped Start check-in = the score level; a check-in is stored but never sets a level ──────────
def test_a3_a_same_level_check_in_is_stored_and_keeps_the_score(client):
    _, h = make_user()
    sessions(client, h)
    before = client.get(f"{API}/injury/summary", params=TZ, headers=h).json()
    assert "pain_data" not in before
    r = checkin(client, h, region="knee", feel=before["regions"]["knee"]["level"])     # the same level: no change
    assert r.status_code == 201 and r.json()["feel"] == before["regions"]["knee"]["level"]
    after = client.get(f"{API}/injury/summary", params=TZ, headers=h).json()
    assert after["regions"]["knee"]["score"] == before["regions"]["knee"]["score"] and after["regions"]["knee"]["reset"] is None


# ── A4 the pause comes from the score and ends with it ───────────────────────
def test_a4_a_high_score_pauses_and_the_pause_ends_14_days_after_the_last_counted_session():
    regions = {"knee": {"level": "High", "score": 72.0, "last_counted": "2026-11-20T10:00:00Z"},
               "spine": {"level": "Medium", "score": 40.0}, "shoulder": {"level": "Low", "score": 5.0}}
    p = paused_regions(regions, date(2026, 11, 26), "UTC")
    assert list(p) == ["knee"] and p["knee"]["rule"] == "score_high" and p["knee"]["ends"] == "2026-12-04"
    assert p["knee"]["professional"] is False
    d = rules.decide(rules.ExerciseStats(**READY), nut(), PLAN, InjuryContext(paused=p))
    assert d.action == "pause" and "form risk is High" in d.message
    regions["knee"]["level"] = "Medium"                          # the score dropped below High → no pause
    assert paused_regions(regions, date(2026, 11, 26), "UTC") == {}


# ── A5 region "other": stored, never a pause ───────────────────────────────
def test_a5_other_is_stored_but_pauses_nothing(client):
    _, h = make_user()
    sessions(client, h)
    assert checkin(client, h, region="other", score=6, exercise="plank").status_code == 422
    assert checkin(client, h, region="other", score=6, exercise="dumbbell_bicep_curl").status_code == 201
    s = client.get(f"{API}/injury/summary", params=TZ, headers=h).json()
    assert s["paused"] == {}
    out = client.post(f"{API}/coach/review", json={"plan": PLAN_BODY, "tz": "UTC", "injury": True}, headers=h).json()
    assert all(i["action"] != "pause" for i in out["items"])


# ── B3 camera view, B6 first session ─────────────────────────────────────────
def test_b3_side_view_squats_leave_the_knee_not_checked(client):
    _, h = make_user()
    sessions(client, h, view="side", reps=knee_reps())
    k = client.get(f"{API}/injury/summary", params=TZ, headers=h).json()["regions"]["knee"]
    assert k["level"] is None and k["not_checked"] == {"sessions": 3, "views": ["front"], "all": True}
    assert tracker.checked({"exercise_type": "squat", "camera_view": "front"}, "knee")
    assert tracker.checked({"exercise_type": "squat", "camera_view": None}, "knee")             # unknown view: counted


def test_b6_first_session_summary(client):
    _, h = make_user()
    sessions(client, h, days=(1,), reps=knee_reps())
    s = client.get(f"{API}/injury/summary", params=TZ, headers=h).json()
    assert s["status"] == "not_enough_data" and s["latest_session"]["region"] == "knee"
    assert s["latest_session"]["level"] == "High" and s["latest_session"]["top_error"]["key"] == "knee_valgus"


# ── B7 behaviour on simulated sessions ───────────────────────────────────────
def test_b7_rising_errors_raise_the_score_and_clean_sessions_bring_it_down():
    rows = behaviour_run()
    scores = [r["knee"] for r in rows]
    ramp = scores[1:20]                                         # days 2–20: errors grow, then the worst is held
    assert all(b >= a for a, b in zip(ramp, ramp[1:]))
    clean = scores[19:]                                         # day 20 on: clean sessions
    assert all(b <= a for a, b in zip(clean, clean[1:]))
    levels = [r["level"] for r in rows]
    first = lambda lv, after=0: next(i + 1 for i, x in enumerate(levels) if x == lv and i + 1 > after)   # noqa: E731
    assert first("Medium") == 7 and first("High") == 13                                 # the expected points (report table)
    assert first("Medium", after=20) == 24 and first("Low", after=20) == 28 and scores[-1] == 0


# ── C1 one gate for both paths ───────────────────────────────────────────────
def test_c1_both_coach_paths_use_the_same_gate():
    pause = {"knee": {"rule": "score_high", "score": 72.0, "ends": "2026-12-13", "advice": None, "professional": False}}
    for ctx, rule in [(InjuryContext(paused=pause), "joint_pause"), (InjuryContext(high=["knee"]), "form_risk_high"),
                      (InjuryContext(medium=["knee"]), "form_risk_medium"), (InjuryContext(recovering=["knee"]), "form_risk_recovery")]:
        coach = rules.decide(rules.ExerciseStats(**READY), nut(), PLAN, ctx)
        g = gate(ctx, "squat", increase=True)
        assert coach.rule == g["rule"] == rule
    assert gate(InjuryContext(), "squat", increase=True) is None


# ── D1 consent + retention ───────────────────────────────────────────────────
def test_d1_consent_first_export_and_retention(client, db):
    u, h = make_user()
    r = client.post(f"{API}/injury/pain-checkins", json={"region": "knee", "feel": "Low"}, params=TZ, headers=h)
    assert r.status_code == 409 and "consent" in r.json()["detail"]
    assert client.get(f"{API}/injury/consent", headers=h).json()["given"] is False
    c = client.post(f"{API}/injury/consent", headers=h).json()
    assert c["given"] is True and c["retention_days"] == 365
    old = (datetime.now(timezone.utc).date() - timedelta(days=400))
    db.execute(text("INSERT INTO pain_checkins (user_id, local_date, region, score) VALUES (:u, :d, 'knee', 3)"), {"u": u.id, "d": old})
    db.commit()
    assert checkin(client, h, region="knee", score=1).status_code == 201         # saving purges > 12 months
    assert db.execute(text("SELECT count(*) FROM pain_checkins WHERE user_id = :u AND local_date = :d"), {"u": u.id, "d": old}).scalar() == 0
    d = client.get(f"{API}/users/me/export", headers=h).json()
    assert d["injury_consent"]["version"] == 1 and len(d["pain_checkins"]) == 1


def test_d1_daily_purge_covers_users_who_stopped_checking_in(client, db):
    """Once a day (startup / first check-in of the day) the 12-month purge runs for EVERYONE, not only the saver."""
    from app.injury import service as S
    idle, _ = make_user()                                          # never checks in again
    active, h = make_user()
    client.post(f"{API}/injury/consent", headers=h)
    today = datetime.now(timezone.utc).date()
    old, recent = today - timedelta(days=400), today - timedelta(days=300)
    for d in (old, recent):
        db.execute(text("INSERT INTO pain_checkins (user_id, local_date, region, score) VALUES (:u, :d, 'knee', 3)"), {"u": idle.id, "d": d})
    db.commit()
    S._purged_on = None                                            # a new day for this process
    assert checkin(client, h, region="knee", score=1).status_code == 201
    left = db.execute(text("SELECT local_date FROM pain_checkins WHERE user_id = :u"), {"u": idle.id}).scalars().all()
    assert left == [recent]                                        # > 12 months gone, 300 days kept
    assert S._purged_on == today and S.purge_daily(db, today) is None   # at most once a day
