"""Analytics endpoints (mounted at /api/v1/analytics). All aggregation is server-side over the
requesting user's own completed sessions; `tz` is the user's IANA timezone (defaults to the
zone of their latest session)."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.analytics import service
from app.analytics.metrics import EXERCISE_TYPES
from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.users.models import User

router = APIRouter()
Period = Literal["day", "week", "month"]
Mode = Literal["gym", "athlete"]   # Performance page Mode filter (omitted = all modes)


def _exercise(exercise: str | None) -> str | None:
    if exercise and exercise not in EXERCISE_TYPES:
        raise HTTPException(status_code=422, detail=f"unknown exercise {exercise!r}")
    return exercise


@router.get("/overview")
def overview(tz: str | None = Query(None), mode: Mode | None = Query(None), db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.overview(db, user, service.resolve_tz(db, user, tz), mode)


@router.get("/progress")
def progress(period: Period = Query("week"), tz: str | None = Query(None), mode: Mode | None = Query(None),
             db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.progress(db, user, service.resolve_tz(db, user, tz), period, mode)


@router.get("/exercises")
def exercises(period: Period | None = Query(None), tz: str | None = Query(None), mode: Mode | None = Query(None),
              db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.exercises(db, user, service.resolve_tz(db, user, tz), period, mode)


@router.get("/errors")
def errors(period: Period | None = Query(None), exercise: str | None = Query(None), tz: str | None = Query(None),
           db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.errors(db, user, service.resolve_tz(db, user, tz), period, _exercise(exercise))


@router.get("/key-metrics")
def key_metrics(exercise: str | None = Query(None), weeks: int = Query(8, ge=1, le=52), tz: str | None = Query(None),
                db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.key_metrics(db, user, service.resolve_tz(db, user, tz), _exercise(exercise), weeks)


@router.get("/calories")
def calories(period: Period = Query("week"), tz: str | None = Query(None), mode: Mode | None = Query(None),
             db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """SRS FE-2: calories burned per bucket (same periods as /progress), total and change vs the previous period."""
    from app.analytics import calorie_trend
    return calorie_trend.calories(db, user, service.resolve_tz(db, user, tz), period, mode)
