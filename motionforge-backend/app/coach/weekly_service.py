"""Weekly review service (Checkpoint 6b): gathers last week's facts for `weekly.decide`, stores the review and at
most ONE proposal per user per week (partial unique index, migration 021), and applies / reverts an approved
level or calorie change. Sets / reps keep the Phase 5 overlay. Never touches the engine, scoring or XP."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.coach import levels as L
from app.coach import rules, weekly
from app.coach.models import PlanAdjustment
from app.coach.weekly_models import WeeklyReview
from app.nutrition import journey
from app.nutrition.journey_service import local_today, targets_for, weights
from app.nutrition.models import NutritionProfile
from app.preferences.models import UserPreferences
from app.profiles.models import Profile
from app.sessions.models import ExerciseSet, WorkoutSession
from app.timeutil import as_utc, iso, utcnow
from app.users.models import User

ANSWERS = ("time", "tired", "pain", "motivation", "other")


def eligible(db: Session, user: User) -> bool:
    """Levels and the weekly review: nutrition layer ON and the Guided style only."""
    p = db.get(UserPreferences, user.id)
    from app.preferences.service import effective_style
    return bool(p and p.nutrition_enabled and effective_style(p) == "guided")


def level_of(db: Session, user: User) -> tuple[str, str]:
    p = db.get(UserPreferences, user.id)
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    return L.effective(p.level if p else None, prof.days_per_week if prof else None)


def _local(dt: datetime, tz: str | None) -> date:
    try:
        return as_utc(dt).astimezone(ZoneInfo(tz or "UTC")).date()
    except Exception:
        return as_utc(dt).date()


FREE_SOURCES = ("challenge", "custom")   # free workouts: XP, badges, streaks; not plan progress


def _week_facts(db: Session, user: User, start: date, end: date) -> dict:
    """Completed sessions with local dates in [start, end]: workout days, rep-weighted accuracy, pain signals."""
    lo = datetime.combine(start - timedelta(days=1), datetime.min.time()).replace(tzinfo=ZoneInfo("UTC"))
    hi = datetime.combine(end + timedelta(days=2), datetime.min.time()).replace(tzinfo=ZoneInfo("UTC"))
    rows = db.execute(select(WorkoutSession).where(
        WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
        WorkoutSession.started_at >= lo, WorkoutSession.started_at < hi)
        .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps), selectinload(WorkoutSession.flags))).scalars().all()
    rows = [s for s in rows if start <= _local(s.started_at, s.timezone) <= end]
    # plan progress (days done, accuracy) counts PLAN workouts only: custom sets and the 60-s challenge are free
    # workouts (XP, not the plan). Safety (injury level, rejected safety reps) counts EVERY session: the body
    # doesn't care whether a workout was planned. Sessions saved before sets existed (source None) count as plan.
    plan_rows = [s for s in rows if s.source not in FREE_SOURCES]
    days = {_local(s.started_at, s.timezone) for s in plan_rows}
    reps = sum(s.total_reps or 0 for s in plan_rows if s.overall_score is not None)
    acc = (sum(float(s.overall_score) * (s.total_reps or 0) for s in plan_rows if s.overall_score is not None) / reps) if reps else None
    from app.injury.service import session_level_now
    high = any(session_level_now(s) == "high" for s in rows)        # #11: recomputed from the saved reps, today's rules
    faults: dict[str, int] = {}
    for s in rows:
        for k, n in (s.rejected_reasons or {}).items():
            if k in rules.SAFETY_FAULTS:
                faults[k] = faults.get(k, 0) + int(n or 0)
    worst = max(faults.items(), key=lambda kv: kv[1]) if faults else None
    why = ""
    if high:
        why = "injury risk was High in a session"
    elif worst and worst[1] >= rules.STRUGGLE_SAFETY_REJECTS:
        why = f"{worst[1]} reps were not counted for {rules.SAFETY_FAULTS[worst[0]]}"
    return dict(days=len(days), accuracy=acc, pain=bool(why), pain_why=why, rows=rows, plan_rows=plan_rows)


def injury_inputs(db: Session, user: User, plan: list[dict], tz: str | None, rows: list, deltas: dict,
                  best: str | None = None, today: date | None = None) -> dict:
    """WeeklyInputs fields from the injury module (I4), through the ONE shared gate (app.injury.coaching.gate) that the
    per-exercise Coach also uses (C1). Empty → the old proxy is used."""
    from app.coach.service import current_plan, injury_context
    from app.injury.coaching import gate, hold_message, paused_days
    inj = injury_context(db, user, tz)
    if not inj.used:
        return {}
    level, _ = level_of(db, user)
    plan_ex = [p["exercise"] for p in plan]
    gates = {e: gate(inj, e) for e in plan_ex}
    pause = None
    for e in plan_ex:
        g = gates[e]
        if g and g["action"] == "pause":
            key = g["region"] if g["region"] != "other" else f"exercise:{e}"
            pause = {**g["pause"], "region": g["region"],
                     "exercises": [x for x in plan_ex if (gates[x] or {}).get("action") == "pause"]}
            break
    high = next((gates[e]["region"] for e in plan_ex if (gates[e] or {}).get("action") == "reduce"), None)
    ex = sets = None
    if high:
        trained = {e: sum(1 for s in rows if s.exercise_type == e) for e in plan_ex if (gates[e] or {}).get("action") == "reduce"
                   and gates[e]["region"] == high}
        ex = max(trained, key=lambda e: (trained[e], -plan_ex.index(e)))
        base = next(p for p in plan if p["exercise"] == ex)
        sets = current_plan({**base, "sets": L.sets_for(level, base["sets"])}, deltas.get(ex, {})).sets
    holds = []
    for p in plan:
        g = gate(inj, p["exercise"], increase=True)
        if g and g["rule"] == "form_risk_medium":
            cur = current_plan({**p, "sets": L.sets_for(level, p["sets"])}, deltas.get(p["exercise"], {}))
            holds.append(dict(exercise=p["exercise"], exercise_name=rules.NAMES.get(p["exercise"], p["exercise"]),
                              region=g["region"], sets=cur.sets, reps=cur.reps, from_level=level))
    bg = gate(inj, best, increase=True) if best else None
    today = today or local_today(tz)
    keys = {k for k in inj.paused} | {r for e in plan_ex for r in inj.regions_of(e)} | {f"exercise:{e}" for e in plan_ex}
    return dict(injury_used=True, inj_pause=pause, inj_high_region=high, inj_high_exercise=ex, inj_high_sets=sets,
                inj_recovering=list(inj.recovering), inj_changes=inj.change_lines(), inj_holds=holds,
                inj_paused_days=paused_days(inj.daily_high, today - timedelta(days=6), today, keys),
                best_exercise_hold=hold_message(rules.NAMES.get(best, best), bg) if bg and bg["action"] == "hold" else "")


def nutrition_guard(db: Session, user: User, today: date) -> str:
    """Precedence 3 (injury flag on): the Coach's deficit reasons (big deficit, weight falling fast) as one line."""
    from app.coach.service import nutrition_inputs
    n, _ = nutrition_inputs(db, user, today)
    reasons = [] if n.targets_off else rules._deficit_reasons(n) if not n.workout_only else (
        [f"weight falling {abs(n.weight_rate_pct):.1f} % a week"]
        if n.weight_rate_pct is not None and n.weight_rate_pct < -rules.DEFICIT_LOSS_RATE_PCT else [])
    return "; ".join(reasons)


