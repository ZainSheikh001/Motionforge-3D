"""Injury module service (Parts A–C): the Start check-in ("how does it feel today?" Low / Medium / High, stored in
pain_checkins — no migration), consent, retention and the 14-day summary. Simple Joint Health (2026-12-09): levels and
pauses come from the form score; a Start check-in at another level resets the joint's score (tracker.reset_of). Every query is filtered by
the signed-in user. Session data is READ from the saved records (sessions.service.to_detail); nothing about a workout is
changed."""
import logging
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, selectinload

from app.injury import catalog as C
from app.injury import coaching, tracker
from app.injury.models import InjurySettings, PainCheckin
from app.injury.schemas import PainCheckinIn
from app.profiles.models import Profile
from app.sessions.models import ExerciseSet, WorkoutSession
from app.sessions.service import to_detail
from app.timeutil import iso, utcnow
from app.users.models import User

log = logging.getLogger(__name__)

SELECTABLE = ("squat", "pushup", "dumbbell_bicep_curl", "dumbbell_side_bend",     # frontend VISIBLE_EXERCISES (row hidden,
              "dumbbell_shoulder_press")                                          # press added 2026-12-05)


# ── consent (D1) + retention ─────────────────────────────────────────────────
def consent(db: Session, user: User) -> dict:
    s = db.get(InjurySettings, user.id)
    return {"given": s is not None, "at": iso(s.consent_at) if s else None, "version": s.consent_version if s else None,
            "retention_days": C.RETENTION_DAYS}


def give_consent(db: Session, user: User) -> dict:
    s = db.get(InjurySettings, user.id)
    if s is None:
        db.add(InjurySettings(user_id=user.id, consent_at=utcnow(), consent_version=C.CONSENT_VERSION))
    else:
        s.consent_at, s.consent_version = utcnow(), C.CONSENT_VERSION
    db.commit()
    return consent(db, user)


def purge_old(db: Session, user: User | None, today: date) -> int:
    """Retention (DESIGN CHOICE): check-ins older than 12 months are deleted (one user, or everyone when user is None)."""
    q = delete(PainCheckin).where(PainCheckin.local_date < today - timedelta(days=C.RETENTION_DAYS))
    if user is not None:
        q = q.where(PainCheckin.user_id == user.id)
    n = db.execute(q).rowcount or 0
    db.commit()
    return n


_purged_on: date | None = None                     # the last day everyone's old check-ins were purged (this process)


def purge_daily(db: Session, today: date) -> int | None:
    """The 12-month purge for EVERYONE, at most once a day per backend process: on startup and on the first check-in
    of the day, so users who stop checking in are covered too. Never raises (logged); None = already done today."""
    global _purged_on
    if _purged_on == today:
        return None
    try:
        n = purge_old(db, None, today)
        _purged_on = today
        if n:
            log.info("injury retention: deleted %d pain check-ins older than %d days", n, C.RETENTION_DAYS)
        return n
    except Exception:                                  # retention must never block a check-in or startup
        db.rollback()
        log.exception("injury retention purge failed")
        return None


# ── check-ins ────────────────────────────────────────────────────────────────
def save_checkin(db: Session, user: User, data: PainCheckinIn, today: date) -> dict:
    """The Start check-in: one row per joint per local day (the table's unique key) — a later answer the same day
    REPLACES it (simple Joint Health: the latest answer; no "keep the worse one" merge). `feel` Low / Medium / High is
    stored as score 0 / 3 / 5 (catalog.FEEL_SCORE); an old 0–10 check-in (outbox from an older app) is still accepted."""
    if db.get(InjurySettings, user.id) is None:
        raise PermissionError("consent first: the check-in needs your consent (what is stored, why, export, delete)")
    d = data.local_date or today
    if d > today + timedelta(days=1):                    # +1: a timezone just past midnight
        raise ValueError("a check-in can't be in the future")
    if d < today - timedelta(days=C.RETENTION_DAYS):
        raise ValueError("a check-in can be at most a year old")
    if data.region == "other" and data.exercise is not None and data.exercise not in SELECTABLE:
        raise ValueError("exercise must be one of the app's exercises")
    score = C.FEEL_SCORE[data.feel] if data.feel else data.score
    vals = dict(user_id=user.id, local_date=d, region=data.region, score=score, sharp_pain=data.sharp_pain,
                swelling=data.swelling, numbness=data.numbness, pain_at_rest=data.pain_at_rest,
                exercise=data.exercise if data.region == "other" else None)
    stmt = insert(PainCheckin).values(**vals).on_conflict_do_update(
        constraint="pain_checkins_one_per_day",
        set_={k: vals[k] for k in ("score", "sharp_pain", "swelling", "numbness", "pain_at_rest", "exercise")}
        | {"updated_at": utcnow()},
    ).returning(PainCheckin.id)
    cid = db.execute(stmt).scalar_one()
    db.commit()
    purge_old(db, user, today)
    purge_daily(db, today)
    return db.get(PainCheckin, cid).to_dict()


