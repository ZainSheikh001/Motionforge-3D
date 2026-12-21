"""Adaptive Coach: builds the inputs for rules.decide from the user's own saved data (last 7 days),
stores proposals, and records every decision (approve / reject / undo) in plan_adjustments.

The plan itself (rotation, generated sets × reps per level and week) lives in the app
(utils/workoutPlanGenerator.js); the app sends the plan's exercises with their GENERATED volume and the
level's reps band. The server adds the approved changes and enforces the bounds again on approve.
Nothing here reads or writes the exercise engine, rep counting, scoring or XP.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import replace
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.coach import rules
from app.coach.models import PlanAdjustment
from app.nutrition import journey
from app.nutrition.journey_service import local_today, targets_for, weights
from app.nutrition.service import days as meal_days
from app.sessions.models import ExerciseSet, WorkoutSession
from app.timeutil import as_utc, iso, utcnow
from app.users.models import User

WINDOW_DAYS = 7


def _local(dt: datetime, tz: str | None) -> date:
    try:
        return as_utc(dt).astimezone(ZoneInfo(tz or "UTC")).date()
    except Exception:
        return as_utc(dt).date()


def exercise_stats(db: Session, user: User, exercises: list[str], now: datetime | None = None) -> dict[str, rules.ExerciseStats]:
    now = now or utcnow()
    rows = db.execute(select(WorkoutSession).where(
        WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
        WorkoutSession.started_at >= now - timedelta(days=WINDOW_DAYS),
        WorkoutSession.exercise_type.in_(exercises))
        .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps), selectinload(WorkoutSession.flags))).scalars().all()
    from app.injury.service import session_level_now
    out = {e: rules.ExerciseStats(exercise=e) for e in exercises}
    acc_sum = defaultdict(float)
    acc_n = defaultdict(int)
    groups = defaultdict(lambda: dict(sets=None, reached=set()))
    for s in rows:
        st = out[s.exercise_type]
        st.sessions += 1
        if s.overall_score is not None and (s.total_reps or 0) > 0:
            acc_sum[s.exercise_type] += float(s.overall_score) * s.total_reps
            acc_n[s.exercise_type] += s.total_reps
        if s.source == "plan" and s.set_number:
            st.plan_sessions += 1
            st.plan_sets_reached += 1 if s.target_reached else 0
            g = groups[(s.exercise_type, _local(s.started_at, s.timezone), s.group_id)]
            g["sets"] = max(g["sets"] or 0, int((s.target or {}).get("sets") or 0)) or None
            if s.target_reached:
                g["reached"].add(s.set_number)
        lvl = session_level_now(s)          # #11: today's joint-scope rules on the saved reps, never the stored level
        if lvl:
            st.injury_levels.append(lvl)
        for reason, n in (s.rejected_reasons or {}).items():
            if reason in rules.SAFETY_FAULTS:
                st.safety_rejects[reason] = st.safety_rejects.get(reason, 0) + int(n or 0)
    full = defaultdict(set)
    for (ex, day, _), g in groups.items():
        if g["sets"] and all(k in g["reached"] for k in range(1, g["sets"] + 1)):
            full[ex].add(day)
    for e, st in out.items():
        st.accuracy = round(acc_sum[e] / acc_n[e], 1) if acc_n[e] else None
        st.full_days = len(full[e])
    return out


def nutrition_inputs(db: Session, user: User, today: date) -> tuple[rules.Nutrition, dict]:
    t = targets_for(db, user)
    pts = [(date.fromisoformat(w["date"]), w["kg"]) for w in weights(db, user, today - timedelta(days=13), today)]
    rate = journey.weekly_rate_pct(pts, today)
    common = dict(age=t["profile"].get("age"), clearance_advised=t["clearance_advised"], weight_rate_pct=rate)
    if t.get("off") == "pregnancy":
        return rules.Nutrition(targets_off=True, **common), t
    if not t["ready"]:
        return rules.Nutrition(missing=t["missing"], **common), t
    start = today - timedelta(days=WINDOW_DAYS - 1)
    logged = meal_days(db, user, start, today)["days"]
    n = rules.Nutrition(meal_days=len(logged), **common)
    if logged:
        kcal = sum(d["totals"]["kcal"] for d in logged) / len(logged)
        protein = sum(d["totals"]["protein"] for d in logged) / len(logged)
        n.intake_pct = round(kcal / t["targets"]["kcal"] * 100, 1)
        n.below_tdee = round(t["tdee"] - kcal)
        n.protein_pct = round(protein / t["targets"]["protein"] * 100, 1) if t["targets"]["protein"] else None
    return n, t


def weeks_since_increase(db: Session, user: User, exercise: str, week: date) -> int | None:
    """Whole weeks since this exercise's last APPROVED increase (0 = this week); None = never."""
    last = db.execute(select(PlanAdjustment.week_start).where(
        PlanAdjustment.user_id == user.id, PlanAdjustment.exercise == exercise, PlanAdjustment.delta > 0,
        PlanAdjustment.status == "approved").order_by(PlanAdjustment.week_start.desc()).limit(1)).scalar_one_or_none()
    return None if last is None else (week - last).days // 7


