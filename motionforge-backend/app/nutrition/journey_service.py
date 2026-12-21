"""Targets, weight log and Journey (migration 018). Reads the existing profile and sessions; writes
only nutrition_profiles and weight_logs."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.analytics import calories
from app.nutrition import journey, targets
from app.nutrition.models import HealthScreening, NutritionProfile, TargetHistory, WeightLog
from app.nutrition.service import days as meal_days
from app.profiles.models import Profile
from app.sessions.models import WorkoutSession
from app.timeutil import as_utc, utcnow
from app.users.models import User

OVERRIDES = tuple(f"{f}_override" for f in targets.FIELDS)


def local_today(tz: str | None) -> date:
    try:
        return datetime.now(ZoneInfo(tz or "UTC")).date()
    except Exception:
        raise HTTPException(status_code=422, detail=f"unknown timezone {tz!r}")


# ── nutrition profile ──────────────────────────────────────────────────────────
def _body(db: Session, user: User):
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    kg, _ = latest_weight(db, user)
    age = int(prof.age) if prof and prof.age else None
    b = targets.bmi(kg, float(prof.height_cm)) if prof and prof.height_cm and kg else None
    return prof, age, b


def get_profile(db: Session, user: User) -> dict:
    p = db.get(NutritionProfile, user.id)
    prof, age, b = _body(db, user)
    return dict(sex=p.sex if p else "unspecified", activity_level=p.activity_level if p else None,
                goal=p.goal if p else None, overrides={f: getattr(p, f"{f}_override") if p else None for f in targets.FIELDS},
                pregnant_or_breastfeeding=bool(p and p.pregnant_or_breastfeeding), hide_calories=bool(p and p.hide_calories),
                suggested_activity=targets.suggest_activity(),
                suggested_goal=targets.suggest_goal(prof.workout_goal if prof else None, age, b),
                allowed_goals=targets.allowed_goals(age, b), age=age, bmi=round(b, 1) if b else None,
                screening=get_screening(db, user), saved=p is not None)


def put_profile(db: Session, user: User, data: dict) -> dict:
    """Partial update: only the fields sent change. A goal the safety rules don't allow is refused (422)."""
    _, age, b = _body(db, user)
    if data.get("goal") and data["goal"] not in targets.allowed_goals(age, b):
        why = "under 18: maintain only" if age is not None and age < targets.ADULT_AGE else "BMI under 18.5: 'lose' is not offered"
        raise HTTPException(status_code=422, detail=f"goal {data['goal']!r} is not available ({why})")
    p = db.get(NutritionProfile, user.id)
    if p is None:
        p = NutritionProfile(user_id=user.id, sex="unspecified", pregnant_or_breastfeeding=False, hide_calories=False)
        db.add(p)
    for k in ("sex", "activity_level", "goal", "pregnant_or_breastfeeding", "hide_calories"):
        if k in data:
            setattr(p, k, data[k])
    if "overrides" in data:
        ov = data["overrides"] or {}
        for f in targets.FIELDS:
            setattr(p, f"{f}_override", ov.get(f))
    p.updated_at = utcnow()
    db.commit()
    return get_profile(db, user)


# ── health screening (ACSM 2015 pre-participation factors; yes / no only) ────────
def get_screening(db: Session, user: User) -> dict | None:
    h = db.get(HealthScreening, user.id)
    if h is None:
        return None
    return dict(currently_active=h.currently_active, symptoms=h.symptoms, known_disease=h.known_disease,
                answered_at=h.answered_at.isoformat() if h.answered_at else None,
                clearance_advised=bool(h.symptoms or h.known_disease))


def put_screening(db: Session, user: User, data: dict) -> dict:
    h = db.get(HealthScreening, user.id)
    if h is None:
        h = HealthScreening(user_id=user.id, **data)
        db.add(h)
    else:
        for k, v in data.items():
            setattr(h, k, v)
    h.answered_at = utcnow()
    db.commit()
    return get_screening(db, user)


