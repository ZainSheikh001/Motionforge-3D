"""Habit XP (Checkpoint 6b, migration 021): consistency only. DESIGN CHOICES (amounts set by the team):

  habit  log_day:<local date>        +10  a local day with 2 or more meals logged                 (once a day)
  habit  plan_session:<group_id>     +15  a planned SESSION done: its LAST planned set reached (set_number ≥ the
                                          target's sets, a 'plan' set; the app only offers "Today's plan" on
                                          the day it's planned). One per session however many sets (agreed
                                          in nutrition_v2_plan 6b-3; the same "done" rule as My Plan)  (once)
  habit  protein:<local date>        +10  the day's protein ≥ the protein target in effect that day (once a day), and calories
                                          not above PROTEIN_KCAL_MAX × the calorie target (E2E 2026-12-06: never for over-eating)
  cap    150 XP per local week (Mon–Sun) from these sources together; awarded in date order, the last one trimmed

Never XP for eating less, for a deficit or for weight lost; no penalties (only the existing revoke when the
qualifying data is deleted). Only for users with the nutrition layer ON, so everyone else's XP is unchanged.

It REUSES the existing ledger as it is (gamification.service.Ledger: UNIQUE (user, source, source_id), revoke
rows, never editing a row) and keeps the profile cache = SUM(xp_events), the same rule the existing sync uses.
The existing XP rules (session XP, badges, challenges, daily cap, levels) are not changed.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.gamification import catalog as C
from app.gamification.models import GamificationProfile
from app.gamification.service import Ledger
from app.nutrition.journey import week_start
from app.nutrition.journey_service import target_history, target_on
from app.nutrition.models import MealLog
from app.preferences.models import UserPreferences
from app.sessions.models import WorkoutSession
from app.timeutil import as_utc
from app.users.models import User

XP = {"log_day": 10, "plan_session": 15, "protein": 10}          # DESIGN CHOICES
PROTEIN_KCAL_MAX = 1.10                                            # DESIGN CHOICE: protein habit only up to 110 % of the kcal target
WEEKLY_CAP = 150                                                  # DESIGN CHOICE
MIN_MEALS = 2
LABEL = {"log_day": "Habit: day logged (2+ meals)", "plan_session": "Habit: planned session done",
         "protein": "Habit: protein target met"}
ORDER = {"log_day": 0, "protein": 1, "plan_session": 2}


def _local(dt: datetime, tz: str | None) -> date:
    try:
        return as_utc(dt).astimezone(ZoneInfo(tz or "UTC")).date()
    except Exception:
        return as_utc(dt).date()


def _noon_utc(d: date, tz: str) -> datetime:
    try:
        return datetime.combine(d, time(12), ZoneInfo(tz)).astimezone(ZoneInfo("UTC"))
    except Exception:
        return datetime.combine(d, time(12), ZoneInfo("UTC"))


def facts(db: Session, user: User) -> list[dict]:
    """Every habit the user's data qualifies for: [{kind, key, day, at}] (before the weekly cap)."""
    out = []
    meals = db.execute(select(MealLog).where(MealLog.user_id == user.id).options(selectinload(MealLog.items))).scalars().all()
    by_day: dict[date, list] = defaultdict(list)
    tz_of: dict[date, str] = {}
    for m in meals:
        by_day[m.local_date].append(m)
        tz_of[m.local_date] = m.timezone or "UTC"
    hist = target_history(db, user)
    for d, ms in by_day.items():
        if len(ms) >= MIN_MEALS:
            out.append(dict(kind="log_day", key=f"log_day:{d.isoformat()}", day=d, at=_noon_utc(d, tz_of[d])))
        target = target_on(hist, d, "protein") if hist else None
        kcal_target = target_on(hist, d, "kcal") if hist else None
        protein = sum(float(i.protein) for m in ms for i in m.items)
        kcal = sum(float(i.kcal) for m in ms for i in m.items)
        if target and protein >= target and not (kcal_target and kcal > PROTEIN_KCAL_MAX * kcal_target):
            out.append(dict(kind="protein", key=f"protein:{d.isoformat()}", day=d, at=_noon_utc(d, tz_of[d])))
    for s in db.execute(select(WorkoutSession).where(WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
                                                     WorkoutSession.source == "plan", WorkoutSession.target_reached.is_(True))).scalars():
        sets = (s.target or {}).get("sets") or 1
        if (s.set_number or 1) < sets:                               # not the session's last set: no habit XP yet
            continue
        out.append(dict(kind="plan_session", key=f"plan_session:{s.group_id or s.id}", day=_local(s.started_at, s.timezone),
                        at=as_utc(s.ended_at or s.started_at)))
    return out


