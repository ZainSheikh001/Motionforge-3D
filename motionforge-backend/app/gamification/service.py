"""Gamification — the backend is the single source of truth for XP, levels, badges, challenges
and the leaderboard. Rules live in engine.py (pure) and catalog.py (numbers); this module loads
the user's completed sessions, writes the ledger and keeps the profile cache in step.

One function, `sync`, reconciles everything with the sessions and is idempotent:
  * every completed session has exactly one award event (`session` when saved live,
    `backfill` for history); events of sessions that no longer exist are revoked
  * badges: earned once (historical earned_at), removed + revoked when no longer met
  * weekly challenges: assigned lazily per week, progress recomputed, completion awarded once,
    reverted when the data behind it is deleted, expired after the week
  * the gamification_profiles cache = SUM(ledger), level, streaks
award_for_session, rebuild_profile, the backfill script, session deletion and every
GET /gamification/me all go through it — so a failed award heals itself on the next call.
"""
import logging
import math
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session, selectinload

from app.analytics.metrics import EXERCISE_TYPES, streaks
from app.gamification import catalog as C
from app.gamification import engine as E
from app.gamification.models import GamificationProfile, UserBadge, UserChallenge, XpEvent
from app.profiles.models import Profile
from app.sessions.models import ExerciseSet, WorkoutSession
from app.timeutil import as_utc, iso, utcnow
from app.users.models import User

log = logging.getLogger(__name__)

AWARD_SOURCES = ("session", "backfill")

# re-exported for callers / tests
level_for_xp = C.level_for_xp
total_xp_for_level = C.total_xp_for_level
level_title = C.level_title
compute_session_xp = E.compute_session_xp


# ── helpers ──────────────────────────────────────────────────────────────────
def _zone(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def parse_tz(name: str | None) -> str | None:
    """Validate a ?tz= value (422 when it's not an IANA zone)."""
    if not name:
        return None
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(status_code=422, detail=f"unknown timezone {name!r}")
    return name


def _local_date(dt: datetime, tz_name: str | None) -> date:
    """Local calendar date of a UTC instant (aware, or naive = UTC) in `tz_name`."""
    return as_utc(dt).astimezone(_zone(tz_name)).date()


def _utc(d: date, tz: ZoneInfo) -> datetime:
    """Local midnight of `d` as an aware UTC instant."""
    return datetime.combine(d, time(), tz).astimezone(dt_timezone.utc)


def _user_tz(db: Session, user: User, tz_name: str | None) -> ZoneInfo:
    if tz_name:
        return _zone(tz_name)
    latest = db.execute(text("SELECT timezone FROM workout_sessions WHERE user_id = :u ORDER BY started_at DESC LIMIT 1"),
                        {"u": user.id}).scalar()
    return _zone(latest)


def load_facts(db: Session, user: User) -> list[E.Fact]:
    """The user's completed exercise sessions (posture analysis and incomplete sessions earn nothing)."""
    rows = db.execute(
        select(WorkoutSession)
        .where(WorkoutSession.user_id == user.id, WorkoutSession.status == "completed",
               WorkoutSession.exercise_type.in_(EXERCISE_TYPES))
        .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps))
        .order_by(WorkoutSession.started_at)
    ).scalars().all()
    facts = []
    for s in rows:
        reps = [E.Rep(bool(r.valid), float(r.accuracy_score) if r.accuracy_score is not None else None,
                      tuple(e.get("key", "") for e in (r.errors_detected or []) if isinstance(e, dict)))
                for st in s.sets for r in st.reps]
        started = as_utc(s.started_at or s.created_at)
        facts.append(E.Fact(id=str(s.id), exercise=s.exercise_type, started_at=started, ended_at=as_utc(s.ended_at) or started,
                            local_date=_local_date(started, s.timezone),
                            score=float(s.overall_score) if s.overall_score is not None else None, reps=reps,
                            session_errors=E.session_form_errors(s.error_counts),
                            group_id=s.group_id, set_number=s.set_number))
    return facts