def clearance_advised(db: Session, user: User) -> bool:
    s = get_screening(db, user)
    return bool(s and s["clearance_advised"])


# ── weight log ─────────────────────────────────────────────────────────────────
def weights(db: Session, user: User, date_from: date | None = None, date_to: date | None = None) -> list[dict]:
    q = select(WeightLog).where(WeightLog.user_id == user.id)
    if date_from:
        q = q.where(WeightLog.local_date >= date_from)
    if date_to:
        q = q.where(WeightLog.local_date <= date_to)
    rows = db.execute(q.order_by(WeightLog.local_date)).scalars().all()
    return [dict(date=r.local_date.isoformat(), kg=float(r.kg)) for r in rows]


def upsert_weight(db: Session, user: User, day: date, kg: float) -> dict:
    """Idempotent: one row per local day — a second save that day replaces the value."""
    now = utcnow()
    db.execute(insert(WeightLog).values(user_id=user.id, local_date=day, kg=round(kg, 1), created_at=now, updated_at=now)
               .on_conflict_do_update(constraint="weight_logs_user_day_key", set_=dict(kg=round(kg, 1), updated_at=now)))
    db.commit()
    return dict(date=day.isoformat(), kg=round(kg, 1))


def delete_weight(db: Session, user: User, day: date) -> None:
    row = db.execute(select(WeightLog).where(WeightLog.user_id == user.id, WeightLog.local_date == day)).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="No weight logged that day")
    db.delete(row)
    db.commit()


WEEKLY_MIN_LOGS = 3          # a week's average counts from 3 weigh-ins (weekly report, 2026-12-09)


def weekly_weight(db: Session, user: User, today: date | None = None) -> tuple[float, date] | tuple[None, None]:
    """The weekly weight (weekly report, 2026-12-09): the 7-day (Mon–Sun) average of the latest COMPLETED week with at
    least WEEKLY_MIN_LOGS weigh-ins, as (kg rounded to 0.1, that week's Monday). A week with fewer logs keeps the
    previous weekly value. (None, None) when no week has enough logs."""
    today = today or date.today()
    this_monday = journey.week_start(today)
    rows = db.execute(select(WeightLog.local_date, WeightLog.kg).where(WeightLog.user_id == user.id,
                                                                     WeightLog.local_date < this_monday)
                      .order_by(WeightLog.local_date.desc())).all()
    by: dict[date, list[float]] = defaultdict(list)
    for d, kg in rows:
        by[journey.week_start(d)].append(float(kg))
    for ws in sorted(by, reverse=True):
        if len(by[ws]) >= WEEKLY_MIN_LOGS:
            return round(sum(by[ws]) / len(by[ws]), 1), ws
    return None, None


def latest_weight(db: Session, user: User, today: date | None = None) -> tuple[float, str] | tuple[None, None]:
    """The body weight the targets use: the weekly weight (7-day average of the latest completed week with ≥ 3
    weigh-ins), else the profile weight, else the newest single log (never a single day's value over the weekly one)."""
    kg, _ = weekly_weight(db, user, today)
    if kg is not None:
        return kg, "weekly_average"
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    if prof is not None and prof.weight_kg:
        return float(prof.weight_kg), "profile"
    r = db.execute(select(WeightLog).where(WeightLog.user_id == user.id).order_by(WeightLog.local_date.desc()).limit(1)).scalar_one_or_none()
    if r is not None:
        return float(r.kg), "weight_log"
    return None, None


