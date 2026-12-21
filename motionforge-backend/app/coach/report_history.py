"""Weekly report history + the monthly report (2026-12-09, user's choices).

Weeks are counted in 4-week blocks from the account's first FULL Mon–Sun week (report_service.first_week):
Week 1–4 = Month 1, Week 5–8 = Month 2 … Every completed week can be opened:
  - the latest completed week = the live report (report_service.get_or_create: saved, answerable this week)
  - an older week with a saved report → that saved report, read-only (its week to answer has passed)
  - an older week never opened → rebuilt from the saved workouts / meals / weigh-ins (generate(readonly=True)): its
    verdict and the suggestion it would have made, marked "not answered", never answerable, nothing written
The monthly report sums up the month's weeks (complete after Week 4) — a verdict for the month with the same rules and
the same Close-to-goal bands (weight judged as the average rate per week over the month), Week 1 vs the last week side by
side, and what each weekly suggestion was and how the user answered. NO change: the one-change-a-week rule stays.
"""
from __future__ import annotations

from datetime import date, timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.coach import report as R
from app.coach import report_service as S
from app.coach.weekly_models import WeeklyReview
from app.nutrition import journey
from app.nutrition.journey_service import local_today
from app.users.models import User

WEEKS_PER_MONTH = 4


def _weeks(c: S.Ctx, today: date) -> list[dict]:
    """Every completed week since Week 1: [{n, month, week, start, end}] (oldest first)."""
    fw = S.first_week(c)
    if fw is None:
        return []
    last = journey.week_start(today) - timedelta(days=7)
    out, start, n = [], fw, 1
    while start <= last:
        out.append(dict(n=n, month=(n - 1) // WEEKS_PER_MONTH + 1, week=(n - 1) % WEEKS_PER_MONTH + 1,
                        start=start.isoformat(), end=(start + timedelta(days=6)).isoformat()))
        start, n = start + timedelta(days=7), n + 1
    return out


def _saved(db: Session, user: User, start: date) -> dict | None:
    r = db.get(WeeklyReview, (user.id, start + timedelta(days=7)))      # saved under the Monday it was made
    rep = (r.inputs or {}).get("report") if r else None
    return S._out(r) if rep and rep.get("v") == S.VERSION and rep.get("kind") == "report" else None


def index(db: Session, user: User, tz: str | None, today: date | None = None) -> dict:
    today = today or local_today(tz)
    c = S.Ctx(db, user, tz)
    weeks = _weeks(c, today)
    for w in weeks:
        rep = _saved(db, user, date.fromisoformat(w["start"]))
        w["saved"] = rep is not None
        w["verdict"] = dict(status=rep["verdict"]["status"], label=rep["verdict"]["label"]) if rep else None
        w["decision"] = rep.get("decision") if rep else None
    months = []
    for m in sorted({w["month"] for w in weeks}):
        mw = [w for w in weeks if w["month"] == m]
        months.append(dict(n=m, weeks_done=len(mw), complete=len(mw) == WEEKS_PER_MONTH, start=mw[0]["start"],
                           end=(date.fromisoformat(mw[0]["start"]) + timedelta(days=7 * WEEKS_PER_MONTH - 1)).isoformat()))
    fw = S.first_week(c)
    return dict(weeks=weeks, months=months, latest=weeks[-1]["n"] if weeks else None,
                first_week=fw.isoformat() if fw else None,
                first_report_on=(fw + timedelta(days=7)).isoformat() if fw else None)


def _label(w: dict) -> dict:
    return dict(n=w["n"], month=w["month"], week_in_month=w["week"])


def week(db: Session, user: User, tz: str | None, start: str, today: date | None = None) -> dict:
    today = today or local_today(tz)
    c = S.Ctx(db, user, tz)
    weeks = _weeks(c, today)
    w = next((x for x in weeks if x["start"] == start), None)
    if w is None:
        raise HTTPException(status_code=404, detail="No report for that week (not a completed week of this account)")
    if w["n"] == weeks[-1]["n"]:
        return S.get_or_create(db, user, tz, today) | _label(w) | dict(past=False)
    return _past(db, user, tz, w)


