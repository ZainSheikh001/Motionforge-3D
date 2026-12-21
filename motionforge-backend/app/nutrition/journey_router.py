"""Targets, weight log and Journey API (mounted at /api/v1; migration 018).

GET  /nutrition/profile · PUT /nutrition/profile   sex (optional), activity, goal, overrides, pregnancy, hide kcal
                                                   (PUT is partial: only the fields sent change)
GET  /nutrition/screening · PUT /nutrition/screening   exercise pre-participation answers (yes / no)
GET  /nutrition/targets?tz=                        today's targets + inputs used (a change is kept in target_history)
GET  /nutrition/target-history                     every change, with the day it took effect
GET  /weights?from&to · PUT /weights/{date} · DELETE /weights/{date}   one weight per local day
GET  /nutrition/journey?weeks=&tz=                 eaten vs target, workout calories, weights, weekly trend
"""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.nutrition import journey_service as svc
from app.users.models import User

router = APIRouter()


class Overrides(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kcal: int | None = Field(default=None, ge=800, le=6000)
    protein: int | None = Field(default=None, ge=10, le=400)
    carbs: int | None = Field(default=None, ge=0, le=900)
    fat: int | None = Field(default=None, ge=0, le=300)
    fiber: int | None = Field(default=None, ge=0, le=120)


class ProfileIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sex: Literal["male", "female", "unspecified"] | None = None
    activity_level: Literal["sedentary", "light", "active", "vigorous"] | None = None
    goal: Literal["lose", "maintain", "gain"] | None = None
    overrides: Overrides | None = None
    pregnant_or_breastfeeding: bool | None = None
    hide_calories: bool | None = None


class ScreeningIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    currently_active: bool
    symptoms: bool
    known_disease: bool


class WeightIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kg: float = Field(ge=25, le=350)


@router.get("/nutrition/profile")
def get_profile(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return svc.get_profile(db, user)


@router.put("/nutrition/profile")
def put_profile(data: ProfileIn, tz: str | None = None, db: Session = Depends(get_db),
                user: User = Depends(get_current_active_user)):
    body = data.model_dump(exclude_unset=True)
    for k in ("sex", "pregnant_or_breastfeeding", "hide_calories"):
        if k in body and body[k] is None:
            body.pop(k)                          # not nullable: "not sent" and null mean the same
    svc.put_profile(db, user, body)
    return svc.record_targets(db, user, svc.local_today(tz))


@router.get("/nutrition/screening")
def get_screening(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return dict(screening=svc.get_screening(db, user))


@router.put("/nutrition/screening")
def put_screening(data: ScreeningIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return dict(screening=svc.put_screening(db, user, data.model_dump()))


@router.get("/nutrition/targets")
def get_targets(tz: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return svc.record_targets(db, user, svc.local_today(tz))


@router.get("/nutrition/target-history")
def get_target_history(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return dict(items=svc.target_history(db, user))


@router.get("/weights")
def list_weights(date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"),
                 db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return dict(items=svc.weights(db, user, date_from, date_to))


@router.put("/weights/{day}")
def put_weight(day: date, data: WeightIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    out = svc.upsert_weight(db, user, day, data.kg)
    latest = svc.weights(db, user, day, None)
    if latest and latest[-1]["date"] == day.isoformat():     # the newest weight: targets may have changed
        svc.record_targets(db, user, day)
    return out


@router.delete("/weights/{day}", status_code=status.HTTP_204_NO_CONTENT)
def delete_weight(day: date, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    svc.delete_weight(db, user, day)


@router.get("/nutrition/journey")
def get_journey(weeks: int = Query(4, ge=1, le=52), tz: str | None = None,
                db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return svc.journey_view(db, user, weeks, tz)
