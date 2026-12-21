"""Analytics — SQL aggregation over the user's own workout sessions (definitions: metrics.py).

Local calendar: every session is bucketed in the timezone it was recorded in (a 1 AM Karachi
workout belongs to that Karachi day). "Today" and the period boundaries come from the
requester's timezone. A UTC pre-filter on started_at (± 1 day) keeps the indexes in play.
"""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.analytics import metrics as M
from app.sessions.models import WorkoutSession
from app.users.models import User

LOCAL = "(ws.started_at AT TIME ZONE COALESCE(ws.timezone, 'UTC'))"
# completed exercise sessions of this user (incomplete + posture analysis excluded)
# a WORKOUT = all sets of one exercise on one day + source (group_id); older sessions: themselves
WORKOUT = "COALESCE(ws.group_id, ws.id::text)"
BASE = "ws.user_id = :uid AND ws.status = 'completed' AND ws.exercise_type = ANY(:ex)"
ACC = "SUM(ws.overall_score * ws.total_reps) FILTER (WHERE ws.overall_score IS NOT NULL AND ws.total_reps > 0)"
ACC_DEN = "SUM(ws.total_reps) FILTER (WHERE ws.overall_score IS NOT NULL AND ws.total_reps > 0)"
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def resolve_tz(db: Session, user: User, tz: str | None) -> ZoneInfo:
    name = tz
    if not name:
        name = db.execute(text("SELECT timezone FROM workout_sessions WHERE user_id = :uid ORDER BY started_at DESC LIMIT 1"),
                          {"uid": user.id}).scalar() or "UTC"
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(status_code=422, detail=f"unknown timezone {name!r}")


def _today(tz: ZoneInfo) -> date:
    return datetime.now(tz).date()


def _utc_bound(d: date, tz: ZoneInfo, slack_days: int) -> datetime:
    """Aware UTC bound for the started_at pre-filter, padded for sessions in other zones."""
    return (datetime.combine(d, time(), tz).astimezone(dt_timezone.utc)
            + timedelta(days=slack_days))


def period_range(period: str, today: date) -> tuple[date, date, date, date]:
    """[start, end) of the period containing today and of the one before (local dates)."""
    if period == "day":
        return today, today + timedelta(days=1), today - timedelta(days=1), today
    if period == "week":
        start = today - timedelta(days=today.weekday())
        return start, start + timedelta(days=7), start - timedelta(days=7), start
    if period == "month":
        start = today.replace(day=1)
        end = (start + timedelta(days=32)).replace(day=1)
        prev = (start - timedelta(days=1)).replace(day=1)
        return start, end, prev, start
    raise HTTPException(status_code=422, detail="period must be day, week or month")


def _params(user: User, start: date, end: date, tz: ZoneInfo, **extra) -> dict:
    return {"uid": user.id, "ex": list(M.EXERCISE_TYPES), "d0": start, "d1": end,
            "u0": _utc_bound(start, tz, -1), "u1": _utc_bound(end, tz, 1), **extra}


def _base(mode: str | None) -> str:
    """BASE, optionally limited to one training mode (Performance page Mode filter)."""
    return BASE + (" AND ws.mode = :mode" if mode else "")


IN_RANGE = f"ws.started_at >= :u0 AND ws.started_at < :u1 AND {LOCAL}::date >= :d0 AND {LOCAL}::date < :d1"


def _summary_row(s: WorkoutSession) -> dict:
    from app.sessions.service import to_summary
    from app.timeutil import iso
    row = to_summary(s)
    return {**row, "started_at": iso(row["started_at"]), "ended_at": iso(row["ended_at"])}