class Ledger:
    """The user's XP events in memory, with idempotent add / revoke."""

    def __init__(self, db: Session, user: User):
        self.db, self.user = db, user
        self.events: list[XpEvent] = db.execute(select(XpEvent).where(XpEvent.user_id == user.id)
                                                .order_by(XpEvent.created_at)).scalars().all()
        self.ids = {(e.source, e.source_id) for e in self.events}
        self.added: list[XpEvent] = []

    @staticmethod
    def revoke_key(e: XpEvent) -> str:
        return e.source_id if e.source in AWARD_SOURCES else f"{e.source}:{e.source_id}"

    def revoked(self, e: XpEvent) -> bool:
        return ("revoke", self.revoke_key(e)) in self.ids

    def active(self, source: str | tuple, base: str) -> XpEvent | None:
        """The latest unrevoked event for `base` (source_id is base or base#n)."""
        sources = (source,) if isinstance(source, str) else source
        hits = [e for e in self.events if e.source in sources and e.source_id.split("#")[0] == base and not self.revoked(e)]
        return hits[-1] if hits else None

    def add(self, source: str, base: str, amount: int, breakdown: dict, created_at: datetime) -> XpEvent:
        sid, n = base, 1
        while (source, sid) in self.ids:
            n += 1
            sid = f"{base}#{n}"
        e = XpEvent(user_id=self.user.id, source=source, source_id=sid, amount=int(amount),
                    breakdown=breakdown, created_at=created_at)
        self.db.add(e)
        self.events.append(e)
        self.ids.add((source, sid))
        self.added.append(e)
        return e

    def revoke(self, e: XpEvent, why: str) -> XpEvent | None:
        if self.revoked(e) or e.source == "revoke":
            return None
        label = (e.breakdown or {}).get("label", e.source)
        # dated like the original so period totals (leaderboard weeks) stay consistent
        return self.add("revoke", self.revoke_key(e), -e.amount, {"label": f"Removed: {label}", "why": why},
                        e.created_at)

    def total(self) -> int:
        return sum(e.amount for e in self.events)


def _badge_out(b: dict) -> dict:
    return {k: b[k] for k in ("key", "name", "description", "icon", "xp_reward")}


def _challenge_meta(key: str) -> dict:
    c = C.CHALLENGE_BY_KEY[key]
    return {"key": key, "title": c["title"], "description": c["description"], "unit": c["unit"], "exercise": c["exercise"]}