def gather(db: Session, user: User, plan: list[dict], today: date, tz: str | None = None,
           injury: bool = False) -> weekly.WeeklyInputs:
    level, _ = level_of(db, user)
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    # the user's own workout days (training days, 2026-12-09); the level only changes the sets
    planned = int(prof.days_per_week) if prof and prof.days_per_week else L.LEVELS[level]["sessions"]
    this = _week_facts(db, user, today - timedelta(days=6), today)
    prev = _week_facts(db, user, today - timedelta(days=13), today - timedelta(days=7))

    def clean(w):
        return w["days"] >= planned and w["accuracy"] is not None and w["accuracy"] >= weekly.PROGRESS_ACCURACY and not w["pain"]
    progressing = (1 + (1 if clean(prev) else 0)) if clean(this) else 0

    # weight flat: ≥ 14 days of weigh-ins, ≥ 2 a week, |rate| < 0.25 %/wk
    pts = [(date.fromisoformat(w["date"]), w["kg"]) for w in weights(db, user, today - timedelta(days=20), today)]
    flat = None
    if len(pts) >= 4 and (max(d for d, _ in pts) - min(d for d, _ in pts)).days >= 13:
        rate = journey.weekly_rate_pct(pts, today, days=21)
        flat = rate is not None and abs(rate) < weekly.FLAT_RATE_PCT

    t = targets_for(db, user)
    # best exercise for +2 reps (at Strong): highest accuracy this week among the plan's exercises
    from app.coach.service import approved_deltas, current_plan
    deltas = approved_deltas(db, user)
    by_ex: dict[str, list] = {}
    for s_ in this["plan_rows"]:                    # progression: plan workouts only
        if s_.overall_score is not None:
            by_ex.setdefault(s_.exercise_type, []).append(float(s_.overall_score))
    scored = [(sum(by_ex[p["exercise"]]) / len(by_ex[p["exercise"]]), p) for p in plan if by_ex.get(p["exercise"])]
    best, best_reps, band = None, None, (8, 12)
    if scored:
        _, p = max(scored, key=lambda x: x[0])
        cur = current_plan(p, deltas.get(p["exercise"], {}))
        best, best_reps, band = p["exercise"], cur.reps, cur.reps_band
    last_inc = db.execute(select(PlanAdjustment.week_start).where(
        PlanAdjustment.user_id == user.id, PlanAdjustment.delta > 0, PlanAdjustment.status == "approved")
        .order_by(PlanAdjustment.week_start.desc()).limit(1)).scalar_one_or_none()
    ws = journey.week_start(today)
    prev_review = db.get(WeeklyReview, (user.id, ws - timedelta(days=7)))
    return weekly.WeeklyInputs(
        level=level, planned=planned, done=min(this["days"], planned), pain=this["pain"], pain_why=this["pain_why"],
        weight_flat=flat, goal=t.get("goal") or "maintain",
        target_kcal=(t["targets"]["kcal"] if t.get("ready") else None), tdee=t.get("tdee"), bmr=t.get("bmr"),
        progressing_weeks=progressing, best_exercise=best, best_reps=best_reps, reps_band=tuple(band),
        age=t["profile"].get("age"), clearance_advised=t.get("clearance_advised", False), pregnant=t.get("off") == "pregnancy",
        weeks_since_increase=None if last_inc is None else (ws - last_inc).days // 7,
        answer_last_week=prev_review.answer if prev_review else None,
        **(injury_inputs(db, user, plan, tz, this["rows"], deltas, best, today) if injury else {}),
        **({"nutrition_guard": nutrition_guard(db, user, today)} if injury else {}))