# ── overview ─────────────────────────────────────────────────────────────────
def overview(db: Session, user: User, tz: ZoneInfo, mode: str | None = None) -> dict:
    base = _base(mode)
    today = _today(tz)
    week0 = today - timedelta(days=today.weekday())
    p = {"uid": user.id, "ex": list(M.EXERCISE_TYPES), "w0": week0, "w1": week0 + timedelta(days=7),
         "pw0": week0 - timedelta(days=7), "a0": today - timedelta(days=29), "a1": today + timedelta(days=1),
         "pa0": today - timedelta(days=59), "mode": mode}
    r = db.execute(text(f"""
        SELECT COUNT(DISTINCT {WORKOUT}) AS total, COALESCE(SUM(ws.reps_valid), 0) AS reps,
               COUNT(DISTINCT {WORKOUT}) FILTER (WHERE {LOCAL}::date >= :w0 AND {LOCAL}::date < :w1) AS this_week,
               COUNT(DISTINCT {WORKOUT}) FILTER (WHERE {LOCAL}::date >= :pw0 AND {LOCAL}::date < :w0) AS prev_week,
               SUM(ws.overall_score * ws.total_reps) FILTER (WHERE {LOCAL}::date >= :a0 AND {LOCAL}::date < :a1 AND ws.overall_score IS NOT NULL)
                 / NULLIF(SUM(ws.total_reps) FILTER (WHERE {LOCAL}::date >= :a0 AND {LOCAL}::date < :a1 AND ws.overall_score IS NOT NULL), 0) AS acc,
               SUM(ws.overall_score * ws.total_reps) FILTER (WHERE {LOCAL}::date >= :pa0 AND {LOCAL}::date < :a0 AND ws.overall_score IS NOT NULL)
                 / NULLIF(SUM(ws.total_reps) FILTER (WHERE {LOCAL}::date >= :pa0 AND {LOCAL}::date < :a0 AND ws.overall_score IS NOT NULL), 0) AS acc_prev
        FROM workout_sessions ws WHERE {base}"""), p).mappings().one()
    days = {row[0] for row in db.execute(text(f"SELECT DISTINCT {LOCAL}::date FROM workout_sessions ws WHERE {base}"), p)}
    cur, best = M.streaks(days, today)
    acc = round(float(r["acc"]), 1) if r["acc"] is not None else None
    acc_prev = round(float(r["acc_prev"]), 1) if r["acc_prev"] is not None else None
    delta, acc_text = M.accuracy_delta(acc, acc_prev)
    recent_q = db.query(WorkoutSession).filter(WorkoutSession.user_id == user.id)
    if mode:
        recent_q = recent_q.filter(WorkoutSession.mode == mode)
    recent = recent_q.order_by(WorkoutSession.started_at.desc()).limit(5).all()
    return {
        "total_sessions": r["total"], "sessions_this_week": r["this_week"], "sessions_prev_week": r["prev_week"],
        "sessions_text": M.sessions_delta_text(r["this_week"], r["prev_week"], r["total"]),
        "avg_accuracy": acc, "avg_accuracy_prev": acc_prev, "avg_accuracy_delta": delta, "avg_accuracy_text": acc_text,
        "current_streak_days": cur, "best_streak_days": best, "total_valid_reps": int(r["reps"]),
        "last_session": _summary_row(recent[0]) if recent else None,
        "recent_sessions": [_summary_row(s) for s in recent],
        "timezone": tz.key,
    }