# ── the reconcile step ───────────────────────────────────────────────────────
def sync(db: Session, user: User, *, tz_name: str | None = None, trigger_session_id=None,
         now: datetime | None = None, recompute: bool = False) -> dict:
    """Bring ledger, badges, challenges and the cache in line with the user's completed
    sessions. Returns a context for the read endpoints. Call inside a transaction (savepoint).
    recompute=True also re-checks every existing session award against the CURRENT rules and
    corrects it in the ledger (revoke + corrected award — rows are never edited)."""
    tz = _user_tz(db, user, tz_name)
    now = as_utc(now) if now else utcnow()
    today = now.astimezone(tz).date()
    facts = load_facts(db, user)
    by_id = {f.id: f for f in facts}
    ledger = Ledger(db, user)
    total_before = ledger.total()
    trigger = str(trigger_session_id) if trigger_session_id else None

    # 1 — session XP: revoke awards of sessions that are gone, award every completed session once
    for e in list(ledger.events):
        if e.source in AWARD_SOURCES and e.source_id.split("#")[0] not in by_id:      # (#n = a corrected award)
            ledger.revoke(e, "session deleted")
    day_used: dict[str, int] = {}
    # anti-farming (2026-12-06): base / perfect-session bonus once per exercise per local day
    base_paid: set[tuple] = set()
    perfect_paid: set[tuple] = set()
    if not recompute:
        for e in ledger.events:
            if e.source in AWARD_SOURCES and not ledger.revoked(e):
                bd0 = e.breakdown or {}
                d = bd0.get("local_date")
                day_used[d] = day_used.get(d, 0) + e.amount
                if bd0.get("base"):
                    base_paid.add((d, bd0.get("exercise")))
                if bd0.get("perfect_session_xp"):
                    perfect_paid.add((d, bd0.get("exercise")))
    for f in facts:
        current = ledger.active(AWARD_SOURCES, f.id)
        if current and not recompute:
            continue
        d = f.local_date.isoformat()
        amount, bd = E.compute_session_xp(f, day_used.get(d, 0), first_base=(d, f.exercise) not in base_paid,
                                          first_perfect=(d, f.exercise) not in perfect_paid)
        day_used[d] = day_used.get(d, 0) + amount
        if bd.get("base"):
            base_paid.add((d, f.exercise))
        if bd.get("perfect_session_xp"):
            perfect_paid.add((d, f.exercise))
        name = C.EXERCISE_NAMES.get(f.exercise, f.exercise)
        bd.update(local_date=d, exercise=f.exercise, valid_reps=len(f.valid_reps), score=f.score,
                  label=f"Workout: {name}" if f.id == trigger else f"Workout: {name} (earlier)")
        if current:
            parts = ("base", "rep_xp", "perfect_set_xp", "perfect_session_xp")
            old = current.breakdown or {}
            if current.amount == amount and all(old.get(k) == bd.get(k) for k in parts):
                continue
            # correction: keep what the summary showed (level, badges, challenges, label)
            keep = {k: old[k] for k in ("label", "level_before", "level_after", "new_badges", "completed_challenges") if k in old}
            ledger.revoke(current, "recomputed with the current XP rules")
            ledger.add(current.source, f.id, amount, {**bd, **keep, "corrected": True}, current.created_at)
            continue
        ledger.add("session" if f.id == trigger else "backfill", f.id, amount, bd, f.ended_at)

    # 2 — badges
    states = E.badge_states(facts, today)
    owned = {b.badge_key: b for b in db.execute(select(UserBadge).where(UserBadge.user_id == user.id)).scalars()}
    new_badges = []
    for b in C.BADGES:
        k, s = b["key"], states[b["key"]]
        row = owned.get(k)
        if s["met"] and row is None:
            q = s["qualifying"]
            db.add(UserBadge(user_id=user.id, badge_key=k, earned_at=q.ended_at, session_id=q.id))
            if not ledger.active("badge", k):
                ledger.add("badge", k, b["xp_reward"], {"label": f"Badge: {b['name']}", "session_id": q.id}, q.ended_at)
            new_badges.append(_badge_out(b))
        # earned badges are permanent unless their qualifying session was deleted (a rule change never takes one away)
        elif not s["met"] and row is not None and (row.session_id is None or str(row.session_id) not in by_id):
            db.delete(row)
            ev = ledger.active("badge", k)
            if ev:
                ledger.revoke(ev, "badge condition no longer met")
            owned.pop(k)

    # 3 — weekly challenges (current week + every week with a session)
    # only the plan column — profile rows may predate other columns
    plan = E.plan_exercises(db.execute(select(Profile.workout_plan).where(Profile.user_id == user.id)).scalar_one_or_none())
    rows = db.execute(select(UserChallenge).where(UserChallenge.user_id == user.id)).scalars().all()
    by_week: dict[date, list[UserChallenge]] = {}
    for r in rows:
        by_week.setdefault(r.week_start, []).append(r)
    current_ws = E.week_start(today)
    weeks = sorted({current_ws} | {E.week_start(f.local_date) for f in facts} | set(by_week))
    completed_now = []
    for ws in weeks:
        week_facts = [f for f in facts if ws <= f.local_date < ws + timedelta(days=7)]
        if ws not in by_week:
            pool = plan | {f.exercise for f in facts if ws - timedelta(days=C.RECENT_DAYS) <= f.local_date < ws}
            before = sum(1 for f in facts if f.local_date < ws)
            prev = [r.challenge_key for r in by_week.get(ws - timedelta(days=7), [])]
            by_week[ws] = []
            for a in E.assign_week(str(user.id), ws, pool, before, prev):
                r = UserChallenge(user_id=user.id, challenge_key=a["key"], week_start=ws, target=a["target"],
                                  xp_reward=a["xp_reward"], progress=0, status="active")
                db.add(r)
                by_week[ws].append(r)
        over = today >= ws + timedelta(days=7)
        for r in by_week[ws]:
            meta = C.CHALLENGE_BY_KEY.get(r.challenge_key)
            if meta is None:                     # retired challenge key — leave it as it was
                continue
            progress, done_by = E.challenge_progress(meta, week_facts, r.target)
            r.progress = min(progress, r.target)
            if done_by is not None and r.status != "completed":
                r.status, r.completed_at, r.completed_session_id = "completed", done_by.ended_at, done_by.id
                db.flush()                       # r.id for the ledger key
                if not ledger.active("challenge", str(r.id)):
                    ledger.add("challenge", str(r.id), r.xp_reward,
                               {"label": f"Challenge: {meta['title']}", "key": r.challenge_key,
                                "week_start": ws.isoformat()}, done_by.ended_at)
                completed_now.append({**_challenge_meta(r.challenge_key), "xp_reward": r.xp_reward})
            elif (done_by is None and r.status == "completed"
                  and (r.completed_session_id is None or str(r.completed_session_id) not in by_id)):
                ev = ledger.active("challenge", str(r.id))
                if ev:
                    ledger.revoke(ev, "challenge progress reverted")
                r.completed_at = r.completed_session_id = None
                r.status = "expired" if over else "active"
            elif r.status != "completed":
                r.status = "expired" if over else "active"

    # 4 — the cache
    total = ledger.total()
    level = C.level_for_xp(total)
    days = {f.local_date for f in facts}
    cur, best = streaks(days, today)
    prof = db.execute(select(GamificationProfile).where(GamificationProfile.user_id == user.id)).scalar_one_or_none()
    if prof is None:
        prof = GamificationProfile(user_id=user.id)
        db.add(prof)
    prof.xp_points, prof.level, prof.level_title = total, level, C.level_title(level)
    prof.current_streak, prof.best_streak, prof.total_sessions = cur, best, len({f.workout for f in facts})
    if facts:
        prof.last_awarded_session_at = max(f.ended_at for f in facts)

    # what the save response shows: kept on the session's own event so it can be re-read later
    if trigger:
        ev = ledger.active("session", trigger)
        if ev is not None and ev in ledger.added:
            ev.breakdown = {**(ev.breakdown or {}), "level_before": C.level_for_xp(total_before), "level_after": level,
                            "new_badges": [b["key"] for b in new_badges],
                            "completed_challenges": completed_now}
    db.flush()
    return {"tz": tz, "today": today, "facts": facts, "states": states, "ledger": ledger, "profile": prof,
            "plan": plan, "rows_by_week": by_week, "current_ws": current_ws}


