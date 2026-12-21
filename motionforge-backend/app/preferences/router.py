"""Preferences API (mounted at /api/v1; migration 020).

GET  /preferences                    the user's preferences (no row → layer off, defaults)
PUT  /preferences                    partial update; {step} marks a set-up step saved, {finish: true} completes it
POST /preferences/workout-window     the suggested window for a routine (preview; nothing saved)
"""
import re
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.preferences import service
from app.users.models import User

router = APIRouter()
HHMM = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


def _hhmm(v):
    if v is not None and not HHMM.match(v):
        raise ValueError("time must be HH:MM (24 h)")
    return v


class Window(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: str
    end: str
    reason: str = Field(max_length=20)
    session_min: int = Field(ge=10, le=120)
    edited: bool = False

    @field_validator("start", "end")
    @classmethod
    def _t(cls, v):
        return _hhmm(v)


class RoutineIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    wake_time: str | None = None
    work_start: str | None = None
    work_end: str | None = None
    meal_times: list[str] | None = Field(default=None, max_length=6)
    workout_time: str | None = None

    @field_validator("wake_time", "work_start", "work_end", "workout_time")
    @classmethod
    def _t(cls, v):
        return _hhmm(v)

    @field_validator("meal_times")
    @classmethod
    def _meals(cls, v):
        return None if v is None else [_hhmm(x) for x in v]


class PrefsIn(RoutineIn):
    nutrition_enabled: bool | None = None
    cuisines: list[Literal["south_asian", "global_basics", "middle_eastern", "east_asian", "mediterranean",
                           "west_african", "latin_american"]] | None = None
    meal_split: dict[Literal["breakfast", "lunch", "snack", "dinner"], float] | None = None
    diet_rules: list[Literal["halal", "vegetarian", "no_beef", "no_pork"]] | None = None
    allergies: list[str] | None = Field(default=None, max_length=20)
    workout_window: Window | None = None
    coaching_style: Literal["guided", "self"] | None = None
    step: Literal["goal", "food", "routine", "window"] | None = None
    finish: bool = False

    @field_validator("meal_split")
    @classmethod
    def _split(cls, v):
        if v is None:
            return v
        if set(v) != {"breakfast", "lunch", "snack", "dinner"} or any(not (0 <= x <= 0.6) for x in v.values()) \
                or abs(sum(v.values()) - 1) > 0.011:
            raise ValueError("meal_split: breakfast, lunch, snack, dinner, each 0–0.6, adding up to 1")
        return {k: round(x, 3) for k, x in v.items()}

    @field_validator("allergies")
    @classmethod
    def _allergies(cls, v):
        if v is None:
            return v
        clean = [a.strip()[:40] for a in v if a and a.strip()]
        return list(dict.fromkeys(clean))


class WindowIn(RoutineIn):
    session_min: int = Field(default=30, ge=10, le=120)


@router.get("/preferences")
def get_prefs(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.get(db, user)


@router.put("/preferences")
def put_prefs(data: PrefsIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    body = data.model_dump(exclude_unset=True)
    for k in ("nutrition_enabled", "cuisines", "diet_rules", "allergies", "meal_times", "coaching_style"):
        if k in body and body[k] is None:
            body.pop(k)                               # non-nullable columns: null = not sent
    return service.put(db, user, body)


@router.post("/preferences/workout-window")
def preview_window(data: WindowIn, user: User = Depends(get_current_active_user)):
    d = data.model_dump()
    return service.suggest_window(d, d.pop("session_min"))