# ── the current plan volume: generated + approved changes, within bounds ─────────
def approved_deltas(db: Session, user: User) -> dict[str, dict[str, int]]:
    rows = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.status == "approved",
                                                   PlanAdjustment.field.in_(("sets", "reps")))).scalars().all()
    out = defaultdict(lambda: dict(sets=0, reps=0))
    for r in rows:
        out[r.exercise][r.field] += r.delta
    return out


def current_plan(base: dict, deltas: dict) -> rules.Plan:
    lo, hi = base["reps_band"]
    sets = min(max(base["sets"] + deltas.get("sets", 0), rules.SETS_RANGE[0]), rules.SETS_RANGE[1])
    reps = min(max(base["reps"] + deltas.get("reps", 0), lo), hi)
    return rules.Plan(sets=sets, reps=reps, reps_band=(lo, hi))


def out(r: PlanAdjustment) -> dict:
    return dict(id=str(r.id), exercise=r.exercise, field=r.field, delta=r.delta, from_value=r.from_value,
                to_value=r.to_value, rule=r.rule, reason=r.reason, status=r.status, week_start=r.week_start.isoformat(),
                created_at=iso(r.created_at), decided_at=iso(r.decided_at), undone_at=iso(r.undone_at),
                events=r.events or [], inputs=r.inputs or {})


def _expire_old(db: Session, user: User, week: date) -> None:
    for r in db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.status == "proposed",
                                                     PlanAdjustment.week_start < week)).scalars():
        r.status = "expired"
        r.events = [*(r.events or []), dict(action="expired", at=iso(utcnow()))]


def injury_context(db: Session, user: User, tz: str | None, now: datetime | None = None):
    """The injury module's context (I4), only when the app's `injury` flag is on (the request says so)."""
    from app.analytics.service import resolve_tz
    from app.injury.service import context
    return context(db, user, resolve_tz(db, user, tz), now)