def _safe_sync(db: Session, user: User, **kw) -> dict | None:
    """sync in a savepoint: a gamification bug is logged and never rolls back the caller's work.
    The next sync (any GET /gamification/me or rebuild) repairs it."""
    try:
        with db.begin_nested():
            return sync(db, user, **kw)
    except Exception:  # noqa: BLE001 — never lose the workout because of XP
        log.exception("gamification sync failed for user %s", user.id)
        return None


def award_for_session(db: Session, user: User, session: WorkoutSession) -> dict | None:
    """Called inside the /sessions/complete transaction after the session rows are flushed."""
    _safe_sync(db, user, tz_name=session.timezone, trigger_session_id=session.id)
    return events_for_session(db, user, session.id)


def rebuild_profile(db: Session, user: User, tz_name: str | None = None, recompute: bool = False) -> dict:
    """Recompute everything for one user from sessions + ledger (backfill, repair, after delete).
    recompute=True also corrects existing session awards to the current XP rules."""
    return sync(db, user, tz_name=tz_name, recompute=recompute)


def after_session_deleted(db: Session, user: User) -> None:
    """The session row is already deleted (flushed): revoke its XP, re-evaluate the rest."""
    _safe_sync(db, user)


def events_for_session(db: Session, user: User, session_id) -> dict:
    """gamification_events for one session — from the ledger, so a repeat save or reopening the
    summary later shows the same thing. xp_earned = the session's own XP; total_xp_earned adds
    the badges and challenges it unlocked."""
    sid = str(session_id)
    ev = Ledger(db, user).active(AWARD_SOURCES, sid)        # the current award (after any correction)
    s = db.execute(select(WorkoutSession).where(WorkoutSession.id == session_id, WorkoutSession.user_id == user.id)).scalar_one_or_none()
    if ev is None:
        reason = "not_completed" if s is not None and s.status != "completed" else "pending"
        return {"eligible": reason != "not_completed", "status": reason, "xp_earned": 0, "total_xp_earned": 0,
                "breakdown": None, "level_before": None, "level_after": None, "leveled_up": False,
                "new_badges": [], "completed_challenges": []}
    bd = ev.breakdown or {}
    badges = [_badge_out(C.BADGE_BY_KEY[k]) for k in bd.get("new_badges", []) if k in C.BADGE_BY_KEY]
    challenges = bd.get("completed_challenges", [])
    lb, la = bd.get("level_before"), bd.get("level_after")
    return {
        "eligible": True, "status": "awarded", "source": ev.source,
        "xp_earned": ev.amount,
        "total_xp_earned": ev.amount + sum(b["xp_reward"] for b in badges) + sum(c["xp_reward"] for c in challenges),
        "breakdown": {k: bd[k] for k in ("base", "rep_xp", "perfect_set_xp", "perfect_session_xp", "capped", "uncapped", "corrected") if k in bd},
        "level_before": lb, "level_after": la, "leveled_up": bool(lb and la and la > lb),
        "level_title": C.level_title(la) if la else None,
        "new_badges": badges, "completed_challenges": challenges,
    }