def _review_out(r: WeeklyReview, adj: PlanAdjustment | None) -> dict:
    from app.coach.service import out
    return dict(week_start=r.week_start.isoformat(), outcome=r.outcome, message=r.message, answer=r.answer,
                ask_why=r.outcome == "simplify", tips=(r.inputs or {}).get("tips", []), adjustment=out(adj) if adj else None)


def start_date(db: Session, user: User, tz: str | None) -> date:
    """The first local day the user could have trained: the earliest of the account's creation and the first saved
    workout (seeded / imported histories are older than their account and still count)."""
    first = db.execute(select(WorkoutSession.started_at, WorkoutSession.timezone).where(WorkoutSession.user_id == user.id)
                       .order_by(WorkoutSession.started_at).limit(1)).first()
    days = [_local(user.created_at, tz)] if user.created_at else []
    if first:
        days.append(_local(first.started_at, first.timezone or tz))
    return min(days) if days else local_today(tz)


def first_review_on(db: Session, user: User, today: date, tz: str | None) -> date | None:
    """None once a full plan week lies behind the user; before that, the first day the review may run. The review
    judges `today − 6 … today`, so that window must start on or after the user's start date: a week before the
    account existed is never judged (bug: a brand-new account was told "You did 0 of 5 planned sessions")."""
    first = start_date(db, user, tz) + timedelta(days=6)
    return first if today < first else None


