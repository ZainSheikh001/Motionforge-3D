"""Calories burned on Analytics (SRS FE-2) — docs/srs_gaps_check.md.

Same periods, buckets, local-calendar rules and completed-session filter as `service.progress`; each saved session's
calories come from `calories.session_kcal` (exercise, valid reps, active time, body weight), computed on the fly: no
column, no migration. The change vs the previous period is only given when the previous period has sessions — never
a made-up delta ("First week" otherwise).
"""
from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.analytics import calories as C
from app.analytics import service as S
from app.users.models import User

FIRST = {"day": "First day", "week": "First week", "month": "First month"}
PREV = {"day": "yesterday", "week": "last week", "month": "last month"}
THIS = {"day": "Today", "week": "This week", "month": "This month"}


def _rows(db: Session, user: User, tz, start, end, mode, key: str):
    return db.execute(text(f"""
        SELECT {key} AS k, ws.exercise_type, ws.reps_valid, ws.active_seconds
        FROM workout_sessions ws WHERE {S._base(mode)} AND {S.IN_RANGE}"""), S._params(user, start, end, tz, mode=mode)).mappings().all()


def calories(db: Session, user: User, tz, period: str, mode: str | None = None) -> dict:
    today = S._today(tz)
    start, end, p_start, p_end = S.period_range(period, today)
    key = {"day": f"EXTRACT(HOUR FROM {S.LOCAL})::int", "week": f"{S.LOCAL}::date",
           "month": f"((EXTRACT(DAY FROM {S.LOCAL})::int - 1) / 7 + 1)"}[period]
    kg = C.profile_weight(db, user)

    def kcal(r) -> int:
        # each session is rounded ONCE, so buckets, exercises (SRS D) and the period total are sums of the same whole
        # numbers and always add up; the Session Summary shows the same rounded value
        return C.session_kcal_whole(r["exercise_type"], r["reps_valid"], r["active_seconds"], kg) or 0

    by: dict = {}
    by_ex: dict = {}
    for r in _rows(db, user, tz, start, end, mode, key):
        b = by.setdefault(r["k"], {"kcal": 0, "sessions": 0})
        k = kcal(r)
        b["kcal"] += k
        b["sessions"] += 1
        e = by_ex.setdefault(r["exercise_type"], {"kcal": 0, "sessions": 0})
        e["kcal"] += k
        e["sessions"] += 1
    prev = _rows(db, user, tz, p_start, p_end, mode, "1")

    def bucket(k, label):
        b = by.get(k)
        return {"key": str(k), "label": label, "kcal": b["kcal"] if b else 0, "sessions": b["sessions"] if b else 0}

    if period == "day":
        buckets = [bucket(h, S._hour_label(h)) for h in sorted(by)]
    elif period == "week":
        buckets = [bucket(start + timedelta(days=i), S.WEEKDAYS[i]) for i in range(7)]
    else:
        n_weeks = ((end - start).days - 1) // 7 + 1
        buckets = [bucket(i, f"W{i}") for i in range(1, n_weeks + 1)]
    total = sum(b["kcal"] for b in by.values())
    sessions = sum(b["sessions"] for b in by.values())
    prev_total = sum(kcal(r) for r in prev) if prev else None
    if prev_total is None:
        delta, delta_text = None, FIRST[period]
    else:
        delta = total - prev_total
        delta_text = f"{'+' if delta >= 0 else '−'}{abs(delta)} kcal vs {PREV[period]}"
    return {"period": period, "start": start.isoformat(), "end": end.isoformat(), "buckets": buckets,
            "total_kcal": total, "sessions": sessions, "total_text": f"{THIS[period]}: {total} kcal",
            "by_exercise": by_ex,                                   # SRS D: per exercise, the same sessions and rounding
            "prev_total_kcal": prev_total, "delta_kcal": delta, "delta_text": delta_text,
            "weight_kg": kg or C.DEFAULT_WEIGHT_KG, "default_weight": kg is None, "timezone": tz.key,
            "method": "MET × body weight × active hours; MET from the 2024 Compendium, adjusted by pace"}