# ── progress ─────────────────────────────────────────────────────────────────
def progress(db: Session, user: User, tz: ZoneInfo, period: str, mode: str | None = None) -> dict:
    base = _base(mode)
    today = _today(tz)
    start, end, _, _ = period_range(period, today)
    key = {"day": f"EXTRACT(HOUR FROM {LOCAL})::int", "week": f"{LOCAL}::date",
           "month": f"((EXTRACT(DAY FROM {LOCAL})::int - 1) / 7 + 1)"}[period]
    rows = db.execute(text(f"""
        SELECT {key} AS k, COUNT(*) AS sessions, COALESCE(SUM(ws.reps_valid), 0) AS valid_reps,
               {ACC} / NULLIF({ACC_DEN}, 0) AS accuracy, COALESCE(SUM(ws.active_seconds), 0) AS active_s,
               COALESCE({ACC}, 0) AS acc_num, COALESCE({ACC_DEN}, 0) AS acc_den
        FROM workout_sessions ws WHERE {base} AND {IN_RANGE}
        GROUP BY 1 ORDER BY 1"""), _params(user, start, end, tz, mode=mode)).mappings().all()
    got = {r["k"]: r for r in rows}

    def bucket(k, label):
        r = got.get(k)
        return {"key": str(k), "label": label, "sessions": r["sessions"] if r else 0,
                "valid_reps": int(r["valid_reps"]) if r else 0,
                "accuracy": round(float(r["accuracy"]), 1) if r and r["accuracy"] is not None else None,
                "active_minutes": round(r["active_s"] / 60, 1) if r else 0}

    if period == "day":
        buckets = [bucket(h, _hour_label(h)) for h in sorted(got)]
    elif period == "week":
        buckets = [bucket(start + timedelta(days=i), WEEKDAYS[i]) for i in range(7)]
    else:
        n_weeks = ((end - start).days - 1) // 7 + 1
        buckets = [bucket(i, f"W{i}") for i in range(1, n_weeks + 1)]
    best = M.best_bucket(buckets)
    totals = {"sessions": sum(b["sessions"] for b in buckets), "valid_reps": sum(b["valid_reps"] for b in buckets),
              "active_minutes": round(sum(b["active_minutes"] for b in buckets), 1),
              "accuracy": _ratio(sum(float(r["acc_num"]) for r in rows), sum(float(r["acc_den"]) for r in rows))}
    return {"period": period, "start": start.isoformat(), "end": end.isoformat(), "buckets": buckets,
            "best_bucket": best, "totals": totals, "timezone": tz.key}


def _hour_label(h: int) -> str:
    return f"{(h % 12) or 12} {'AM' if h < 12 else 'PM'}"


def _ratio(num: float, den: float) -> float | None:
    return round(num / den, 1) if den else None


# ── exercises ────────────────────────────────────────────────────────────────
def _error_counts(db: Session, user: User, tz: ZoneInfo, start: date | None, end: date | None, exercise: str | None,
                  mode: str | None = None):
    where = _base(mode)
    params = {"uid": user.id, "ex": list(M.EXERCISE_TYPES), "mode": mode}
    if start is not None:
        where += f" AND {IN_RANGE}"
        params.update(_params(user, start, end, tz, mode=mode))
    if exercise:
        where += " AND ws.exercise_type = :one"
        params["one"] = exercise
    return db.execute(text(f"""
        SELECT ws.exercise_type, e.key, SUM(e.value::int) AS n
        FROM workout_sessions ws, jsonb_each_text(COALESCE(ws.error_counts, '{{}}'::jsonb)) e
        WHERE {where} AND e.value ~ '^[0-9]+$'
        GROUP BY 1, 2"""), params).all()


def exercises(db: Session, user: User, tz: ZoneInfo, period: str | None, mode: str | None = None) -> dict:
    base = _base(mode)
    today = _today(tz)
    if period:
        start, end, pstart, pend = period_range(period, today)
        where, params = f"{base} AND {IN_RANGE}", _params(user, start, end, tz, mode=mode)
    else:
        start = end = pstart = pend = None
        where, params = base, {"uid": user.id, "ex": list(M.EXERCISE_TYPES), "mode": mode}
    rows = db.execute(text(f"""
        SELECT ws.exercise_type AS ex, COUNT(*) AS sessions, COALESCE(SUM(ws.reps_valid), 0) AS reps,
               {ACC} / NULLIF({ACC_DEN}, 0) AS accuracy, MAX(ws.overall_score) AS best
        FROM workout_sessions ws WHERE {where} GROUP BY 1"""), params).mappings().all()
    prev = {}
    if period:
        prev = {r["ex"]: r["accuracy"] for r in db.execute(text(f"""
            SELECT ws.exercise_type AS ex, {ACC} / NULLIF({ACC_DEN}, 0) AS accuracy
            FROM workout_sessions ws WHERE {base} AND {IN_RANGE} GROUP BY 1"""), _params(user, pstart, pend, tz, mode=mode)).mappings()}
    errs: dict[str, dict[str, int]] = {}
    for ex, key, n in _error_counts(db, user, tz, start, end, None, mode):
        base, _ = M.error_base(key)
        errs.setdefault(ex, {})
        errs[ex][base] = errs[ex].get(base, 0) + int(n)
    out = []
    for r in sorted(rows, key=lambda r: -r["sessions"]):
        acc = round(float(r["accuracy"]), 1) if r["accuracy"] is not None else None
        p = prev.get(r["ex"])
        top = max(errs.get(r["ex"], {}).items(), key=lambda kv: kv[1], default=None)
        out.append({
            "exercise_type": r["ex"], "sessions": r["sessions"], "total_valid_reps": int(r["reps"]),
            "accuracy": acc, "best_session_accuracy": round(float(r["best"]), 1) if r["best"] is not None else None,
            "top_error": {"key": top[0], "label": M.error_label(top[0]), "count": top[1]} if top else None,
            "trend": round(acc - float(p), 1) if acc is not None and p is not None else None,
        })
    return {"period": period or "all", "exercises": out, "timezone": tz.key}