def awards(fs: list[dict]) -> dict[str, dict]:
    """Apply the amounts and the weekly cap → {source_id: {amount, kind, day, at, capped}}."""
    out = {}
    used: dict[date, int] = defaultdict(int)
    for f in sorted(fs, key=lambda f: (f["day"], ORDER[f["kind"]], f["key"])):
        ws = week_start(f["day"])
        amount = min(XP[f["kind"]], WEEKLY_CAP - used[ws])
        if amount <= 0:
            continue
        used[ws] += amount
        out[f["key"]] = dict(amount=amount, kind=f["kind"], day=f["day"], at=f["at"], capped=amount < XP[f["kind"]])
    return out


def reconcile(db: Session, user: User) -> dict:
    """Bring the user's habit events in line with their data (idempotent). Layer OFF → nothing is awarded (and
    nothing earlier is touched). Returns this week's habit XP."""
    p = db.get(UserPreferences, user.id)
    if not (p and p.nutrition_enabled):
        return dict(active=False, week_xp=0, cap=WEEKLY_CAP, entries=[])
    # E2E 2026-12-06: two syncs at once (the page fires it twice) raced on the unique ledger key → a 500. One sync per user
    # at a time (a transaction-level advisory lock); the second then sees the first one's events and adds nothing.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": f"habits:{user.id}"})
    want = awards(facts(db, user))
    ledger = Ledger(db, user)
    for e in [e for e in ledger.events if e.source == "habit" and not ledger.revoked(e)]:
        base = e.source_id.split("#")[0]
        if base not in want or want[base]["amount"] != e.amount:
            ledger.revoke(e, "habit no longer qualifies" if base not in want else "weekly cap recalculated")
    for key, a in want.items():
        if ledger.active("habit", key) is None:
            ledger.add("habit", key, a["amount"], {"label": LABEL[a["kind"]], "kind": a["kind"], "day": a["day"].isoformat(),
                                                   "capped": a["capped"], "design_choice": True}, a["at"])
    # the cache stays SUM(ledger) — the same rule as gamification.service.sync step 4
    total = ledger.total()
    prof = db.execute(select(GamificationProfile).where(GamificationProfile.user_id == user.id)).scalar_one_or_none()
    if prof is None:
        prof = GamificationProfile(user_id=user.id)
        db.add(prof)
    lvl = C.level_for_xp(total)
    prof.xp_points, prof.level, prof.level_title = total, lvl, C.level_title(lvl)
    try:
        db.commit()
    except IntegrityError:                   # another sync already wrote the same events: nothing is lost
        db.rollback()
    return summary(db, user)


def summary(db: Session, user: User, today: date | None = None) -> dict:
    p = db.get(UserPreferences, user.id)
    ledger = Ledger(db, user)
    active = [e for e in ledger.events if e.source == "habit" and not ledger.revoked(e)]
    today = today or datetime.now(ZoneInfo("UTC")).date()
    ws = week_start(today)
    week = [e for e in active if (e.breakdown or {}).get("day") and ws <= date.fromisoformat(e.breakdown["day"]) <= ws + timedelta(days=6)]
    return dict(active=bool(p and p.nutrition_enabled), week_xp=sum(e.amount for e in week), cap=WEEKLY_CAP, amounts=XP,
                entries=[dict(source_id=e.source_id, label=(e.breakdown or {}).get("label"), amount=e.amount,
                              day=(e.breakdown or {}).get("day"), capped=(e.breakdown or {}).get("capped", False))
                         for e in sorted(active, key=lambda e: e.created_at, reverse=True)[:20]])