# ── read models ──────────────────────────────────────────────────────────────
def _level_block(xp: int) -> dict:
    level = C.level_for_xp(xp)
    cur, nxt = C.total_xp_for_level(level), C.total_xp_for_level(level + 1)
    return {"xp_points": xp, "level": level, "level_title": C.level_title(level),
            "current_level_xp": cur, "next_level_xp": nxt, "xp_into_level": xp - cur,
            "xp_level_span": nxt - cur, "xp_to_next_level": nxt - xp,
            "level_progress_percent": E.pct(xp - cur, nxt - cur)}


def _challenge_out(r: UserChallenge, tz: ZoneInfo) -> dict:
    meta = C.CHALLENGE_BY_KEY[r.challenge_key]
    return {
        "id": str(r.id), **_challenge_meta(r.challenge_key), "xp_reward": r.xp_reward,
        "progress": r.progress, "target": r.target, "progress_percent": E.pct(r.progress, r.target),
        "status": r.status, "week_start": r.week_start.isoformat(),
        "ends_at": iso(_utc(r.week_start + timedelta(days=7), tz)),
        "completed_at": iso(r.completed_at),
        "hint": E.challenge_hint(r.progress, r.target, meta["unit"]),
    }


def _event_out(e: XpEvent) -> dict:
    bd = e.breakdown or {}
    return {"source": e.source, "amount": e.amount, "label": bd.get("label", e.source),
            "created_at": iso(e.created_at)}


def needs_sync(db: Session, user: User, current_ws: date) -> bool:
    """One query: is there anything for sync to do? (a completed session without an award,
    this week not assigned yet, or a past week's challenge still active). Reads are otherwise
    write-free — GET /me used to run the full sync every time (~17 statements, 5–9 s on the
    Supabase link), which timed the Dashboard's level card out."""
    row = db.execute(text("""
        SELECT
          EXISTS (SELECT 1 FROM workout_sessions ws
                  WHERE ws.user_id = :u AND ws.status = 'completed' AND ws.exercise_type = ANY(:ex)
                    AND NOT EXISTS (SELECT 1 FROM xp_events e WHERE e.user_id = :u AND e.source IN ('session', 'backfill')
                                    AND split_part(e.source_id, '#', 1) = ws.id::text)) AS unawarded,
          NOT EXISTS (SELECT 1 FROM user_challenges WHERE user_id = :u AND week_start = :ws) AS unassigned,
          EXISTS (SELECT 1 FROM user_challenges WHERE user_id = :u AND status = 'active' AND week_start < :ws) AS stale
    """), {"u": user.id, "ex": list(EXERCISE_TYPES), "ws": current_ws}).one()
    return bool(row.unawarded or row.unassigned or row.stale)


