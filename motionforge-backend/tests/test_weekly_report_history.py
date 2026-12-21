"""Weekly report history + the monthly report (app/coach/report_history.py, 2026-12-09): 4-week months from the
account's first full week, past weeks read-only (saved, else rebuilt without writing anything), a monthly summary
with no change, and the baseline lasting until the first full week has ended."""
from datetime import date, datetime, timedelta

from sqlalchemy import func, select

from app.coach import report_service as S
from app.coach.models import PlanAdjustment
from app.coach.weekly_models import WeeklyReview
from app.profiles.models import Profile
from app.users.models import User
from tests.test_weekly_report import TZ, seed, seeded

P = {"tz": TZ}


def _counts(db, uid):
    return (db.scalar(select(func.count()).select_from(WeeklyReview).where(WeeklyReview.user_id == uid)),
            db.scalar(select(func.count()).select_from(PlanAdjustment).where(PlanAdjustment.user_id == uid)))


def _user(db, key):
    return db.execute(select(User).where(User.email == f"weekly-{key}{seed.DOMAIN}")).scalar_one()


def test_index_counts_weeks_in_4_week_months(db):
    c, _ = seeded(db, "e")
    ix = c.get("/coach/weekly-reports", params=P).json()
    weeks = ix["weeks"]
    assert len(weeks) >= 4 and ix["latest"] == weeks[-1]["n"]
    for w in weeks:
        assert w["month"] == (w["n"] - 1) // 4 + 1 and w["week"] == (w["n"] - 1) % 4 + 1
        assert date.fromisoformat(w["start"]).weekday() == 0
    assert ix["months"][0]["n"] == 1 and ix["months"][0]["complete"] is True
    assert weeks[-1]["saved"] is True and weeks[0]["saved"] is False        # only the latest report was opened
    assert ix["first_report_on"] == (date.fromisoformat(weeks[0]["start"]) + timedelta(days=7)).isoformat()


def test_a_past_week_is_rebuilt_read_only_and_writes_nothing(db):
    c, cur = seeded(db, "e")
    u = _user(db, "e")
    ix = c.get("/coach/weekly-reports", params=P).json()
    before, kg = _counts(db, u.id), db.execute(select(Profile.weight_kg).where(Profile.user_id == u.id)).scalar_one()
    old = c.get("/coach/weekly-reports/week", params=P | {"start": ix["weeks"][-2]["start"]}).json()
    assert old["past"] is True and old["rebuilt"] is True and old["decision"] is None
    assert old["suggestion"]["buttons"] == [] and old["week"]["start"] == ix["weeks"][-2]["start"]
    db.expire_all()
    assert _counts(db, u.id) == before
    assert db.execute(select(Profile.weight_kg).where(Profile.user_id == u.id)).scalar_one() == kg
    latest = c.get("/coach/weekly-reports/week", params=P | {"start": ix["weeks"][-1]["start"]}).json()
    assert latest["past"] is False and latest["created_at"] == cur["created_at"]                 # the live, saved report
    assert latest["suggestion"]["buttons"] == ["accept", "keep"]
    assert c.post("/coach/weekly-report/decide", json={"tz": TZ, "action": "accept"}).status_code == 200


def test_a_saved_past_week_is_shown_as_saved(db):
    c, _ = seeded(db, "e")
    u = _user(db, "e")
    ix = c.get("/coach/weekly-reports", params=P).json()
    w = ix["weeks"][-2]
    saved = S.get_or_create(db, u, TZ, today=date.fromisoformat(w["start"]) + timedelta(days=8))   # opened that week
    ix = c.get("/coach/weekly-reports", params=P).json()
    assert next(x for x in ix["weeks"] if x["start"] == w["start"])["saved"] is True
    old = c.get("/coach/weekly-reports/week", params=P | {"start": w["start"]}).json()
    assert old["rebuilt"] is False and old["past"] is True and old["created_at"] == saved["created_at"]


def test_week_outside_the_account_is_404(db):
    c, _ = seeded(db, "e")
    assert c.get("/coach/weekly-reports/week", params=P | {"start": "2020-01-06"}).status_code == 404
    assert c.get("/coach/weekly-reports/month", params=P | {"n": 9}).status_code == 404


def test_monthly_report_sums_up_and_never_changes_anything(db):
    c, _ = seeded(db, "f")
    u = _user(db, "f")
    before = _counts(db, u.id)
    m = c.get("/coach/weekly-reports/month", params=P | {"n": 1}).json()
    assert m["kind"] == "month" and m["complete"] is True and len(m["weeks"]) == 4 and "suggestion" not in m
    assert m["verdict"]["status"] == "ahead" and "a week on average" in m["verdict"]["reason"]   # losing too fast all month
    t = m["totals"]
    assert t["days_planned"] == sum(w["days_planned"] for w in m["weeks"])
    assert t["start_kg"] > t["end_kg"] and t["rate_pct"] < -1.25
    assert "never changes your plan" in m["note"]
    db.expire_all()
    assert _counts(db, u.id) == before


def test_monthly_stamina_is_judged_per_week_like_the_weekly_report(db):
    c, _ = seeded(db, "b")                      # +1 rep a week on the 60-s challenge: about +3 % a week → close
    m = c.get("/coach/weekly-reports/month", params=P | {"n": 1}).json()
    s = m["totals"]["stats"]
    assert s["metric"] == "challenge" and s["this"] > s["prev"] and s["pct"] < 5
    assert m["verdict"]["status"] == "close"


def test_baseline_lasts_until_the_first_full_week_has_ended(db):
    """Created on a Tuesday: Week 1 = the next Monday's week; its report comes the Monday after (not after 7 days)."""
    u = seed.create_login(db, f"weekly-tue{seed.DOMAIN}", "not-a-real-password", datetime(2026, 12, 1, 12, tzinfo=seed.TZ))
    r = S.get_or_create(db, u, TZ, today=date(2026, 12, 9))                  # 8 days later, the first full week not over
    assert r["kind"] == "baseline" and r["first_report_on"] == "2026-12-14"
    r = S.get_or_create(db, u, TZ, today=date(2026, 12, 14))
    assert r["kind"] == "report" and r["week"]["start"] == "2026-12-07"
