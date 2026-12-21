"""Injury module endpoints (Part A). The frontend shows them only behind the `injury` feature flag.

  POST /injury/pain-checkins      save the Start check-in for one joint: {region, feel: Low | Medium | High} (simple
                                  Joint Health, 2026-12-09); a later answer the same day replaces it. An answer at
                                  another level resets the joint's score to the band start (tracker.reset_of)
  GET  /injury/pain-checkins      the user's check-ins of the last `days` days
  GET  /injury/flags              the tracker's flags over the last 14 days
  GET  /injury/summary            the 14-day injury summary (same shape as utils/injuryTracker.buildInjurySummary)
  GET  /injury/consent            the one-time consent before the first check-in (D1); POST /injury/consent gives it
Every query is filtered by the signed-in user.
"""
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.analytics.service import _today, resolve_tz
from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.injury import service
from app.injury.schemas import PainCheckinIn
from app.users.models import User

router = APIRouter()


@router.post("/injury/pain-checkins", status_code=201)
def save_pain_checkin(data: PainCheckinIn, tz: str | None = Query(None), db: Session = Depends(get_db),
                      user: User = Depends(get_current_active_user)):
    try:
        return service.save_checkin(db, user, data, _today(resolve_tz(db, user, tz)))
    except PermissionError as e:                          # no consent yet (D1)
        raise HTTPException(status_code=409, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/injury/consent")
def get_consent(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.consent(db, user)


@router.post("/injury/consent")
def post_consent(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.give_consent(db, user)


@router.get("/injury/pain-checkins")
def list_pain_checkins(days: int = Query(30, ge=1, le=365), tz: str | None = Query(None), db: Session = Depends(get_db),
                       user: User = Depends(get_current_active_user)):
    today = _today(resolve_tz(db, user, tz))
    return {"items": service.list_checkins(db, user, today - timedelta(days=days - 1))}


@router.get("/injury/flags")
def injury_flags(tz: str | None = Query(None), db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return {"items": service.flags(db, user, resolve_tz(db, user, tz))}


@router.get("/injury/summary")
def injury_summary(tz: str | None = Query(None), db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.summary(db, user, resolve_tz(db, user, tz))
