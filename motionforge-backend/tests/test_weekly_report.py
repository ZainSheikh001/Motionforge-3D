"""The deep weekly report end to end: the 10 seed accounts (scripts/seed_weekly_report.py, the SAME data through the
same API) on the throwaway test database, each against its expected result; plus saving, answering and limits."""
import importlib.util
import sys
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from app.auth.service import create_access_token
from app.main import app

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("seed_weekly_report", ROOT / "scripts" / "seed_weekly_report.py")
seed = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = seed               # dataclasses look their module up
_spec.loader.exec_module(seed)
CASES = {c.key: c for c in seed.cases()}
TZ = "Asia/Karachi"


def seeded(db, key):
    """One seed account with its data; returns (api client, its weekly report)."""
    k = CASES[key]
    created = datetime.now(seed.TZ) - timedelta(days=k.created_days_ago)
    u = seed.create_login(db, f"weekly-{k.key}{seed.DOMAIN}", "not-a-real-password", created)
    c = TestClient(app, base_url="http://testserver/api/v1")
    c.headers["Authorization"] = f"Bearer {create_access_token({'sub': str(u.id)})}"
    fl = c.get("/nutrition/foods").json()
    foods = {f["id"]: f for f in (fl["foods"] if isinstance(fl, dict) else fl)}
    s = seed.Seeder(c, k, datetime.now(seed.TZ).date(), foods)
    s.setup()
    kcal = s.target_kcal() if k.nutrition else None
    if k.created_days_ago <= 7:
        s.week_one(kcal, created.date())
    else:
        s.workouts()
        if k.nutrition:
            s.food_and_weights(kcal)
    r = c.post("/coach/weekly-report", json={"tz": TZ})
    assert r.status_code == 200, r.text
    return c, r.json()


def test_a_close_food_tip_names_tue_thu_sat(db):
    _, r = seeded(db, "a")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "close"                    # −0.16 %: close, the food tip still shows
    assert s["rule"] == 3 and s["kind"] == "tip" and s["change"] is None and s["buttons"] == ["got_it"]
    assert "Tue, Thu and Sat" in s["text"]
    assert r["totals"]["food_logged"] == 6 and r["totals"]["food_on"] == 3


def test_b_workout_only_stamina_close_to_goal_keeps_the_plan(db):
    """+3 % on the 60-s challenge (goal +5 %): Close to goal, so nothing changes (user's rule 2026-12-09)."""
    _, r = seeded(db, "b")
    s = r["suggestion"]
    assert r["nutrition"] is False and r["verdict"]["status"] == "close" and r["verdict"]["label"] == "Close to goal"
    assert r["totals"]["stats"]["metric"] == "challenge" and r["totals"]["stats"]["prev"] == 34 and r["totals"]["stats"]["this"] == 35
    assert s["kind"] == "tip" and s["change"] is None and s["buttons"] == ["got_it"]


def test_c_health_check_no_increase_and_doctor_line(db):
    _, r = seeded(db, "c")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "behind"                     # far behind (−0.04 %): would be +1 set
    assert s["rule"] == 1 and s["kind"] == "tip" and s["change"] is None and s["buttons"] == ["got_it"]
    assert "Check with your doctor before training harder." in s["tips"]


def test_d_week_one_baseline(db):
    _, r = seeded(db, "d")
    assert r["kind"] == "baseline" and r["title"] == "Week 1 · building your baseline"
    assert r["verdict"] is None and r["suggestion"] is None
    assert r["weigh_ins"] == {"done": 1, "needed": 3} and r["meal_days"]["needed"] == 4 and r["workouts"] >= 1


def test_e_far_behind_adds_a_set_and_shows_the_calorie_floor(db):
    """Far behind on Lose weight + Build Muscle: +1 set AND −100 kcal (user's rule 2026-12-09) — but a lose target is
    already TDEE − 500 = the safety floor, so the calorie side is shown as a line (target stays), not changed."""
    _, r = seeded(db, "e")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "behind" and r["totals"]["adherence"] >= 80
    assert s["rule"] == 4 and s["kind"] == "change" and s["change"]["field"] == "sets" and s["change"]["delta"] == 1
    assert [(c["field"], c["delta"]) for c in s["changes"]] == [("sets", 1)]
    assert s["tips"][0].startswith("Your calorie target stays at 2,174 kcal") and s["tips"][1:] == ["activity_level", "log_everything"]
    assert r["week_n"] > 1 and r["transition"]["last"].startswith(f"Last week (Week {r['week_n'] - 1}): ")


def test_f_losing_too_fast_eats_more(db):
    _, r = seeded(db, "f")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "ahead"
    assert s["rule"] == 5 and s["change"]["field"] == "kcal" and s["change"]["delta"] in (100, 150)
    assert s["buttons"] == ["accept", "keep"]


def test_g_low_adherence_never_adds(db):
    _, r = seeded(db, "g")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "behind"
    assert s["change"] is None or s["change"]["delta"] < 0              # keep or fewer sets, never more
    assert "Tue and Fri" in r["transition"]["cause"]


def test_g_is_rule_2(db):
    _, r = seeded(db, "g")
    assert r["suggestion"]["rule"] == 2 and r["suggestion"]["outcome"] == "adherence"
    assert r["totals"]["days_done"] == 2 and r["totals"]["days_planned"] == 4
    assert "2 of 4 training days done (a day counts from 50% of its planned reps)." in r["verdict"]["how"]