def _past(db: Session, user: User, tz: str | None, w: dict) -> dict:
    d = date.fromisoformat(w["start"])
    rep = _saved(db, user, d)
    if rep is not None:
        return rep | _label(w) | dict(past=True, rebuilt=False)
    rep = S.generate(db, user, tz, today=d + timedelta(days=7), readonly=True)
    db.rollback()                                       # nothing from a rebuild is ever kept
    rep["suggestion"] = rep["suggestion"] | dict(buttons=[])
    return rep | _label(w) | dict(past=True, rebuilt=True, decision=None)


def _sum(reps: list[dict], k: str) -> int:
    return sum((r["totals"].get(k) or 0) for r in reps)


def month(db: Session, user: User, tz: str | None, n: int, today: date | None = None) -> dict:
    today = today or local_today(tz)
    c = S.Ctx(db, user, tz)
    weeks = [w for w in _weeks(c, today) if w["month"] == n]
    if not weeks:
        raise HTTPException(status_code=404, detail="No completed week in that month yet")
    reps = [_saved(db, user, date.fromisoformat(w["start"])) or _past(db, user, tz, w) for w in weeks]
    first, last = reps[0], reps[-1]
    nutrition, targets_on = last["nutrition"], any(r["totals"].get("targets_on") for r in reps)

    # weight: from the week before Week 1 (else Week 1) to the last judged week, as an average rate per week
    judged = [(i, r) for i, r in enumerate(reps) if (r["totals"].get("weigh_ins") or 0) >= R.MIN_WEIGH_INS
              and r["totals"].get("avg_kg") is not None]
    start_kg = end_kg = rate = delta = None
    span = 0
    if judged:
        i0, r0 = judged[0]
        i1, r1 = judged[-1]
        if i0 == 0 and first["totals"].get("prev_avg_kg"):
            start_kg, span = first["totals"]["prev_avg_kg"], i1 + 1
        elif i1 > i0:
            start_kg, span = r0["totals"]["avg_kg"], i1 - i0
        if start_kg:
            end_kg = r1["totals"]["avg_kg"]
            delta = round(end_kg - start_kg, 2)
            rate = round(delta / start_kg * 100 / span, 2)

    # stamina / agility: the first week's starting value → the last week's value
    st = [r["totals"].get("stats") for r in reps if r["totals"].get("stats")]
    stats = None
    if st and st[0]["prev"]:
        total = (st[-1]["this"] - st[0]["prev"]) / st[0]["prev"] * 100
        stats = dict(metric=st[-1]["metric"], label=st[-1]["label"], prev=st[0]["prev"], this=st[-1]["this"],
                     total_pct=round(total), weeks=len(st), pct=round(total / len(st)))    # pct = a week on average

    planned, done = _sum(reps, "planned_reps"), _sum(reps, "done_reps")
    sr = [r["totals"]["sets_reached"] for r in reps if r["totals"].get("sets_reached") is not None]
    inp = R.Inputs(nutrition=nutrition, targets_on=targets_on, n_goal=last.get("n_goal"), w_goal=last.get("workout_goal") or "strength",
                   planned_reps=planned, done_reps=done, adherence=R.pct(done, planned),
                   sets_reached=round(sum(sr) / len(sr)) if sr else None,
                   picked_days=_sum(reps, "picked"), trained_picked_days=_sum(reps, "trained_picked"),
                   days_done=_sum(reps, "days_done"), days_planned=_sum(reps, "days_planned"),
                   burned=_sum(reps, "burned"), planned_burn=_sum(reps, "planned_burn"),
                   burn=R.pct(_sum(reps, "burned"), _sum(reps, "planned_burn")), stats=stats,
                   weigh_ins=_sum(reps, "weigh_ins") if start_kg else 0, avg_kg=end_kg, prev_avg_kg=start_kg,
                   rate_pct=rate, delta_kg=delta, meal_days=_sum(reps, "food_logged"))
    v = R.verdict(inp)
    end_word = {"on_track": "On pace.", "close": "Close to the goal pace, so nothing needs to change.",
                "behind": "Slower than the goal.", "ahead": "Faster than is safe."}
    if start_kg and v["status"] in end_word:
        v["reason"] = (f"Over {span} week{'s' if span != 1 else ''} your average weight went {start_kg:.1f} → {end_kg:.1f} kg "
                       f"({R.kg(delta)} kg, {R.signed(rate)}% a week on average). {end_word[v['status']]}")
    elif stats and v["status"] in end_word and v["reason"].startswith(("Your workouts were done", f"Your {stats['label'].lower()}")):
        v["reason"] = (f"Your {stats['label'].lower()} went {stats['prev']} → {stats['this']} over {stats['weeks']} weeks "
                       f"({stats['total_pct']:+d}%, about {stats['pct']:+d}% a week; the goal is +{R.TREND_UP_PCT}% a week). "
                       f"{end_word[v['status']]}")
    if start_kg:
        v["how"] = [h.replace(" a week).", " a week on average).") if h.startswith("Average weight") else h for h in v["how"]]
    elif v["status"] == "not_enough":
        v["how"] = [h for h in v["how"] if "weigh-in" not in h] + [
            f"Not enough weigh-ins to compare this month: {R.MIN_WEIGH_INS} a week are needed in two different weeks."]

    rows = []
    for w, r in zip(weeks, reps):
        t, s = r["totals"], r["suggestion"]
        rows.append(dict(n=w["n"], week_in_month=w["week"], start=w["start"], end=w["end"],
                         verdict=dict(status=r["verdict"]["status"], label=r["verdict"]["label"]),
                         adherence=t.get("adherence"), days_done=t.get("days_done"), days_planned=t.get("days_planned"),
                         avg_kg=t.get("avg_kg"), weigh_ins=t.get("weigh_ins"), food_on=t.get("food_on"),
                         food_logged=t.get("food_logged"), stats=t.get("stats"),
                         suggestion=dict(title=s["title"], kind=s["kind"],
                                         change=" and ".join(R.change_short(x) for x in (s.get("changes") or [s["change"]]))
                                         if s.get("change") else None),
                         decision=r.get("decision"), rebuilt=bool(r.get("rebuilt"))))
    complete = len(weeks) == WEEKS_PER_MONTH
    return dict(
        v=S.VERSION, kind="month", n=n, complete=complete, weeks_done=len(weeks), weeks_total=WEEKS_PER_MONTH,
        start=weeks[0]["start"], end=weeks[-1]["end"], setup=last["setup"], nutrition=nutrition,
        totals=dict(adherence=inp.adherence, done_reps=done, planned_reps=planned, days_done=inp.days_done,
                    days_planned=inp.days_planned, burn=inp.burn, food_on=_sum(reps, "food_on"),
                    food_logged=inp.meal_days, targets_on=targets_on, weigh_ins=_sum(reps, "weigh_ins"),
                    start_kg=start_kg, end_kg=end_kg, delta_kg=delta, rate_pct=rate, weight_weeks=span or None, stats=stats),
        verdict=dict(status=v["status"], label=S.STATUS_LABEL[v["status"]], reason=v["reason"], how=v["how"]),
        weeks=rows,
        changes=[dict(n=x["n"], change=x["suggestion"]["change"], decision=x["decision"]) for x in rows
                 if x["suggestion"]["change"]],
        note=("The monthly report sums up your weeks. It never changes your plan: the coach suggests at most one change "
              "a week, in the weekly report.") + ("" if complete else f" Month {n} so far: {len(weeks)} of "
                                                                      f"{WEEKS_PER_MONTH} weeks."))