def review(db: Session, user: User, plan: list[dict], tz: str | None, now: datetime | None = None,
           injury: bool = False) -> dict:
    """One proposal per exercise per local week at most. An exercise already decided this week keeps its row."""
    today = local_today(tz) if now is None else _local(now, tz)
    week = journey.week_start(today)
    _expire_old(db, user, week)
    existing = {r.exercise: r for r in db.execute(select(PlanAdjustment).where(
        PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == week)).scalars()}
    deltas = approved_deltas(db, user)
    # "I'll manage my own plan" (migration 020): the same diagnosis, shown as an insight — no proposal is stored
    from app.preferences.service import coaching_style
    self_directed = coaching_style(db, user) == "self"
    # weekly levels (Checkpoint 6b): layer-ON Guided users get ONE change a week from the weekly review instead
    from app.coach.weekly_service import eligible as weekly_eligible
    weekly_user = weekly_eligible(db, user)
    stats = exercise_stats(db, user, [p["exercise"] for p in plan], now=now)
    nutrition, t = nutrition_inputs(db, user, today)
    inj = injury_context(db, user, tz, now) if injury else None
    items = []
    for p in plan:
        ex = p["exercise"]
        # most cautious wins: a pain pause withdraws a pending INCREASE for that exercise this week; a High region
        # turns it into the −1 set proposal (same row: one row per exercise per week; the events keep the history)
        pend = existing.get(ex)
        from app.injury.coaching import gate as injury_gate
        if inj is not None and pend is not None and pend.status == "proposed" and (pend.delta or 0) > 0                 and injury_gate(inj, ex, increase=True):
            if inj.pause_for(ex):
                pend.status = "expired"
                pend.events = [*(pend.events or []), dict(action="expired", at=iso(utcnow()), why="withdrawn: pain pause")]
            else:                                             # High → −1 set; Medium / recovering → withdrawn
                d = rules.decide(stats[ex], nutrition, current_plan(p, deltas.get(ex, {})), inj)
                if d.action == "propose":
                    pend.field, pend.delta, pend.from_value, pend.to_value = d.field, d.delta, d.from_value, d.to_value
                    pend.rule, pend.reason, pend.inputs = d.rule, d.message, d.inputs
                    pend.events = [*(pend.events or []), dict(action="replaced", at=iso(utcnow()), why="form risk High")]
                else:
                    pend.status = "expired"
                    pend.events = [*(pend.events or []), dict(action="expired", at=iso(utcnow()), why=f"withdrawn: {d.rule}")]
                    del existing[ex]
        if inj is not None and inj.pause_for(ex):
            d = rules.decide(stats[ex], nutrition, current_plan(p, deltas.get(ex, {})), inj)
            items.append(dict(exercise=ex, action=d.action, rule=d.rule, message=d.message))
            continue
        if ex in existing:
            items.append(dict(exercise=ex, action="proposal", adjustment=out(existing[ex])))
            continue
        cur = current_plan(p, deltas.get(ex, {}))
        n_ex = replace(nutrition, weeks_since_increase=weeks_since_increase(db, user, ex, week))
        d = rules.decide(stats[ex], n_ex, cur, inj)
        safety_cut = d.action == "propose" and (d.delta or 0) < 0 and d.rule == "form_risk_high"
        if d.action == "propose" and weekly_user and not safety_cut:   # A2: a −1 set for a High region is offered at once
            items.append(dict(exercise=ex, action="none", rule="weekly", message="Your weekly review decides this week's change."))
        elif d.action == "propose" and self_directed:
            items.append(dict(exercise=ex, action="insight", rule=d.rule, message=d.message,
                              field=d.field, delta=d.delta, from_value=d.from_value, to_value=d.to_value))
        elif d.action == "propose":
            row = PlanAdjustment(user_id=user.id, week_start=week, exercise=ex, field=d.field, delta=d.delta,
                                 from_value=d.from_value, to_value=d.to_value, rule=d.rule, reason=d.message,
                                 inputs=d.inputs, status="proposed", events=[dict(action="proposed", at=iso(utcnow()))])
            try:
                with db.begin_nested():          # two reviews at once (two tabs, React dev): the first one wins
                    db.add(row)
            except IntegrityError:
                row = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.exercise == ex,
                                                              PlanAdjustment.week_start == week)).scalar_one()
            items.append(dict(exercise=ex, action="proposal", adjustment=out(row)))
        else:
            items.append(dict(exercise=ex, action=d.action, rule=d.rule, message=d.message))
    db.commit()
    return dict(week_start=week.isoformat(), items=items, coaching_style="self" if self_directed else "guided", **state(db, user))


def state(db: Session, user: User) -> dict:
    rows = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id)
                      .order_by(PlanAdjustment.created_at.desc())).scalars().all()
    deltas = approved_deltas(db, user)
    # R1: an approved level up keeps exercises loading a Medium region at their volume ({exercise: level before});
    # the app applies a hold only while that region is still Medium or High (its cached body check)
    holds = {}
    for r in rows:                                               # newest first
        if r.field == "level" and r.status == "approved" and (r.delta or 0) > 0:
            holds = {h["exercise"]: {"level": h["from_level"], "region": h["region"]}
                     for h in (r.inputs or {}).get("inj_holds") or []}
            break
    return dict(deltas={k: dict(v) for k, v in deltas.items()}, holds=holds,
                waiting=sum(1 for r in rows if r.status == "proposed"),
                history=[out(r) for r in rows])


def _owned(db: Session, user: User, adj_id) -> PlanAdjustment:
    r = db.get(PlanAdjustment, adj_id)
    if r is None or r.user_id != user.id:
        raise HTTPException(status_code=404, detail="Suggestion not found")
    return r


