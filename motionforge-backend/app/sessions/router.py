"""Session endpoints (mounted at /api/v1).

The app saves a workout with one call — POST /sessions/complete — idempotent on
client_session_id. The fine-grained endpoints below it are kept for compatibility.
"""
import json
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.sessions import service
from app.sessions.models import ExerciseSet, InjuryFlag, RepData, WorkoutSession
from app.sessions.schemas import (
    MAX_PAYLOAD_BYTES, SESSION_TYPES, InjuryFlagsIn, RepsBatchIn, SessionDetailOut, SessionEndIn,
    SessionListOut, SessionRecordIn, SessionStartIn, SetIn,
)
from app.timeutil import iso, utcnow
from app.users.models import User

router = APIRouter()


@router.post("/sessions/complete", response_model=SessionDetailOut, status_code=status.HTTP_201_CREATED)
async def complete_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Save one completed exercise run (session + set + reps + injury flags, one transaction).
    A repeat with the same client_session_id returns the existing session with 200."""
    body = await request.body()
    if len(body) > MAX_PAYLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"Session record over {MAX_PAYLOAD_BYTES // 1024} KB")
    try:
        payload = json.loads(body or b"null")
    except json.JSONDecodeError:
        raise HTTPException(status_code=422, detail="Body is not valid JSON")
    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail="Body must be a session record object")
    service.assert_no_raw_pose(payload)
    try:
        rec = SessionRecordIn.model_validate(payload)
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=json.loads(e.json(include_url=False)))
    s, created = service.save_record(db, current_user, rec)
    if not created:
        response.status_code = status.HTTP_200_OK
    return _detail_with_xp(db, current_user, s)


def _detail_with_xp(db: Session, user: User, s) -> dict:
    """The session + what it earned (from the XP ledger, so a repeat save shows the same)."""
    from app.gamification.service import events_for_session
    return {**service.to_detail(s), "gamification_events": events_for_session(db, user, s.id)}


@router.get("/sessions/set-progress")
def set_progress(
    exercise: str = Query(...),
    source: str = Query(..., pattern="^(plan|custom)$"),
    sets: int = Query(..., ge=1, le=5),
    reps: int = Query(..., ge=1, le=70),
    tz: str = Query("Asia/Karachi"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Which set of today's target to run next (one set = one session), from saved sessions."""
    if exercise not in SESSION_TYPES:
        raise HTTPException(status_code=422, detail=f"unknown exercise {exercise!r}")
    try:
        from zoneinfo import ZoneInfo
        ZoneInfo(tz)
    except Exception:
        raise HTTPException(status_code=422, detail=f"unknown timezone {tz!r}")
    return service.set_progress(db, current_user, exercise, source, sets, reps, tz)


