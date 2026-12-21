"""The deep weekly report (2026-12-09) — gathers the facts of the user's last completed Mon–Sun (their timezone) for
the pure rules in app/coach/report.py, saves the report ONCE per week (weekly_reviews, key = this week's Monday, the
week the suggestion applies to) with at most ONE proposed change (plan_adjustments, rule weekly_<outcome>), and records
the user's answer (Accept → the change is applied at once; Keep my plan → declined; Got it → read).

For EVERY user (Workout only too; no 409). Until the account's first full Mon–Sun week has ended: "Week 1 — building your baseline" (live,
not saved). Each day is judged against THAT day's plan: the user's workout days, the rotation, the plan sets the user
was given that day (else the plan week's volume with the approved Coach changes in force that day), Joint Health that
morning (Medium → the lighter load rule, High → paused). Never touches the engine, scoring, XP or the formulas."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.analytics import calories
from app.coach import levels as L
from app.coach import plan_mirror as P
from app.coach import report as R
from app.coach.models import PlanAdjustment
from app.coach.weekly_models import WeeklyReview
from app.nutrition import journey
from app.nutrition.journey_service import local_today, record_targets, target_history, target_on, targets_for, weekly_weight
from app.nutrition.models import HealthScreening, NutritionProfile, WeightLog
from app.nutrition.service import days as meal_days
from app.preferences.models import UserPreferences
from app.profiles.models import Profile
from app.sessions.models import WorkoutSession
from app.timeutil import as_utc, iso, utcnow
from app.users.models import User

VERSION = 2
FREE_SOURCES = ("challenge", "custom")      # free workouts: burn yes, plan adherence no
REGION_LABEL = {"knee": "knee", "spine": "back", "shoulder": "shoulder"}
LEVEL_RANK = {"Low": 0, "Medium": 1, "High": 2}
MEDIUM_REPS_CUT, MIN_REPS = 2, 5            # = constants.js INJURY_LOAD (the lighter load rule)
STATUS_LABEL = {"behind": "Behind", "close": "Close to goal", "on_track": "On track", "ahead": "Ahead (too fast)", "not_enough": "Not enough data"}
MEANING = {
    "behind": "You're moving toward your goal more slowly than planned. One small change is enough: the coach never "
              "changes more than one thing a week.",
    "on_track": "What you did last week is working. Keep the same plan.",
    "close": "You're near your goal pace. Small gaps like this even out week to week, so the coach only changes your plan "
             "when the gap is bigger.",
    "ahead": "You're moving faster than is safe or sustainable. Slowing down a little protects your muscle and energy.",
    "not_enough": "The coach needs a little more data before it judges your progress.",
}


def _tz(tz: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(tz or "UTC")
    except Exception:
        raise HTTPException(status_code=422, detail=f"unknown timezone {tz!r}")


def _local(dt: datetime, tz: str | None) -> date:
    try:
        return as_utc(dt).astimezone(ZoneInfo(tz or "UTC")).date()
    except Exception:
        return as_utc(dt).date()


def _day_start(d: date, tz: ZoneInfo) -> datetime:
    return datetime.combine(d, time.min, tzinfo=tz).astimezone(timezone.utc)


def _sessions(db: Session, user: User, start: date, end: date) -> dict[date, list[WorkoutSession]]:
    lo = datetime.combine(start - timedelta(days=1), time.min, tzinfo=timezone.utc)
    hi = datetime.combine(end + timedelta(days=2), time.min, tzinfo=timezone.utc)
    rows = db.execute(select(WorkoutSession).where(WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
                                                   WorkoutSession.started_at >= lo, WorkoutSession.started_at < hi)
                      .order_by(WorkoutSession.started_at)).scalars().all()
    by = defaultdict(list)
    for s in rows:
        d = _local(s.started_at, s.timezone)
        if start <= d <= end:
            by[d].append(s)
    return by


def _deltas_on(rows: list[PlanAdjustment], at: datetime) -> dict[str, dict[str, int]]:
    """Approved sets / reps changes in force at `at` (approved before it, not undone before it)."""
    out = defaultdict(lambda: dict(sets=0, reps=0))
    for r in rows:
        if r.field not in ("sets", "reps") or r.decided_at is None or as_utc(r.decided_at) > at:
            continue
        if r.status == "approved" or (r.status == "undone" and r.undone_at and as_utc(r.undone_at) > at):
            out[r.exercise][r.field] += r.delta
    return out


def _joint_levels(db: Session, user: User, tz: ZoneInfo, days: list[date]) -> dict[date, dict[str, str]]:
    """Joint Health on the morning of each day: {region: Low | Medium | High} (the plan the app showed that day)."""
    from app.injury import service as inj
    if not days:
        return {}
    end = _day_start(max(days) + timedelta(days=1), tz)
    details = inj._recent_details(db, user, end, days=(max(days) - min(days)).days + 16)
    history, resets = inj._history(db, user), inj._resets(db, user, end, days=(max(days) - min(days)).days + 16)
    out = {}
    for d in days:
        s = inj._summary_from(details, history, tz, _day_start(d, tz), resets)
        out[d] = {r: s["regions"][r]["level"] for r in s["regions"] if r in REGION_LABEL}
    return out


def _joints_now(db: Session, user: User, tz: ZoneInfo) -> dict[str, str]:
    from app.injury import service as inj
    s = inj.summary(db, user, tz)
    return {r: s["regions"][r]["level"] for r in s["regions"] if r in REGION_LABEL}


def _worst(exercise: str, levels: dict[str, str]) -> tuple[str | None, str]:
    from app.injury import catalog as C
    best, lvl = None, "Low"
    for r in C.EXERCISE_REGIONS.get(exercise, []):
        lv = levels.get(r, "Low")
        if LEVEL_RANK.get(lv, 0) > LEVEL_RANK[lvl]:
            best, lvl = r, lv
    return best, lvl


class Ctx:
    """Everything about the user the days need (loaded once)."""

    def __init__(self, db: Session, user: User, tz: str | None):
        self.db, self.user, self.tz_name, self.tz = db, user, tz, _tz(tz)
        self.prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
        self.prefs = db.get(UserPreferences, user.id)
        self.nutrition = bool(self.prefs and self.prefs.nutrition_enabled)
        self.mode = (self.prof.preferred_mode if self.prof else None) or "gym"
        self.goal = (self.prof.workout_goal if self.prof else None) or "strength"
        self.level = (self.prof.fitness_level if self.prof else None) or "intermediate"
        self.days = P.training_days(self.prof.workout_plan if self.prof else None, self.prof.days_per_week if self.prof else 4)
        from app.preferences.service import effective_style
        self.levels_active = bool(self.nutrition and effective_style(self.prefs) == "guided")
        self.week_level = L.effective(self.prefs.level if self.prefs else None,
                                      self.prof.days_per_week if self.prof else None)[0] if self.levels_active else None
        self.adjustments = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id)).scalars().all()
        self.weight = calories.profile_weight(db, user)
        self.created = _local(user.created_at, tz) if user.created_at else None


def build_week(c: Ctx, start: date) -> dict:
    """The 7 days from `start` (a Monday) against each day's plan, and the week's totals."""
    db, user = c.db, c.user
    end = start + timedelta(days=6)
    dates = [start + timedelta(days=k) for k in range(7)]
    sessions = _sessions(db, user, start, end)
    plan_weeks = [s.plan_week for d in dates for s in sessions.get(d, []) if s.plan_week and s.source not in FREE_SOURCES]
    joints = _joint_levels(db, user, c.tz, dates)
    weights = {r.local_date: float(r.kg) for r in db.execute(select(WeightLog).where(
        WeightLog.user_id == user.id, WeightLog.local_date >= start, WeightLog.local_date <= end)).scalars()}
    food = {date.fromisoformat(x["date"]): x["totals"]["kcal"] for x in meal_days(db, user, start, end)["days"]} if c.nutrition else {}
    t_now = targets_for(db, user) if c.nutrition else {}
    hist = target_history(db, user) if c.nutrition else []
    targets_on = bool(c.nutrition and t_now.get("ready") and not t_now.get("hide_calories"))

    out_days, planned_reps, done_reps, plan_sets, sets_reached = [], 0, 0, 0, 0
    burned = planned_burn = 0
    picked = trained_picked = days_done = days_planned = 0
    missed, short = [], []
    on_days, over_days, under_days, logged = [], [], [], 0
    for d in dates:
        wd = P.WEEKDAY_SHORT[P.app_day(d)]
        day_sessions = sessions.get(d, [])
        before = c.created is not None and d < c.created
        plan = P.day_plan(c.mode, c.goal, c.days, d)
        at = _day_start(d, c.tz)
        deltas = _deltas_on(c.adjustments, at)
        lv = joints.get(d, {})
        rows, joint_bits = [], {}
        day_planned = day_done = day_planned_burn = 0
        by_ex_plan = defaultdict(int)
        for s in day_sessions:
            if s.source not in FREE_SOURCES:
                by_ex_plan[s.exercise_type] += int(s.reps_valid or 0)
        if plan and not before:
            picked += 1
            for ex in plan[1]:
                given = next((s.target for s in day_sessions if s.exercise_type == ex and s.source == "plan"
                              and isinstance(s.target, dict) and s.target.get("sets") and s.target.get("reps")), None)
                if given:
                    sets, reps = int(given["sets"]), int(given["reps"])
                else:
                    v = P.volume(c.mode, c.level, max(set(plan_weeks), key=plan_weeks.count) if plan_weeks else 1)
                    sets, reps = v["sets"], v["reps"]
                    if c.week_level:
                        sets = L.sets_for(c.week_level, sets)
                    dl = {k: deltas.get(ex, {}).get(k, 0) + deltas.get("_all", {}).get(k, 0) for k in ("sets", "reps")}
                    sets = min(max(sets + dl["sets"], R.SETS_RANGE[0]), max(R.SETS_RANGE[1], sets))
                    reps = max(1, reps + dl["reps"])
                region, level = _worst(ex, lv)
                status = "planned"
                if level == "High":
                    status = "paused"
                elif level == "Medium":
                    status = "lighter"
                    if not given:
                        reps = max(MIN_REPS, reps - MEDIUM_REPS_CUT)
                if region and level in ("Medium", "High"):
                    joint_bits[region] = level
                done = by_ex_plan.get(ex, 0)
                row = dict(exercise=ex, name=P.NAMES.get(ex, ex), sets=sets, reps=reps, status=status,
                           region=REGION_LABEL.get(region) if region else None, joint_level=level if region else None,
                           done=done)
                if status != "paused":
                    target = sets * reps
                    row["planned"] = target
                    day_planned += target
                    day_done += min(done, target)
                    day_planned_burn += calories.session_kcal_whole(ex, target, target * 3, c.weight) or 0
                rows.append(row)
            for s in day_sessions:
                if s.source == "plan" and s.exercise_type in plan[1]:
                    plan_sets += 1
                    sets_reached += 1 if s.target_reached else 0
        day_burn = sum(calories.session_kcal_whole(s.exercise_type or "", s.reps_valid, s.active_seconds or 0, c.weight) or 0
                       for s in day_sessions)
        free = [s for s in day_sessions if s.source in FREE_SOURCES or not plan]
        extra = bool(day_sessions) and (not plan or before)
        if before:
            kind, status = "before_account", "before_account"
        elif not plan:
            kind, status = "rest", "extra" if extra else "rest"
        else:
            kind = "training"
            all_paused = rows and all(r["status"] == "paused" for r in rows)
            if all_paused:
                status = "paused"
            elif day_done >= day_planned and day_planned:
                status = "done"
            elif day_done > 0:
                status = "partial"
            else:
                status = "missed"
            if day_done > 0 or all_paused:
                trained_picked += 1 if day_done > 0 else 0
            if day_planned > 0:
                days_planned += 1
                days_done += 1 if day_done >= R.DAY_DONE_SHARE * day_planned else 0
            if status == "missed":
                missed.append(wd)
            elif status == "partial":
                short.append(wd)
        if not before:
            planned_reps += day_planned
            done_reps += day_done
            burned += day_burn
            planned_burn += day_planned_burn
        tgt = (target_on(hist, d) if hist else None) or ((t_now.get("targets") or {}).get("kcal") if targets_on else None)
        eaten = food.get(d)
        fs = R.food_status(eaten, tgt) if targets_on and not before else None
        if fs and fs != "not_logged":
            logged += 1
            {"on": on_days, "over": over_days, "under": under_days}[fs].append(wd)
        extra_text = None
        if free:
            ex_reps = defaultdict(int)
            for s in free:
                ex_reps[P.NAMES.get(s.exercise_type, s.exercise_type)] += int(s.reps_valid or 0)
            extra_text = ", ".join(f"{n} {r} reps" for n, r in ex_reps.items())
        out_days.append(dict(
            date=d.isoformat(), weekday=wd, kind=kind, status=status, day_name=plan[0] if plan else None,
            plan=rows, planned_reps=day_planned, done_reps=day_done,
            adherence=R.pct(day_done, day_planned), joint_text=" · ".join(
                f"{'Paused' if lvl == 'High' else 'Lighter'} · {REGION_LABEL[r]} {lvl}" for r, lvl in joint_bits.items()) or None,
            extra=extra, extra_text=extra_text, burned=round(day_burn), planned_burn=round(day_planned_burn),
            eaten=round(eaten) if eaten is not None else None, target=tgt if targets_on else None, food=fs,
            weight=weights.get(d)))

    wts = list(weights.values())
    return dict(start=start.isoformat(), end=end.isoformat(), days=out_days, planned_reps=planned_reps, done_reps=done_reps,
                adherence=R.pct(done_reps, planned_reps), burned=round(burned), planned_burn=round(planned_burn),
                burn=R.pct(burned, planned_burn), sets_reached=R.pct(sets_reached, plan_sets), picked=picked,
                trained_picked=trained_picked, days_done=days_done, days_planned=days_planned, missed=missed, short=short, weigh_ins=len(wts),
                avg_kg=round(sum(wts) / len(wts), 2) if wts else None, meal_days=logged, on_days=on_days,
                over_days=over_days, under_days=under_days, targets_on=targets_on, t_now=t_now, sessions=sessions)


def _stats(c: Ctx, this: dict, prev: dict) -> dict | None:
    """Athlete stats trend: the best 60-s challenge (valid reps), else the mean reps / min of Athlete sessions."""
    def best_challenge(w):
        v = [int(s.reps_valid or 0) for ss in w["sessions"].values() for s in ss if s.source == "challenge"]
        return max(v) if v else None

    def rpm(w):
        v = [float((s.athlete_metrics or {}).get("reps_per_min")) for ss in w["sessions"].values() for s in ss
             if s.mode == "athlete" and (s.athlete_metrics or {}).get("reps_per_min") is not None]
        return round(sum(v) / len(v), 1) if v else None

    a, b = best_challenge(this), best_challenge(prev)
    if a is not None and b:
        return dict(metric="challenge", label="60-s challenge", this=a, prev=b, pct=round((a - b) / b * 100))
    a, b = rpm(this), rpm(prev)
    if a is not None and b:
        return dict(metric="reps_per_min", label="Reps per minute", this=a, prev=b, pct=round((a - b) / b * 100))
    return None


def _health_check(db: Session, user: User) -> bool:
    s = db.get(HealthScreening, user.id)
    return bool(s and (s.symptoms or s.known_disease))


def _sets_now(this: dict) -> int | None:
    sets = [r["sets"] for d in this["days"] for r in d["plan"] if r["status"] != "paused"]
    return max(set(sets), key=sets.count) if sets else None


def _prev_report(db: Session, user: User, ws: date) -> dict | None:
    r = db.get(WeeklyReview, (user.id, ws - timedelta(days=7)))
    rep = (r.inputs or {}).get("report") if r else None
    if not rep or rep.get("kind") != "report":
        return None
    ids = [x.get("id") for x in (rep.get("adjustments") or [rep.get("adjustment") or {}]) if x.get("id")]
    approved = any((a := db.get(PlanAdjustment, i)) is not None and a.status == "approved" for i in ids)
    decision = "accepted" if approved else rep.get("decision")
    sug = rep.get("suggestion") or {}
    return dict(change=sug.get("change"), changes=sug.get("changes"), decision=decision,
                adherence=(rep.get("totals") or {}).get("adherence"))


def setup_line(c: Ctx, targets_on: bool) -> str:
    mode = {"gym": "Gym", "athlete": "Athlete", "posture": "Posture"}.get(c.mode, c.mode.title())
    bits = [f"{mode} · {R.GOAL_NAMES.get(c.goal, c.goal)}", P.days_text(c.days)]
    if c.nutrition:
        bits.append("Workout + Nutrition" + ("" if targets_on else " (targets off)"))
    else:
        bits.append("Workout only")
    return " · ".join(bits)


def first_week(c: Ctx) -> date | None:
    """Week 1 = the first FULL Mon–Sun week of the account (created on a Monday → that week, else the next one).
    Its report comes the Monday after; until then the user sees the baseline. Weeks 1–4 = Month 1, 5–8 = Month 2 …"""
    if c.created is None:
        return None
    ws = journey.week_start(c.created)
    return ws if c.created == ws else ws + timedelta(days=7)


def in_baseline(c: Ctx, today: date) -> bool:
    """No full week finished yet: the last completed Mon–Sun starts before Week 1."""
    fw = first_week(c)
    return fw is not None and journey.week_start(today) - timedelta(days=7) < fw


def baseline(c: Ctx, today: date) -> dict:
    """Week 1 — building your baseline: progress toward 3 weigh-ins, 4 days of meals (Nutrition), workouts so far."""
    db, user = c.db, c.user
    since = c.created or today
    w = db.execute(select(WeightLog.local_date).where(WeightLog.user_id == user.id, WeightLog.local_date >= since)).all()
    meals = len(meal_days(db, user, since, today)["days"]) if c.nutrition else None
    ss = _sessions(db, user, since, today)
    return dict(v=VERSION, kind="baseline", title="Week 1 · building your baseline", since=since.isoformat(),
                first_report_on=((first_week(c) or journey.week_start(since)) + timedelta(days=7)).isoformat(),
                setup=setup_line(c, c.nutrition), weigh_ins=dict(done=min(len(w), 3), needed=3),
                meal_days=None if meals is None else dict(done=min(meals, 4), needed=4),
                workouts=sum(len(v) for v in ss.values()), workout_days=len(ss), verdict=None, suggestion=None)


def generate(db: Session, user: User, tz: str | None, today: date | None = None, readonly: bool = False,
             with_prev: bool = True) -> dict:
    """The report on the week before `today`'s week. readonly (a past week rebuilt for the history): no writes."""
    c = Ctx(db, user, tz)
    today = today or local_today(tz)
    ws = journey.week_start(today)
    last = ws - timedelta(days=7)
    # weekly weight → the profile (once a week), so the targets and the MET use it
    kg, kws = weekly_weight(db, user, today)
    if not readonly and kg is not None and kws == last and c.prof is not None and (c.prof.weight_kg is None or float(c.prof.weight_kg) != kg):
        c.prof.weight_kg = kg
        db.flush()
        c.weight = kg
        if c.nutrition:
            record_targets(db, user, today)
    this, prev = build_week(c, last), build_week(c, last - timedelta(days=7))
    t = this["t_now"]
    prev_avg = prev["avg_kg"]
    avg = this["avg_kg"]
    rate = delta = None
    if avg is not None and prev_avg:
        delta = round(avg - prev_avg, 2)
        rate = round(delta / prev_avg * 100, 2)
    joints_now = _joints_now(db, user, c.tz)
    planned_ex = {r["exercise"] for d in this["days"] for r in d["plan"]} | set(
        x for _, exs in P.plan_days(c.mode, c.goal) for x in exs) if c.mode != "posture" else set()
    joints = {}
    for ex in planned_ex:
        region, lvl = _worst(ex, joints_now)
        if region and lvl in ("Medium", "High"):
            joints[REGION_LABEL[region]] = lvl
    other = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == ws,
                                                    PlanAdjustment.status == "approved",
                                                    ~PlanAdjustment.rule.like("weekly_%"))).scalars().first()
    inp = R.Inputs(
        nutrition=c.nutrition, targets_on=this["targets_on"], n_goal=t.get("goal") if c.nutrition else None, w_goal=c.goal,
        planned_reps=this["planned_reps"], done_reps=this["done_reps"], adherence=this["adherence"],
        adherence_prev=prev["adherence"], sets_reached=this["sets_reached"], picked_days=this["picked"],
        trained_picked_days=this["trained_picked"], days_done=this["days_done"], days_planned=this["days_planned"],
        prev_low=R.low_week(prev["adherence"], prev["days_done"], prev["days_planned"]) if prev["days_planned"] else None,
        missed_days=this["missed"], short_days=this["short"],
        burned=this["burned"], planned_burn=this["planned_burn"], burn=this["burn"], stats=_stats(c, this, prev),
        weigh_ins=this["weigh_ins"], avg_kg=avg, prev_avg_kg=prev_avg, rate_pct=rate, delta_kg=delta,
        meal_days=this["meal_days"], on_days=this["on_days"], over_days=this["over_days"], under_days=this["under_days"],
        target_kcal=(t.get("targets") or {}).get("kcal") if this["targets_on"] else None, bmr=t.get("bmr"), tdee=t.get("tdee"),
        health_check=_health_check(db, user),
        targets_off_reason=None if this["targets_on"] else ("pregnancy" if t.get("off") == "pregnancy" else
                                                             "calories hidden" if t.get("hide_calories") else "not set up"),
        joints=joints, under_18=bool((t.get("profile") or {}).get("age") is not None and t["profile"]["age"] < 18),
        sets_now=_sets_now(this), change_this_week=other is not None)
    v, s = R.decide(inp)
    prev_rep = _prev_report(db, user, ws)
    fw = first_week(c)
    week_n = (last - fw).days // 7 + 1 if fw is not None else None
    if prev_rep is not None:
        last_line = R.transition(prev_rep, inp)
    elif week_n is None or week_n <= 1:
        last_line = "This is your first weekly report."
    elif with_prev:                                   # the week before was never opened: say what it was, not "first"
        pv = generate(db, user, tz, today=last, readonly=True, with_prev=False)["verdict"]
        last_line = (f"Last week (Week {week_n - 1}): {pv['label']}. You didn't open that report, so your plan didn't "
                     f"change.")
    else:
        last_line = f"Week {week_n - 1} wasn't opened."
    totals = dict(adherence=this["adherence"], done_reps=this["done_reps"], planned_reps=this["planned_reps"],
                  burn=this["burn"], burned=this["burned"], planned_burn=this["planned_burn"],
                  food_on=len(this["on_days"]), food_logged=this["meal_days"], targets_on=this["targets_on"],
                  weigh_ins=this["weigh_ins"], avg_kg=avg, prev_avg_kg=prev_avg, delta_kg=delta, rate_pct=rate,
                  stats=inp.stats, sets_reached=this["sets_reached"], picked=this["picked"], trained_picked=this["trained_picked"],
                  days_done=this["days_done"], days_planned=this["days_planned"])
    buttons = ["accept", "keep"] if s["kind"] == "change" else ["got_it"]
    days = this["days"]
    return dict(
        v=VERSION, kind="report", week=dict(start=this["start"], end=this["end"]), setup=setup_line(c, this["targets_on"]),
        nutrition=c.nutrition, mode=c.mode, workout_goal=c.goal, n_goal=inp.n_goal, days=days, totals=totals,
        verdict=dict(status=v["status"], label=STATUS_LABEL[v["status"]], reason=v["reason"], how=v["how"]),
        meaning=MEANING[v["status"]],
        transition=dict(last=last_line, cause=s["cause"], lead="Here's what I suggest for next week:"),
        week_n=week_n,
        suggestion=dict(rule=s["rule"], outcome=s["outcome"], kind=s["kind"], change=s["change"],
                        changes=s.get("changes") or ([s["change"]] if s["change"] else []), title=s["title"],
                        text=s["text"], tips=s["tips"], buttons=buttons),
        decision=None, created_at=iso(utcnow()))