def test_h_knee_high_calories_only_and_paused_days(db):
    _, r = seeded(db, "h")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "behind"
    assert s["change"]["field"] == "kcal" and s["change"]["delta"] == 100     # +0.04 %: far behind, but it went up
    paused = [d for d in r["days"] if d["joint_text"] and "Paused · knee High" in d["joint_text"]]
    assert paused and all(any(p["exercise"] == "squat" and p["status"] == "paused" for p in d["plan"]) for d in paused)


def test_i_extra_workout_on_a_rest_day(db):
    _, r = seeded(db, "i")
    wed = next(d for d in r["days"] if d["weekday"] == "Wed")
    assert wed["kind"] == "rest" and wed["status"] == "extra" and wed["extra"] and "Squat 12 reps" in wed["extra_text"]
    assert r["totals"]["adherence"] == 100 and r["totals"]["picked"] == 2          # Sat + Sun only, never > 100 %
    assert r["totals"]["burned"] > sum(d["burned"] for d in r["days"] if d["weekday"] in ("Sat", "Sun"))


def test_j_not_enough_weigh_ins(db):
    _, r = seeded(db, "j")
    s = r["suggestion"]
    assert r["verdict"]["status"] == "not_enough" and r["verdict"]["reason"] == "Not enough weigh-ins to judge."
    assert s["change"] is None


# ── saving and answering ─────────────────────────────────────────────────────────────────────────────────────
def test_report_is_saved_once_and_accept_updates_the_plan(db):
    c, r = seeded(db, "e")
    assert c.post("/coach/weekly-report", json={"tz": TZ}).json()["created_at"] == r["created_at"]   # saved, not redone
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "got_it"}).status_code == 409
    a = c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"})
    assert a.status_code == 200, a.text
    assert a.json()["decision"] == "accepted" and a.json()["state"]["deltas"]["_all"]["sets"] == 1
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "keep"}).status_code == 409
    assert c.get("/coach/adjustments").json()["deltas"]["_all"]["sets"] == 1


def test_far_behind_gain_accepts_calories_and_a_set_in_one_answer(db):
    """H's case without the knee: gain + Build Muscle, far behind → +100 kcal AND +1 set, both applied by one Accept."""
    k = CASES["h"]
    CASES["h2"] = seed.Case(**{**k.__dict__, "key": "h2", "knee_faults": False})
    try:
        c, r = seeded(db, "h2")
    finally:
        CASES.pop("h2")
    s = r["suggestion"]
    assert [(x["field"], x["delta"]) for x in s["changes"]] == [("kcal", 100), ("sets", 1)]
    a = c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"}).json()
    assert [x["status"] for x in a["adjustments"]] == ["approved", "approved"]
    assert c.get("/coach/adjustments").json()["deltas"]["_all"]["sets"] == 1
    assert c.get("/nutrition/targets", params={"tz": TZ}).json()["targets"]["kcal"] == s["changes"][0]["to_value"]


def test_accepting_a_calorie_change_sets_the_target_and_keep_declines(db):
    c, r = seeded(db, "f")
    to = r["suggestion"]["change"]["to_value"]
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"}).status_code == 200
    assert c.get("/nutrition/targets", params={"tz": TZ}).json()["targets"]["kcal"] == to
    c2, r2 = seeded(db, "h")                    # B is Close to goal now (no change to keep): H's +100 kcal
    k = c2.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "keep"}).json()
    assert k["decision"] == "kept" and k["adjustment"]["status"] == "rejected"
    assert c2.get("/nutrition/targets", params={"tz": TZ}).json()["targets"]["kcal"] == r2["suggestion"]["change"]["from_value"]


def test_got_it_on_a_tip(db):
    c, _ = seeded(db, "a")
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"}).status_code == 409
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "got_it"}).json()["decision"] == "got_it"


def test_workout_days_are_never_changed(db):
    c, _ = seeded(db, "e")
    before = c.get("/profile/me").json()
    c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"})
    after = c.get("/profile/me").json()
    assert after["days_per_week"] == before["days_per_week"]
    assert (after.get("workout_plan") or {}).get("training_days") == (before.get("workout_plan") or {}).get("training_days")


def test_weekly_average_updates_the_profile_weight(db):
    c, _ = seeded(db, "f")                      # last week 79.4 / 79.3 / 79.2 → 79.3
    assert float(c.get("/profile/me").json()["weight_kg"]) == 79.3
    t = c.get("/nutrition/targets", params={"tz": TZ}).json()
    assert t["weight_kg"] == 79.3 and t["weight_source"] == "weekly_average"


def test_migration_026_rolls_back_and_forward():
    """026 widens only (old values stay valid); its rollback restores the 021 rules. Run in a transaction, undone."""
    import psycopg2
    from tests.conftest import DB_URL
    down = (ROOT / "migrations" / "rollback" / "026_weekly_report_down.sql").read_text(encoding="utf-8")
    down = down.replace("BEGIN;", "").replace("COMMIT;", "")
    up = (ROOT / "migrations" / "026_weekly_report.sql").read_text(encoding="utf-8")
    conn = psycopg2.connect(DB_URL)
    try:
        cur = conn.cursor()

        def check(name):
            cur.execute("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = %s", (name,))
            return cur.fetchone()[0]
        assert "150" in check("plan_adjustments_bounds_chk") and "on_track" in check("weekly_reviews_outcome_check")
        cur.execute(down)
        assert "150" not in check("plan_adjustments_bounds_chk") and "on_track" not in check("weekly_reviews_outcome_check")
        assert "'keep'" in check("weekly_reviews_outcome_check")
        cur.execute(up)
        assert "150" in check("plan_adjustments_bounds_chk") and "'keep'" in check("weekly_reviews_outcome_check")
    finally:
        conn.rollback()
        conn.close()