@router.get("/sessions/personal-best")
def personal_best(
    exercise: str = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Best "Max reps in 60 s" score for an exercise, from the user's saved sessions."""
    if exercise not in SESSION_TYPES:
        raise HTTPException(status_code=422, detail=f"unknown exercise {exercise!r}")
    return {"exercise_type": exercise, "personal_best": service.challenge_best(db, current_user, exercise)}


@router.get("/sessions", response_model=SessionListOut)
def list_sessions(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    exercise: str | None = Query(None),
    from_: datetime | None = Query(None, alias="from"),
    to: datetime | None = Query(None),
    status_: str | None = Query(None, alias="status", pattern="^(completed|incomplete)$"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    if exercise and exercise not in SESSION_TYPES:
        raise HTTPException(status_code=422, detail=f"unknown exercise {exercise!r}")
    rows, total = service.list_sessions(db, current_user, page, limit, exercise, from_, to, status_)
    return {"items": [service.to_summary(s) for s in rows], "page": page, "limit": limit, "total": total}


@router.get("/sessions/{session_id}", response_model=SessionDetailOut)
def get_session(session_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return _detail_with_xp(db, current_user, service.get_session(db, current_user, session_id))


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(session_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    service.delete_session(db, current_user, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ── fine-grained (compatibility) ─────────────────────────────────────────────
@router.post("/sessions/start", status_code=status.HTTP_201_CREATED)
def start_session(data: SessionStartIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    open_ = db.execute(select(WorkoutSession).where(
        WorkoutSession.user_id == current_user.id, WorkoutSession.ended_at.is_(None))).scalars().first()
    if open_ is not None:
        raise HTTPException(status_code=409, detail="Another session is still active")
    s = WorkoutSession(user_id=current_user.id, mode=data.mode, exercise_type=data.exercise_type,
                       timezone=data.timezone, status="incomplete")
    db.add(s)
    db.commit()
    return {"id": str(s.id), "started_at": iso(s.started_at)}


@router.put("/sessions/{session_id}/end")
def end_session(session_id: UUID, data: SessionEndIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = service.get_session(db, current_user, session_id)
    s.ended_at = utcnow()
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(s, k, v)
    if data.total_reps is not None:
        s.reps_valid = data.total_reps
    s.status = "completed" if (s.reps_valid or 0) >= service.COMPLETED_MIN_VALID_REPS else "incomplete"
    db.commit()
    service.after_session_saved(db, current_user, s)
    return service.to_summary(s)


@router.post("/sessions/{session_id}/sets", status_code=status.HTTP_201_CREATED)
def create_set(session_id: UUID, data: SetIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = service.get_session(db, current_user, session_id)
    st = ExerciseSet(session_id=s.id, user_id=current_user.id, **data.model_dump())
    db.add(st)
    db.commit()
    return {"id": str(st.id)}


@router.get("/sessions/{session_id}/sets")
def get_sets(session_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = service.get_session(db, current_user, session_id)
    return [{"id": str(st.id), "exercise_type": st.exercise_type, "rep_count": st.rep_count,
             "avg_accuracy": service._f(st.avg_accuracy)} for st in s.sets]


def _owned_set(db: Session, user: User, set_id: UUID) -> ExerciseSet:
    st = db.execute(select(ExerciseSet).where(ExerciseSet.id == set_id, ExerciseSet.user_id == user.id)).scalar_one_or_none()
    if st is None:
        raise HTTPException(status_code=404, detail="Set not found")
    return st


@router.post("/sets/{set_id}/reps/batch", status_code=status.HTTP_201_CREATED)
def save_reps_batch(set_id: UUID, data: RepsBatchIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    st = _owned_set(db, current_user, set_id)
    start = len(st.reps)
    db.bulk_insert_mappings(RepData, [dict(
        set_id=st.id, attempt_index=start + i, rep_number=r.rep_number if r.valid else None,
        accuracy_score=r.accuracy_score, duration_ms=r.duration_ms, key_metric=r.key_metric,
        depth_degrees=r.key_metric, valid=r.valid, rejected_reason=r.rejected_reason, side=r.side,
        errors_detected=[e.model_dump(exclude_none=True) for e in r.errors], extra=r.extra,
    ) for i, r in enumerate(data.reps)])
    db.commit()
    return {"saved": len(data.reps)}


@router.get("/sets/{set_id}/reps")
def get_reps(set_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return [service._rep_out(r) for r in _owned_set(db, current_user, set_id).reps]


@router.post("/sessions/{session_id}/injury-flags", status_code=status.HTTP_201_CREATED)
def create_injury_flags(session_id: UUID, data: InjuryFlagsIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    s = service.get_session(db, current_user, session_id)
    for f in data.flags:
        db.add(InjuryFlag(session_id=s.id, user_id=current_user.id, **f.model_dump()))
    db.commit()
    return {"saved": len(data.flags)}


def _flag_out(f: InjuryFlag) -> dict:
    return {"id": str(f.id), "session_id": str(f.session_id), "risk_level": f.risk_level, "body_part": f.body_part,
            "description": f.description, "flagged_at": iso(f.flagged_at)}


@router.get("/sessions/{session_id}/injury-flags")
def get_session_injury_flags(session_id: UUID, db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    return [_flag_out(f) for f in service.get_session(db, current_user, session_id).flags]


@router.get("/users/me/injury-flags")
def get_user_injury_flags(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    rows = db.execute(select(InjuryFlag).where(InjuryFlag.user_id == current_user.id)
                      .order_by(InjuryFlag.flagged_at.desc()).limit(200)).scalars().all()
    return [_flag_out(f) for f in rows]