def review(db: Session, user: User, plan: list[dict], tz: str | None, injury: bool = False) -> dict:
    if not eligible(db, user):
        raise HTTPException(status_code=409, detail="Weekly levels need the nutrition layer on and the Guided style")
    today = local_today(tz)
    ws = journey.week_start(today)
    level, source = level_of(db, user)
    wait = first_review_on(db, user, today, tz)
    if wait is not None:                                   # no full plan week yet: no suggestion, nothing stored
        return dict(level=level, level_source=source, review=None, first_review_on=wait.isoformat())
    existing = db.get(WeeklyReview, (user.id, ws))
    if existing is not None:
        adj = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == ws,
                                                      PlanAdjustment.rule.like("weekly_%"))).scalar_one_or_none()
        return dict(level=level, level_source=source, review=_review_out(existing, adj))
    d = weekly.decide(gather(db, user, plan, today, tz, injury))
    # one change per user per week: an earlier change this week (e.g. a Phase 5 suggestion) blocks a new one
    # a pending per-exercise suggestion (from before the user had levels) is replaced by the weekly review: expired,
    # logged; only an APPROVED change this week counts as this week's one change
    for pend in db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.status == "proposed",
                                                        ~PlanAdjustment.rule.like("weekly_%"))).scalars():
        pend.status = "expired"
        pend.events = [*(pend.events or []), dict(action="expired", at=iso(utcnow()), why="replaced by the weekly review")]
    other = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == ws,
                                                    PlanAdjustment.status == "approved")).scalars().first()
    message = d.message
    safety_cut = (d.delta or 0) < 0 and d.inputs.get("injury_used")      # A1: never blocked by "one change a week"
    if d.field and other is not None and not safety_cut:
        message += " (Not offered: you already have a plan change this week. One change per week.)"
        d.field = None
    r = WeeklyReview(user_id=user.id, week_start=ws, outcome=d.outcome, message=message, inputs={**d.inputs, "tips": d.tips})
    adj = None
    try:
        with db.begin_nested():
            db.add(r)
            if d.field:
                inputs = dict(d.inputs)
                if d.field == "kcal":
                    np = db.get(NutritionProfile, user.id)
                    inputs["prev_kcal_override"] = np.kcal_override if np else None
                if d.field == "reps":
                    inputs["reps_band"] = list(d.inputs.get("reps_band") or (8, 12))
                adj = PlanAdjustment(user_id=user.id, week_start=ws, exercise=d.exercise, field=d.field, delta=d.delta,
                                     from_value=d.from_value, to_value=d.to_value, rule=f"weekly_{d.outcome}",
                                     reason=message, inputs=inputs, status="proposed",
                                     events=[dict(action="proposed", at=iso(utcnow()))])
                db.add(adj)
    except IntegrityError:                                   # a parallel request made this week's review first
        db.rollback()
        return review(db, user, plan, tz, injury)
    db.commit()
    return dict(level=level, level_source=source, review=_review_out(r, adj))


def answer(db: Session, user: User, tz: str | None, value: str) -> dict:
    if value not in ANSWERS:
        raise HTTPException(status_code=422, detail="answer must be one of " + ", ".join(ANSWERS))
    ws = journey.week_start(local_today(tz))
    r = db.get(WeeklyReview, (user.id, ws))
    if r is None or r.outcome != "simplify":
        raise HTTPException(status_code=409, detail="No question to answer this week")
    r.answer = value
    db.commit()
    return dict(answer=value)


# ── applying an approved weekly change (level / kcal); sets / reps use the overlay ──
def apply(db: Session, user: User, adj: PlanAdjustment, *, undo: bool = False) -> None:
    value = adj.from_value if undo else adj.to_value
    if adj.field == "level":
        lvl = L.by_number(value)
        p = db.get(UserPreferences, user.id)
        p.level = lvl
        # training days (2026-12-09): the user's own workout days stay; the level changes the sets only
    elif adj.field == "kcal":
        np = db.get(NutritionProfile, user.id)
        if np is None:
            np = NutritionProfile(user_id=user.id, sex="unspecified", pregnant_or_breastfeeding=False, hide_calories=False)
            db.add(np)
        np.kcal_override = (adj.inputs or {}).get("prev_kcal_override") if undo else value


def check_bounds(db: Session, user: User, adj: PlanAdjustment) -> None:
    """Defence in depth on approve, for the weekly fields."""
    if adj.field == "level":
        if abs(adj.delta) != 1 or not (1 <= adj.to_value <= 3) or adj.to_value - adj.from_value != adj.delta:
            raise HTTPException(status_code=422, detail="This level change is outside the limits")
    elif adj.field == "kcal":
        t = targets_for(db, user)
        floor = max(t.get("bmr") or 0, (t.get("tdee") or 0) - weekly.MAX_DEFICIT)
        # the weekly report (2026-12-09): ±100 / ±150 kcal; a DEcrease never below max(BMR, TDEE − 500)
        if (adj.delta not in (-150, -100, 100, 150) or (adj.delta < 0 and adj.to_value < floor)
                or adj.to_value - adj.from_value != adj.delta or not (800 <= adj.to_value <= 6000) or t.get("off") == "pregnancy"):
            raise HTTPException(status_code=422, detail="This calorie change is outside the limits")