def _read_ctx(db: Session, user: User, tz_name: str | None) -> dict:
    """What the read endpoints need, syncing (in a savepoint) only when needs_sync says so."""
    tz = _user_tz(db, user, tz_name)
    today = utcnow().astimezone(tz).date()
    ctx = None
    if needs_sync(db, user, E.week_start(today)):
        ctx = _safe_sync(db, user, tz_name=tz_name)
        db.commit()
    if ctx is None:                      # nothing to do, or the sync failed — serve what's stored
        facts = load_facts(db, user)
        ctx = {"tz": tz, "today": today, "facts": facts, "states": E.badge_states(facts, today),
               "current_ws": E.week_start(today),
               "plan": E.plan_exercises(db.execute(select(Profile.workout_plan).where(Profile.user_id == user.id)).scalar_one_or_none())}
    return ctx


def me(db: Session, user: User, tz_name: str | None = None) -> dict:
    ctx = _read_ctx(db, user, tz_name)
    tz, states = ctx["tz"], ctx["states"]
    xp = db.execute(text("SELECT COALESCE(SUM(amount), 0) FROM xp_events WHERE user_id = :u"), {"u": user.id}).scalar()
    owned = {b.badge_key: b for b in db.execute(select(UserBadge).where(UserBadge.user_id == user.id)).scalars()}
    badges = []
    for b in C.BADGES:
        s, row = states[b["key"]], owned.get(b["key"])
        prog = b["target"] if row else s["progress"]
        badges.append({**_badge_out(b), "earned": row is not None,
                       "earned_at": iso(row.earned_at) if row else None,
                       "progress": prog, "target": b["target"], "progress_percent": E.pct(prog, b["target"]),
                       "unit": b["units"],
                       "remaining_text": None if row else E.badge_remaining_text(b["key"], prog, b["target"])})
    locked = [b for b in badges if not b["earned"]]
    next_badge = min(locked, key=lambda b: (-b["progress_percent"], b["target"]), default=None)
    rows = db.execute(select(UserChallenge).where(UserChallenge.user_id == user.id,
                                                  UserChallenge.week_start == ctx["current_ws"])).scalars().all()
    active = [_challenge_out(r, tz) for r in sorted(rows, key=lambda r: r.challenge_key) if r.challenge_key in C.CHALLENGE_BY_KEY]
    recent = db.execute(select(XpEvent).where(XpEvent.user_id == user.id)
                        .order_by(XpEvent.created_at.desc()).limit(10)).scalars().all()
    days = {f.local_date for f in ctx["facts"]}
    cur_streak, best_streak = streaks(days, ctx["today"])     # from the sessions — never a stale cache
    total_sessions = len({f.workout for f in ctx["facts"]})      # workouts, not individual sets
    return {
        **_level_block(int(xp)),
        "current_streak": cur_streak,
        "best_streak": best_streak,
        "total_sessions": total_sessions,
        "badges": badges, "badges_earned": len(badges) - len(locked), "badges_total": len(badges),
        "next_badge": next_badge,
        "active_challenges": active,
        # ONE goal for the Next Goal card: title, XP, progress and message all from it
        "next_goal": E.next_goal(next_badge, active, total_sessions > 0),
        "suggestion_message": E.suggestion(next_badge, active, total_sessions > 0),
        "recent_xp_events": [_event_out(e) for e in recent],
        "timezone": tz.key,
    }