def _log(r: PlanAdjustment, action: str) -> None:
    r.events = [*(r.events or []), dict(action=action, at=iso(utcnow()))]


def is_safety_cut(r) -> bool:
    """An injury safety reduction: −1 set for a High region (per exercise or the weekly review's injury step)."""
    return (r.delta or 0) < 0 and (r.rule == "form_risk_high" or bool((r.inputs or {}).get("injury_used")))


def approve(db: Session, user: User, adj_id, tz: str | None) -> dict:
    r = _owned(db, user, adj_id)
    if r.status != "proposed":
        raise HTTPException(status_code=409, detail=f"This suggestion is {r.status}")
    if r.week_start != journey.week_start(local_today(tz)):
        r.status = "expired"
        _log(r, "expired")
        db.commit()
        raise HTTPException(status_code=409, detail="This suggestion has expired (a new week started)")
    inp = r.inputs or {}
    from app.coach import weekly_service
    if r.field in ("level", "kcal"):
        weekly_service.check_bounds(db, user, r)
    else:
        plan = rules.Plan(sets=int(inp.get("sets", r.from_value)), reps=int(inp.get("reps", r.from_value)),
                          reps_band=tuple(inp.get("reps_band") or (1, 100)))
        if rules.bounded(r.field, r.delta, r.from_value, plan) != r.to_value:       # defence in depth
            raise HTTPException(status_code=422, detail="This change is outside the plan's limits")
    # one change per user per week: another approved change this week blocks this one
    clash = db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.week_start == r.week_start,
                                                    PlanAdjustment.status == "approved", PlanAdjustment.id != r.id)).scalars().first()
    # A1 (injury module): an injury SAFETY reduction is never blocked by "one change a week" (that limit is for
    # increases); everything else keeps the 6b rule
    # the weekly report's two parts (sets + kcal, far behind) are ONE change: they never clash with each other
    same_report = (clash is not None and r.rule.startswith("weekly_") and clash.rule.startswith("weekly_")
                   and (r.inputs or {}).get("report_week") and (r.inputs or {}).get("report_week") == (clash.inputs or {}).get("report_week"))
    if clash is not None and not is_safety_cut(r) and not same_report \
            and (r.rule.startswith("weekly_") or clash.rule.startswith("weekly_")):
        raise HTTPException(status_code=409, detail="One plan change per week: undo the other change first")
    weekly_service.apply(db, user, r)
    r.status = "approved"
    r.decided_at = utcnow()
    _log(r, "approved")
    db.commit()
    return dict(adjustment=out(r), **state(db, user))


def reject(db: Session, user: User, adj_id) -> dict:
    r = _owned(db, user, adj_id)
    if r.status != "proposed":
        raise HTTPException(status_code=409, detail=f"This suggestion is {r.status}")
    r.status = "rejected"
    r.decided_at = utcnow()
    _log(r, "rejected")
    db.commit()
    return dict(adjustment=out(r), **state(db, user))


def undo(db: Session, user: User, adj_id, tz: str | None) -> dict:
    """Approved → undone (the plan goes back to the old value). Rejected → proposed again, while its
    week lasts. The row and its events stay: the audit trail is never deleted."""
    r = _owned(db, user, adj_id)
    if r.status == "approved":
        from app.coach import weekly_service
        weekly_service.apply(db, user, r, undo=True)
        r.status = "undone"
        r.undone_at = utcnow()
        _log(r, "undone")
    elif r.status == "rejected" and r.week_start == journey.week_start(local_today(tz)):
        r.status = "proposed"
        r.decided_at = None
        _log(r, "reopened")
    else:
        raise HTTPException(status_code=409, detail=f"A {r.status} suggestion can't be undone")
    db.commit()
    return dict(adjustment=out(r), **state(db, user))


def reset(db: Session, user: User) -> dict:
    """Reset to plan: every approved change is undone (logged)."""
    from app.coach import weekly_service
    for r in db.execute(select(PlanAdjustment).where(PlanAdjustment.user_id == user.id, PlanAdjustment.status == "approved")).scalars():
        weekly_service.apply(db, user, r, undo=True)
        r.status = "undone"
        r.undone_at = utcnow()
        _log(r, "reset")
    db.commit()
    return state(db, user)