def _out(r: WeeklyReview) -> dict:
    rep = dict((r.inputs or {}).get("report") or {})
    return rep | dict(week_start=r.week_start.isoformat())


def get_or_create(db: Session, user: User, tz: str | None, today: date | None = None) -> dict:
    today = today or local_today(tz)
    c = Ctx(db, user, tz)
    if in_baseline(c, today):
        return baseline(c, today)
    ws = journey.week_start(today)
    existing = db.get(WeeklyReview, (user.id, ws))
    if existing is not None and ((existing.inputs or {}).get("report") or {}).get("v") == VERSION:
        return _out(existing)
    if existing is not None:                              # an old-style review this week: replaced by the report
        for a in db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == ws,
                                                         PlanAdjustment.rule.like("weekly_%"))).scalars():
            if a.status in ("approved", "rejected", "undone"):
                rep = generate(db, user, tz, today)        # its change was decided: the report offers none this week
                if rep["suggestion"]["kind"] == "change":
                    rep["suggestion"] |= dict(kind="tip", change=None, buttons=["got_it"], title="Keep your plan",
                                              text="You already changed your plan this week (one change a week).")
                existing.outcome, existing.message = rep["suggestion"]["outcome"], rep["suggestion"]["text"]
                existing.inputs = {"report": rep}
                db.commit()
                return _out(existing)
            db.delete(a)                                  # never decided: the report's suggestion replaces it
        db.delete(existing)
        db.flush()
    rep = generate(db, user, tz, today)
    s = rep["suggestion"]
    try:
        with db.begin_nested():
            r = WeeklyReview(user_id=user.id, week_start=ws, outcome=s["outcome"], message=s["text"], inputs={})
            db.add(r)
            if s["kind"] == "change":
                from app.coach.service import out
                adjs = []
                for ch in s["changes"]:                  # far behind: sets AND kcal (one row each, approved together)
                    inputs = dict(report_week=rep["week"]["start"], verdict=rep["verdict"]["status"], rule=s["rule"])
                    if ch["field"] == "kcal":
                        np = db.get(NutritionProfile, user.id)
                        inputs["prev_kcal_override"] = np.kcal_override if np else None
                    else:
                        inputs.update(sets=ch["from_value"], reps=1, reps_band=[1, 100])
                    adj = PlanAdjustment(user_id=user.id, week_start=ws, exercise=ch["exercise"], field=ch["field"],
                                         delta=ch["delta"], from_value=ch["from_value"], to_value=ch["to_value"],
                                         rule=f"weekly_{s['outcome']}", reason=s["text"], inputs=inputs, status="proposed",
                                         events=[dict(action="proposed", at=iso(utcnow()))])
                    db.add(adj)
                    db.flush()
                    adjs.append(out(adj))
                rep["adjustments"] = adjs
                rep["adjustment"] = adjs[0]
            r.inputs = {"report": rep}
    except IntegrityError:                                # a parallel request saved this week's report first
        db.rollback()
        return get_or_create(db, user, tz, today)
    db.commit()
    return _out(r)