def challenges(db: Session, user: User, tz_name: str | None = None) -> dict:
    ctx = _read_ctx(db, user, tz_name)
    tz = ctx["tz"]
    today = datetime.now(tz).date()
    ws = E.week_start(today)
    rows = db.execute(select(UserChallenge).where(UserChallenge.user_id == user.id)).scalars().all()
    rows = [r for r in rows if r.challenge_key in C.CHALLENGE_BY_KEY]
    active = [_challenge_out(r, tz) for r in sorted(rows, key=lambda r: r.challenge_key) if r.week_start == ws]
    month0 = _utc(today.replace(day=1), tz)
    done = sorted((r for r in rows if r.status == "completed" and r.completed_at and as_utc(r.completed_at) >= month0),
                  key=lambda r: r.completed_at, reverse=True)
    facts, plan = ctx["facts"], ctx["plan"]
    nxt = ws + timedelta(days=7)
    pool = plan | {f.exercise for f in facts if nxt - timedelta(days=C.RECENT_DAYS) <= f.local_date < nxt}
    upcoming = E.assign_week(str(user.id), nxt, pool, len(facts), [r.challenge_key for r in rows if r.week_start == ws])
    return {
        "active": active,
        "completed_this_month": [{"id": str(r.id), "title": C.CHALLENGE_BY_KEY[r.challenge_key]["title"],
                                  "xp_reward": r.xp_reward, "completed_at": iso(r.completed_at)} for r in done],
        "upcoming": [{**_challenge_meta(u["key"]), "target": u["target"], "xp_reward": u["xp_reward"],
                      "starts_at": iso(_utc(nxt, tz))} for u in upcoming],
        "week_start": ws.isoformat(), "ends_at": iso(_utc(nxt, tz)),
    }


# ── leaderboard ──────────────────────────────────────────────────────────────
def display_name(full_name: str | None) -> str:
    """"Zain Hamza" → "Zain H." — first name + last initial, never an email or a full surname."""
    parts = [p for p in (full_name or "").replace("@", " ").split() if p]
    if not parts or "@" in (full_name or ""):
        return "Athlete"
    first = parts[0][:20].capitalize()
    return f"{first} {parts[-1][0].upper()}." if len(parts) > 1 else first


def initials(name: str) -> str:
    return "".join(p[0] for p in name.replace(".", "").split()[:2]).upper() or "A"


def _period_bounds(period: str, now: datetime) -> tuple:
    """(start, end, prev_start, prev_end) as naive UTC; None = open-ended."""
    tz = ZoneInfo(C.LEADERBOARD_TZ)
    today = as_utc(now).astimezone(tz).date()
    if period == "week":
        a = E.week_start(today)
        return _utc(a, tz), _utc(a + timedelta(days=7), tz), _utc(a - timedelta(days=7), tz), _utc(a, tz)
    if period == "month":
        a = today.replace(day=1)
        b = (a + timedelta(days=32)).replace(day=1)
        p = (a - timedelta(days=1)).replace(day=1)
        return _utc(a, tz), _utc(b, tz), _utc(p, tz), _utc(a, tz)
    if period == "all":
        return None, None, None, now - timedelta(days=C.ALL_TIME_TREND_DAYS)
    raise HTTPException(status_code=422, detail="period must be week, month or all")