# ── errors ───────────────────────────────────────────────────────────────────
def errors(db: Session, user: User, tz: ZoneInfo, period: str | None, exercise: str | None) -> dict:
    today = _today(tz)
    if period:
        start, end, pstart, pend = period_range(period, today)
    else:
        start = end = pstart = pend = None

    def merged(rows):
        out: dict[str, dict] = {}
        for _, key, n in rows:
            base, side = M.error_base(key)
            e = out.setdefault(base, {"key": base, "label": M.error_label(base), "count": 0, "sides": {}})
            e["count"] += int(n)
            e["sides"][side] = e["sides"].get(side, 0) + int(n)
        return out

    cur = merged(_error_counts(db, user, tz, start, end, exercise))
    prev = merged(_error_counts(db, user, tz, pstart, pend, exercise)) if period else {}
    top = sorted(cur.values(), key=lambda e: -e["count"])[:6]
    for e in top:
        p = prev.get(e["key"], {}).get("count", 0) if period else None   # none last period = 0
        e["trend"] = (e["count"] - p) if p is not None else None
    return {"period": period or "all", "exercise": exercise, "errors": top, "timezone": tz.key}


# ── key metrics ──────────────────────────────────────────────────────────────
def key_metrics(db: Session, user: User, tz: ZoneInfo, exercise: str | None, weeks: int) -> dict:
    today = _today(tz)
    week0 = today - timedelta(days=today.weekday()) - timedelta(weeks=weeks - 1)
    params = _params(user, week0, today + timedelta(days=1), tz)
    where = f"{BASE} AND {IN_RANGE} AND rd.valid AND rd.key_metric IS NOT NULL"
    if exercise:
        where += " AND ws.exercise_type = :one"
        params["one"] = exercise
    rows = db.execute(text(f"""
        SELECT ws.exercise_type AS ex, date_trunc('week', {LOCAL})::date AS wk,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY rd.key_metric) AS median, COUNT(*) AS reps
        FROM rep_data rd JOIN exercise_sets es ON es.id = rd.set_id JOIN workout_sessions ws ON ws.id = es.session_id
        WHERE {where} GROUP BY 1, 2 ORDER BY 1, 2"""), params).mappings().all()
    by_ex: dict[str, list] = {}
    for r in rows:
        by_ex.setdefault(r["ex"], []).append({"week_start": r["wk"].isoformat(), "median": round(float(r["median"]), 1),
                                              "reps": r["reps"]})
    out = []
    for ex, wk in by_ex.items():
        meta = M.KEY_METRICS[ex]
        first, last = wk[0], wk[-1]
        middle = wk[len(wk) // 2] if len(wk) >= 3 else None
        out.append({"exercise_type": ex, **meta, "weeks": wk, "first": first, "middle": middle, "latest": last,
                    "trend": M.trend(first["median"], last["median"], meta["better"]) if len(wk) > 1 else None})
    return {"weeks": weeks, "exercises": out, "timezone": tz.key}