# ── targets ────────────────────────────────────────────────────────────────────
def targets_for(db: Session, user: User) -> dict:
    """The day's targets (calculated now) + the inputs used, or why there are none."""
    prof = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    np = get_profile(db, user)
    base = dict(profile=np, clearance_advised=bool(np["screening"] and np["screening"]["clearance_advised"]),
                hide_calories=np["hide_calories"])
    if np["pregnant_or_breastfeeding"]:
        return dict(ready=False, off="pregnancy", missing=[], **base)
    kg, kg_source = latest_weight(db, user)
    missing = [k for k, v in (("weight", kg), ("height", prof.height_cm if prof else None), ("age", prof.age if prof else None)) if not v]
    if missing:
        return dict(ready=False, off=None, missing=missing, **base)
    t = targets.daily_targets(weight_kg=kg, height_cm=float(prof.height_cm), age=int(prof.age), sex=np["sex"],
                              activity=np["activity_level"] or np["suggested_activity"],
                              goal=np["goal"] or np["suggested_goal"], overrides=np["overrides"])
    return dict(ready=True, off=None, missing=[], weight_source=kg_source, **base, **t)


def record_targets(db: Session, user: User, day: date) -> dict:
    """Target history: when the current targets differ from the ones in effect on `day`, store a row from
    `day` (one per day: a later change the same day replaces it). Returns the current targets."""
    t = targets_for(db, user)
    vals = dict.fromkeys(targets.FIELDS)
    if t["ready"]:
        vals = {f: t["targets"][f] for f in targets.FIELDS}
    elif t.get("off") != "pregnancy":
        return t                                            # missing inputs: nothing to record
    prev = db.execute(select(TargetHistory).where(TargetHistory.user_id == user.id, TargetHistory.effective_date <= day)
                      .order_by(TargetHistory.effective_date.desc()).limit(1)).scalar_one_or_none()
    if prev is not None and all(getattr(prev, f) == vals[f] for f in targets.FIELDS):
        return t
    inputs = {k: t.get(k) for k in ("weight_kg", "height_cm", "age", "sex_used", "activity", "goal", "off")}
    db.execute(insert(TargetHistory).values(user_id=user.id, effective_date=day, inputs=inputs, created_at=utcnow(), **vals)
               .on_conflict_do_update(constraint="target_history_user_day_key", set_=dict(inputs=inputs, created_at=utcnow(), **vals)))
    db.commit()
    return t


def target_history(db: Session, user: User) -> list[dict]:
    rows = db.execute(select(TargetHistory).where(TargetHistory.user_id == user.id).order_by(TargetHistory.effective_date)).scalars().all()
    return [dict(effective_date=r.effective_date.isoformat(), **{f: getattr(r, f) for f in targets.FIELDS}, inputs=r.inputs or {})
            for r in rows]


def target_on(history: list[dict], day: date, field: str = "kcal"):
    """The target in effect on a day: the latest row from that day or before. Days before the first row
    (before targets were first saved) use the first row."""
    best = None
    for h in history:
        if h["effective_date"] <= day.isoformat():
            best = h
        else:
            break
    best = best or (history[0] if history else None)
    return best[field] if best else None


# ── Journey ────────────────────────────────────────────────────────────────────
def _session_date(s: WorkoutSession) -> date:
    try:
        return as_utc(s.started_at).astimezone(ZoneInfo(s.timezone or "UTC")).date()
    except Exception:
        return as_utc(s.started_at).date()


def workouts(db: Session, user: User, date_from: date, date_to: date, weight_kg: float | None) -> dict:
    """Completed sessions per local day with their calories burned — the SAME calculation as the Session Summary and
    Analytics (app/analytics/calories.session_kcal_whole: pace-adjusted Compendium MET, profile weight, 70 kg default,
    each session rounded once). `weight_kg` = analytics.calories.profile_weight (None → 70 kg)."""
    lo = datetime.combine(date_from - timedelta(days=1), datetime.min.time()).replace(tzinfo=ZoneInfo("UTC"))
    hi = datetime.combine(date_to + timedelta(days=2), datetime.min.time()).replace(tzinfo=ZoneInfo("UTC"))
    rows = db.execute(select(WorkoutSession).where(WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
                                                   WorkoutSession.started_at >= lo, WorkoutSession.started_at < hi)).scalars().all()
    by = defaultdict(lambda: dict(kcal=0, sessions=0, active_seconds=0))
    for s in rows:
        d = _session_date(s)
        if not (date_from <= d <= date_to):
            continue
        k = calories.session_kcal_whole(s.exercise_type or "", s.reps_valid, s.active_seconds or 0, weight_kg)
        if k is None:
            continue                                 # posture analysis: no MET, not a workout burn
        by[d]["kcal"] += k
        by[d]["sessions"] += 1
        by[d]["active_seconds"] += s.active_seconds or 0
    return by


