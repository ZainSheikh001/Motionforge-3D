"""Sessions: save the session record (idempotent, one transaction), list / get / delete.

Every query is scoped to the requesting user — RLS doesn't apply to the backend's direct
connection, so this filter is the real protection. Another user's session is a 404.
"""
from datetime import datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.sessions.models import ExerciseSet, InjuryFlag, RepData, WorkoutSession
from app.sessions.schemas import SessionRecordIn
from app.timeutil import as_utc, iso
from app.users.models import User

# A session counts (accuracy, streaks, charts) when it had real activity and ≥ 1 valid rep.
COMPLETED_MIN_ACTIVE_SECONDS = 20
COMPLETED_MIN_VALID_REPS = 1

# key fragments that mean raw pose data — the app never sends these
RAW_POSE_KEYS = ("landmark", "keypoint", "frames", "video", "image", "pixel", "angle_stream",
                 "angles", "pose_data", "skeleton", "world_coords")


def assert_no_raw_pose(obj, path: str = "") -> None:
    """422 if any key at any depth looks like landmarks / frames / video."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            kl = str(k).lower()
            if any(frag in kl for frag in RAW_POSE_KEYS):
                raise HTTPException(status_code=422,
                                    detail=f"'{path}{k}' looks like raw pose data — only per-rep and per-session summaries are accepted")
            assert_no_raw_pose(v, f"{path}{k}.")
    elif isinstance(obj, list):
        for i, v in enumerate(obj[:MAX_SCAN]):
            assert_no_raw_pose(v, f"{path}{i}.")


MAX_SCAN = 1000


def status_of(rec: SessionRecordIn) -> str:
    """'completed' only when the session's outcome is completed AND the base rule holds (≥ 20 s
    active, ≥ 1 valid rep) — a record can't count itself in. Old records without an outcome:
    the base rule alone."""
    ok = rec.active_seconds >= COMPLETED_MIN_ACTIVE_SECONDS and rec.reps_valid >= COMPLETED_MIN_VALID_REPS
    # a set that reached its reps target counts even when shorter than 20 s (≥ 5 reps per set)
    if set_reached(rec):
        ok = True
    if rec.outcome is not None:
        ok = ok and rec.outcome == "completed"
    return "completed" if ok else "incomplete"


SET_MIN_REPS = 5


def set_reached(rec: SessionRecordIn) -> bool:
    """The session ran a set and reached its reps (≥ SET_MIN_REPS valid reps)."""
    return bool(rec.target_reached and rec.target and rec.set_number
                and rec.reps_valid >= max(SET_MIN_REPS, rec.target.reps))


def _owned(db: Session, user: User, session_id) -> WorkoutSession:
    s = db.execute(
        select(WorkoutSession)
        .where(WorkoutSession.id == session_id, WorkoutSession.user_id == user.id)
        .options(selectinload(WorkoutSession.sets).selectinload(ExerciseSet.reps), selectinload(WorkoutSession.flags))
    ).scalar_one_or_none()
    if s is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return s


def _by_client_id(db: Session, user: User, client_id: UUID) -> WorkoutSession | None:
    s = db.execute(select(WorkoutSession).where(WorkoutSession.client_session_id == client_id)).scalar_one_or_none()
    if s is not None and s.user_id != user.id:
        # a UUID collision across users is practically impossible — refuse rather than leak
        raise HTTPException(status_code=409, detail="client_session_id already used")
    return s


def save_record(db: Session, user: User, rec: SessionRecordIn) -> tuple[WorkoutSession, bool]:
    """Create session + set + reps + flags in one transaction. Idempotent on client_session_id:
    a repeat returns (existing, False)."""
    existing = _by_client_id(db, user, rec.client_session_id)
    if existing is not None:
        return _owned(db, user, existing.id), False

    attempted = rec.reps_valid + rec.reps_rejected
    s = WorkoutSession(
        user_id=user.id, client_session_id=rec.client_session_id, mode=rec.mode,
        exercise_type=rec.exercise_type, started_at=rec.started_at, ended_at=rec.ended_at,
        timezone=rec.timezone, duration_seconds=rec.duration_seconds, active_seconds=rec.active_seconds,
        camera_view=rec.camera_view, overall_score=rec.accuracy_avg, accuracy_best_rep=rec.accuracy_best_rep,
        total_reps=attempted, reps_valid=rec.reps_valid, reps_rejected=rec.reps_rejected,
        status=status_of(rec), outcome=rec.outcome, outcome_reason=rec.outcome_reason,
        plan_date=rec.plan.date if rec.plan else None,
        plan_week=rec.plan.plan_week if rec.plan else None,
        reps_target=rec.plan.reps_target if rec.plan else None,
        rejected_reasons=rec.rejected_reasons, error_counts=rec.error_counts,
        mismatch_episodes=[e.model_dump() for e in rec.mismatch_episodes],
        injury_summary=rec.injury.model_dump(exclude={"flags"}) if rec.injury else None,
        injury_risk_score=rec.injury.overall_score if rec.injury else None,
        app_version=rec.app_version,
        athlete_metrics=_with_server_best(db, user, rec),
        target=rec.target.model_dump() if rec.target else None,
        sets_completed=rec.sets_completed, target_reached=rec.target_reached,
        rest_seconds_total=rec.rest_seconds_total,
        source=rec.source, set_number=rec.set_number, group_id=rec.group_id,
    )
    db.add(s)
    db.flush()
    valid = [r for r in rec.reps if r.valid]
    depth = [r.key_metric for r in valid if r.key_metric is not None]
    speed = [r.duration_ms for r in valid if r.duration_ms is not None]
    st = ExerciseSet(
        session_id=s.id, user_id=user.id, exercise_type=rec.exercise_type, rep_count=rec.reps_valid,
        avg_accuracy=rec.accuracy_avg, avg_speed_ms=sum(speed) / len(speed) if speed else None,
        avg_depth_degrees=sum(depth) / len(depth) if depth else None,
        started_at=rec.started_at, ended_at=rec.ended_at,
    )
    db.add(st)
    db.flush()
    db.bulk_insert_mappings(RepData, [dict(
        set_id=st.id, attempt_index=i, rep_number=r.rep_number if r.valid else None,
        accuracy_score=r.accuracy_score, duration_ms=r.duration_ms, key_metric=r.key_metric,
        depth_degrees=r.key_metric, valid=r.valid, rejected_reason=None if r.valid else r.rejected_reason,
        side=r.side, errors_detected=[e.model_dump(exclude_none=True) for e in r.errors], extra=r.extra,
    ) for i, r in enumerate(rec.reps)])
    if rec.injury and rec.injury.flags:
        db.bulk_insert_mappings(InjuryFlag, [dict(
            session_id=s.id, user_id=user.id, set_id=st.id, risk_level=f.risk_level,
            body_part=f.body_part, description=f.description, flagged_at=rec.ended_at,
        ) for f in rec.injury.flags])
    # XP, badges, challenges — in a savepoint inside this transaction: a gamification failure is
    # logged and repaired by the next sync, it never rolls back the workout
    after_session_saved(db, user, s, commit=False)
    try:
        db.commit()
    except IntegrityError:
        # a concurrent retry with the same client_session_id won the race
        db.rollback()
        existing = _by_client_id(db, user, rec.client_session_id)
        if existing is None:
            raise
        return _owned(db, user, existing.id), False
    return _owned(db, user, s.id), True


# ── set progress: one set = one session ──────────────────────────────────────────────────
def set_progress(db: Session, user: User, exercise: str, source: str, sets: int, reps: int, tz: str,
                 now: datetime | None = None) -> dict:
    """Today's progress (local day in `tz`) through a target for one exercise + source, from the
    saved sessions: the next set to run is the first set number not yet reached (an early End
    leaves its set uncovered, so it repeats). A different target (changed custom values, a new
    plan week) starts again at Set 1. Same answer on every device; a new day starts at Set 1."""
    from datetime import timedelta, timezone as dt_tz
    from zoneinfo import ZoneInfo
    zone = ZoneInfo(tz)
    now = now or datetime.now(dt_tz.utc)
    today = now.astimezone(zone).date()
    rows = db.execute(
        select(WorkoutSession).where(
            WorkoutSession.user_id == user.id, WorkoutSession.exercise_type == exercise,
            WorkoutSession.source == source, WorkoutSession.started_at >= now - timedelta(days=2))
        .order_by(WorkoutSession.started_at)
    ).scalars().all()
    reached, group_id = set(), None
    for s in rows:
        t = s.target or {}
        if as_utc(s.started_at).replace(tzinfo=dt_tz.utc).astimezone(zone).date() != today:
            continue
        if t.get("sets") != sets or t.get("reps") != reps:
            continue
        group_id = s.group_id or group_id
        if s.target_reached and s.set_number:
            reached.add(s.set_number)
    nxt = 1
    while nxt in reached:
        nxt += 1
    return {"exercise_type": exercise, "source": source, "sets": sets, "reps": reps, "date": today.isoformat(),
            "group_id": group_id, "sets_done": nxt - 1 if nxt - 1 <= sets else sets,
            "next_set": nxt if nxt <= sets else None, "done": nxt > sets}


# ── 60-second challenge personal best (computed from saved sessions — same on every device) ──
_BEST_SQL = text("""
    SELECT MAX((ws.athlete_metrics->'challenge'->>'score')::int)
    FROM workout_sessions ws
    WHERE ws.user_id = :uid AND ws.exercise_type = :ex
      AND ws.athlete_metrics -> 'challenge' ->> 'score' IS NOT NULL""")


def challenge_best(db: Session, user: User, exercise: str) -> int | None:
    """The user's best "Max reps in 60 s" score for an exercise (completed challenges only —
    the app records a challenge only when the timer ran to 0)."""
    v = db.execute(_BEST_SQL, {"uid": user.id, "ex": exercise}).scalar()
    return int(v) if v is not None else None


def _with_server_best(db: Session, user: User, rec: SessionRecordIn) -> dict | None:
    """athlete_metrics as sent, with the challenge's personal best decided HERE from the
    user's saved sessions (the app's values are only a provisional offline guess)."""
    if not rec.athlete_metrics:
        return None
    m = rec.athlete_metrics.model_dump()
    ch = m.get("challenge")
    if ch:
        prev = challenge_best(db, user, rec.exercise_type)
        new = prev is None or ch["score"] > prev
        ch.update(previous_best=prev, personal_best=ch["score"] if new else prev, new_best=new)
    return m


def after_session_saved(db: Session, user: User, session: WorkoutSession, commit: bool = True) -> None:
    """Award XP / badges / challenges for a stored session (completed sessions only — the
    gamification service checks). Never raises."""
    from app.gamification.service import award_for_session
    award_for_session(db, user, session)
    if commit:
        db.commit()


# ── serialisation ────────────────────────────────────────────────────────────
def _f(v):
    return float(v) if v is not None else None


def to_summary(s: WorkoutSession) -> dict:
    return dict(
        id=s.id, client_session_id=s.client_session_id, exercise_type=s.exercise_type, mode=s.mode,
        status=s.status or "completed", started_at=as_utc(s.started_at), ended_at=as_utc(s.ended_at), timezone=s.timezone or "UTC",
        duration_seconds=s.duration_seconds, active_seconds=s.active_seconds,
        reps_valid=s.reps_valid or 0, reps_rejected=s.reps_rejected or 0,
        accuracy_avg=_f(s.overall_score), accuracy_best_rep=_f(s.accuracy_best_rep), camera_view=s.camera_view,
        outcome=s.outcome, outcome_reason=s.outcome_reason, athlete_metrics=s.athlete_metrics,
        target=s.target, source=s.source, set_number=s.set_number, target_reached=s.target_reached,
        group_id=s.group_id,
    )


def _rep_out(r: RepData) -> dict:
    return dict(rep_number=r.rep_number, valid=bool(r.valid), rejected_reason=r.rejected_reason,
                accuracy_score=_f(r.accuracy_score), duration_ms=r.duration_ms, key_metric=_f(r.key_metric),
                side=r.side, errors=r.errors_detected or [], extra=r.extra)


def to_detail(s: WorkoutSession) -> dict:
    reps = [_rep_out(r) for st in s.sets for r in st.reps]
    plan = None
    if s.plan_date or s.plan_week or s.reps_target:
        plan = dict(date=s.plan_date.isoformat() if s.plan_date else None, plan_week=s.plan_week, reps_target=s.reps_target)
    injury = dict(s.injury_summary) if s.injury_summary else None
    flags = [dict(risk_level=f.risk_level, body_part=f.body_part, description=f.description,
                  flagged_at=iso(f.flagged_at)) for f in s.flags]
    if injury is not None:
        injury["flags"] = [{k: v for k, v in f.items() if k != "flagged_at"} for f in flags]
    return dict(**to_summary(s), plan=plan, rejected_reasons=s.rejected_reasons or {}, error_counts=s.error_counts or {},
                mismatch_episodes=s.mismatch_episodes or [], injury=injury, reps=reps, flags=flags,
                app_version=s.app_version)


# ── queries ──────────────────────────────────────────────────────────────────
def list_sessions(db: Session, user: User, page: int, limit: int, exercise: str | None,
                  from_: datetime | None, to: datetime | None, status: str | None) -> tuple[list, int]:
    q = select(WorkoutSession).where(WorkoutSession.user_id == user.id)
    if exercise:
        q = q.where(WorkoutSession.exercise_type == exercise)
    if from_:
        q = q.where(WorkoutSession.started_at >= from_)
    if to:
        q = q.where(WorkoutSession.started_at < to)
    if status:
        q = q.where(WorkoutSession.status == status)
    total = db.execute(select(func.count()).select_from(q.subquery())).scalar_one()
    rows = db.execute(q.order_by(WorkoutSession.started_at.desc()).offset((page - 1) * limit).limit(limit)).scalars().all()
    return rows, total


def get_session(db: Session, user: User, session_id) -> WorkoutSession:
    return _owned(db, user, session_id)


def delete_session(db: Session, user: User, session_id) -> None:
    """Delete the session (cascade: sets, reps, flags), revoke its XP and re-evaluate badges and
    challenges — one transaction."""
    from app.gamification.service import after_session_deleted
    s = _owned(db, user, session_id)
    db.delete(s)
    db.flush()
    after_session_deleted(db, user)
    db.commit()