def list_checkins(db: Session, user: User, since: date) -> list[dict]:
    rows = db.execute(select(PainCheckin).where(PainCheckin.user_id == user.id, PainCheckin.local_date >= since)
                      .order_by(PainCheckin.local_date.desc(), PainCheckin.region)).scalars().all()
    return [r.to_dict() for r in rows]


def _recent_details(db: Session, user: User, now: datetime, days: int = C.TRACKER_WINDOW_DAYS) -> list[dict]:
    lo = now - timedelta(days=days)
    rows = db.execute(select(WorkoutSession).where(WorkoutSession.user_id == user.id, WorkoutSession.started_at >= lo,
                                                   WorkoutSession.started_at <= now)
                      .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps),
                               selectinload(WorkoutSession.flags))
                      .order_by(WorkoutSession.started_at)).scalars().all()
    out = []
    for s in rows:
        d = to_detail(s)
        d["id"] = str(d["id"])
        d["started_at"] = iso(s.started_at)
        out.append(d)
    return out


def paused_out(regions: dict, today: date, tz=None) -> dict:
    """The pauses in force — every joint at High by its score — with the exercises they stop (selectable ones)."""
    return {k: p | {"exercises": [e for e in SELECTABLE if k in C.EXERCISE_REGIONS.get(e, [])]}
            for k, p in coaching.paused_regions(regions, today, tz).items()}


def _resets(db: Session, user: User, now: datetime, days: int = C.TRACKER_WINDOW_DAYS) -> list[dict]:
    """The Start check-ins that can reset a joint's score (catalog BAND_START): knee / spine / shoulder rows saved since
    RESET_SINCE within the window, as [{region, at (the answer's time), feel}]."""
    lo = max(now - timedelta(days=days), _parse_iso(C.RESET_SINCE))
    rows = db.execute(select(PainCheckin).where(PainCheckin.user_id == user.id, PainCheckin.region.in_(C.REGIONS),
                                                PainCheckin.updated_at >= lo)).scalars().all()
    return [{"region": p.region, "at": iso(p.updated_at), "feel": p.to_dict()["feel"]} for p in rows]


def _summary_from(details: list[dict], history, tz: ZoneInfo, now: datetime, resets=()) -> dict:
    today = now.astimezone(tz).date()
    out = tracker.build_injury_summary([d for d in details if _parse_iso(d["started_at"]) <= now], now=now,
                                       today=today, history=history,
                                       resets=[a for a in resets if _parse_iso(a["at"]) <= now])
    out["today"] = today.isoformat()
    out["history_regions"] = history
    out["paused"] = paused_out(out["regions"], today, tz)
    return out


def _parse_iso(t: str) -> datetime:
    return datetime.fromisoformat(str(t).replace("Z", "+00:00"))


def _history(db: Session, user: User) -> list[str]:
    profile = db.execute(select(Profile).where(Profile.user_id == user.id)).scalar_one_or_none()
    return tracker.history_regions(profile.injury_history if profile else "")


def summary(db: Session, user: User, tz: ZoneInfo, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    out = _summary_from(_recent_details(db, user, now), _history(db, user), tz, now, _resets(db, user, now))
    out["consent"] = consent(db, user)
    return out


def context(db: Session, user: User, tz: ZoneInfo, now: datetime | None = None) -> coaching.InjuryContext:
    """The injury context for both Coach paths (I4): summaries now, 7 and 14 days ago, and which joints were at High on
    each of the last 7 days (paused days aren't skipped days) — ONE query, the summaries are pure."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(tz).date()
    details = _recent_details(db, user, now, days=C.TRACKER_WINDOW_DAYS * 2 + 1)
    history = _history(db, user)
    resets = _resets(db, user, now, days=C.TRACKER_WINDOW_DAYS * 2 + 1)
    s_now = _summary_from(details, history, tz, now, resets)
    s_week = _summary_from(details, history, tz, now - timedelta(days=7), resets)
    s_two = _summary_from(details, history, tz, now - timedelta(days=14), resets)
    daily_high = {}
    for i in range(7):
        d = today - timedelta(days=i)
        at = now if i == 0 else datetime.combine(d, datetime.max.time(), tzinfo=tz).astimezone(timezone.utc)
        s = s_now if i == 0 else _summary_from(details, history, tz, at, resets)
        daily_high[d] = {r for r in C.REGIONS if s["regions"][r]["level"] == "High"}
    return coaching.build_context(s_now, s_week, s_two, today, tz, daily_high)


def flags(db: Session, user: User, tz: ZoneInfo) -> list[dict]:
    """The tracker's flags over the window (same error on 3 reps in a row; 2 for an injury-history region)."""
    return summary(db, user, tz)["flags"]


COACH_LEVEL = {"Low": "low", "Medium": "moderate", "High": "high"}


def session_level_now(s: WorkoutSession) -> str | None:
    """#11 (2026-12-07): a saved session's joint level for the Coach ('low' | 'moderate' | 'high' | None), recomputed from
    its saved reps with TODAY's joint-scope rules (tracker.session_level). The level saved with the session
    (injury_summary.overall_level) was computed by the rules of its day and is never rewritten — only no longer read."""
    return COACH_LEVEL.get(tracker.session_level(to_detail(s)))