def journey_view(db: Session, user: User, weeks: int, tz: str | None) -> dict:
    today = local_today(tz)
    start = journey.week_start(today) - timedelta(weeks=weeks - 1)
    t = record_targets(db, user, today)
    kg = t.get("weight_kg")
    hist = target_history(db, user)
    meals = {d["date"]: d for d in meal_days(db, user, start, today)["days"]}
    burn_kg = calories.profile_weight(db, user)     # calories burned use the profile weight on every screen (SRS)
    burn = workouts(db, user, start, today, burn_kg)
    w_all = weights(db, user)
    pts = [(date.fromisoformat(w["date"]), w["kg"]) for w in w_all]
    avg = dict(journey.moving_average(pts))

    day_rows = []
    d = start
    while d <= today:
        m = meals.get(d.isoformat())
        b = burn.get(d)
        day_rows.append(dict(
            date=d.isoformat(),
            kcal=round(m["totals"]["kcal"]) if m else None,             # None = no meals logged, never 0
            protein=round(m["totals"]["protein"]) if m else None,
            meal_count=m["meal_count"] if m else 0,
            target_kcal=target_on(hist, d),
            workout_kcal=b["kcal"] if b else None,                     # whole kcal, same as Summary / Analytics
            workout_sessions=b["sessions"] if b else 0,
        ))
        d += timedelta(days=1)

    week_rows = []
    for i in range(weeks):
        ws = start + timedelta(weeks=i)
        rows = [r for r in day_rows if ws.isoformat() <= r["date"] <= (ws + timedelta(days=6)).isoformat()]
        logged = [r for r in rows if r["kcal"] is not None]
        in_week = [(dd, a) for dd, a in avg.items() if ws <= dd <= ws + timedelta(days=6)]
        before = [(dd, a) for dd, a in avg.items() if dd < ws]
        change = None
        if in_week and before:
            change = round(max(in_week)[1] - max(before)[1], 1)
        mean_kcal = round(sum(r["kcal"] for r in logged) / len(logged)) if logged else None
        with_target = [r for r in logged if r["target_kcal"]]
        pct = round(sum(r["kcal"] / r["target_kcal"] for r in with_target) / len(with_target) * 100) if with_target else None
        week_rows.append(dict(
            week_start=ws.isoformat(), days_logged=len(logged),
            avg_kcal=mean_kcal,
            intake_pct=pct,
            avg_protein=round(sum(r["protein"] for r in logged) / len(logged)) if logged else None,
            workouts=sum(r["workout_sessions"] for r in rows),
            workout_kcal=sum(r["workout_kcal"] or 0 for r in rows),
            weight_change_kg=change,
        ))

    return dict(
        today=today.isoformat(), weeks=weeks, targets=t, days=day_rows, weeks_summary=week_rows,
        weights=[dict(date=dd.isoformat(), kg=v, avg7=avg[dd]) for dd, v in sorted(pts)],
        weight_rate_pct=journey.weekly_rate_pct(pts, today),
        met=dict(bodyweight=list(calories.BODYWEIGHT["met"]), dumbbell=list(calories.DUMBBELL["met"]),
                 codes={"bodyweight": list(calories.BODYWEIGHT["codes"]), "dumbbell": list(calories.DUMBBELL["codes"])},
                 pace={"bodyweight": list(calories.BODYWEIGHT["pace"]), "dumbbell": list(calories.DUMBBELL["pace"])}),
        burn_weight_kg=burn_kg or calories.DEFAULT_WEIGHT_KG, burn_default_weight=burn_kg is None,
    )