def _ranking(db: Session, demo: bool, start, end) -> list[dict]:
    """Ranked, visible users for one period: active, opted in, ≥ 1 completed session, > 0 XP
    in the period, real (or, for a demo account, demo) users. Ties share a rank (1, 2, 2, 4);
    within a tie, whoever reached that XP first comes first."""
    cond, p = [], {"demo": demo, "dom": "%" + C.DEMO_EMAIL_DOMAIN}
    if start is not None:
        cond.append("e.created_at >= :a")
        p["a"] = start
    if end is not None:
        cond.append("e.created_at < :b")
        p["b"] = end
    where = ("WHERE " + " AND ".join(cond)) if cond else ""
    rows = db.execute(text(f"""
        WITH xp AS (SELECT e.user_id, SUM(e.amount) AS xp, MAX(e.created_at) AS last_at FROM xp_events e {where} GROUP BY e.user_id),
             tot AS (SELECT user_id, SUM(amount) AS total FROM xp_events GROUP BY user_id)
        SELECT u.id, u.show_on_leaderboard AS visible, pr.full_name, xp.xp, xp.last_at, COALESCE(tot.total, 0) AS total
        FROM users u
        JOIN xp ON xp.user_id = u.id
        LEFT JOIN tot ON tot.user_id = u.id
        LEFT JOIN profiles pr ON pr.user_id = u.id
        WHERE u.is_active AND (u.email LIKE :dom) = :demo AND xp.xp > 0
          AND EXISTS (SELECT 1 FROM workout_sessions ws WHERE ws.user_id = u.id AND ws.status = 'completed')
    """), p).mappings().all()
    ranked = sorted((dict(r) for r in rows), key=lambda r: (-r["xp"], r["last_at"]))
    prev_xp, rank = None, 0
    for i, r in enumerate(ranked):
        if r["xp"] != prev_xp:
            rank, prev_xp = i + 1, r["xp"]
        r["rank"] = rank
    return ranked


def leaderboard(db: Session, user: User, period: str = "week", limit: int = C.LEADERBOARD_DEFAULT_LIMIT,
                offset: int = 0, now: datetime | None = None) -> dict:
    now = as_utc(now) if now else utcnow()
    a, b, pa, pb = _period_bounds(period, now)
    demo = (user.email or "").lower().endswith(C.DEMO_EMAIL_DOMAIN)
    everyone = _ranking(db, demo, a, b)
    visible = _visible_ranks(everyone)            # ranks among visible users only
    period_xp = next((int(r["xp"]) for r in everyone if r["id"] == user.id), 0)
    mine = next((r for r in visible if r["id"] == user.id), None)
    prev_rank = {r["id"]: r["rank"] for r in _visible_ranks(_ranking(db, demo, pa, pb))}

    def row(r):
        name = display_name(r["full_name"])
        pr = prev_rank.get(r["id"])
        trend = "new" if pr is None else "up" if pr > r["rank"] else "down" if pr < r["rank"] else "same"
        level = C.level_for_xp(int(r["total"]))
        return {"rank": r["rank"], "display_name": name, "initials": initials(name), "level": level,
                "level_title": C.level_title(level), "xp": int(r["xp"]), "trend": trend, "is_you": r["id"] == user.id}

    limit = max(1, min(int(limit), C.LEADERBOARD_MAX_LIMIT))
    offset = max(0, int(offset))
    n = len(visible)
    my_total = db.execute(text("SELECT COALESCE(SUM(amount), 0) FROM xp_events WHERE user_id = :u"), {"u": user.id}).scalar()
    my_level = C.level_for_xp(int(my_total))
    pr_row = db.execute(select(Profile.full_name).where(Profile.user_id == user.id)).scalar_one_or_none()
    my_name = display_name(pr_row)
    hidden = not user.show_on_leaderboard
    me_out = {"display_name": my_name, "initials": initials(my_name), "level": my_level,
              "level_title": C.level_title(my_level), "total_xp": int(my_total),
              "xp": period_xp, "hidden": hidden, "ranked_users": n,
              "rank": None, "percentile": None, "trend": None}
    if not hidden and mine is not None:
        r = row(mine)
        me_out.update(rank=r["rank"], trend=r["trend"],
                      percentile=math.ceil(100 * r["rank"] / n) if n >= C.PERCENTILE_MIN_USERS else None)
    return {"period": period, "demo": demo, "ranked_users": n, "offset": offset, "limit": limit,
            "has_more": offset + limit < n, "rows": [row(r) for r in visible[offset:offset + limit]], "me": me_out,
            "timezone": C.LEADERBOARD_TZ}


def _visible_ranks(ranked: list[dict]) -> list[dict]:
    visible = [dict(r) for r in ranked if r["visible"]]
    prev_xp, rank = None, 0
    for i, r in enumerate(visible):
        if r["xp"] != prev_xp:
            rank, prev_xp = i + 1, r["xp"]
        r["rank"] = rank
    return visible