ACTIONS = ("accept", "keep", "got_it")


def decide(db: Session, user: User, tz: str | None, action: str) -> dict:
    if action not in ACTIONS:
        raise HTTPException(status_code=422, detail="action must be accept, keep or got_it")
    ws = journey.week_start(local_today(tz))
    r = db.get(WeeklyReview, (user.id, ws))
    rep = dict(((r.inputs or {}).get("report") or {}) if r else {})
    if r is None or rep.get("v") != VERSION:
        raise HTTPException(status_code=409, detail="No weekly report to answer this week")
    if rep.get("decision"):
        raise HTTPException(status_code=409, detail="You already answered this week's report")
    s = rep["suggestion"]
    if (action == "got_it") != (s["kind"] == "tip"):
        raise HTTPException(status_code=409, detail="That answer doesn't fit this week's suggestion")
    from app.coach import service
    ids = [x["id"] for x in (rep.get("adjustments") or [rep.get("adjustment") or {}]) if x.get("id")]
    state, done = None, []
    for adj_id in ids:                                    # sets + kcal: one answer for both parts
        if action == "accept":
            state = service.approve(db, user, adj_id, tz)
        elif action == "keep":
            state = service.reject(db, user, adj_id)
        if state is not None:
            done.append(state["adjustment"])
    r = db.get(WeeklyReview, (user.id, ws))
    rep = dict((r.inputs or {}).get("report") or {})
    rep["decision"] = {"accept": "accepted", "keep": "kept", "got_it": "got_it"}[action]
    rep["decided_at"] = iso(utcnow())
    if done:
        rep["adjustments"], rep["adjustment"] = done, done[0]
    r.inputs = {**(r.inputs or {}), "report": rep}
    db.commit()
    out = _out(r)
    if state is not None:
        out["state"] = {k: state[k] for k in ("deltas", "holds", "waiting", "history") if k in state}
    return out
