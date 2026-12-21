"""Meal plan API (mounted at /api/v1/meal-plan; migration 022). Nutrition layer ON only.

GET  /meal-plan?tz=                today's plan (rebalanced around meals already logged and meals chosen)
POST /meal-plan/swap               {slot, tz} → the current meal + 3 alternatives with difference labels
POST /meal-plan/choose             {slot, template_id, tz} → that meal for the slot; the rest of the day rebalances
POST /meal-plan/hide               {template_id, tz} → "Don't suggest again"
GET  /meal-plan/next?tz=           "What should I eat?": the next meal for what is left of today
GET  /meal-plan/templates          the template library (food ids + portions; nutrition from food_items)
GET  /meal-plan/week?tz=&start=    the show-only plan, Mon–Sun: read-only, deterministic from user + date (meals/week.py)
"""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.meals import planner, service, week
from app.users.models import User

router = APIRouter()
Slot = Literal["breakfast", "lunch", "snack", "dinner"]


class SwapIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    slot: Slot
    tz: str | None = None


class ChooseIn(SwapIn):
    template_id: str = Field(max_length=40)


class HideIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    template_id: str = Field(max_length=40)
    tz: str | None = None


@router.get("")
def get_plan(tz: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.plan_for(db, user, tz)


@router.post("/swap")
def swap(data: SwapIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.swap_options(db, user, data.slot, data.tz)


@router.post("/choose")
def choose(data: ChooseIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.choose(db, user, data.slot, data.template_id, data.tz)


@router.post("/hide")
def hide(data: HideIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.hide(db, user, data.template_id, data.tz)


@router.get("/next")
def next_meal(tz: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.next_meal(db, user, tz)


@router.get("/templates")
def templates(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    fs = service.foods(db)
    return dict(templates=[dict(**t, nutrients=planner.nutrients(planner.portion(t, fs, 1.0), fs)) for t in service.templates()])


@router.get("/week")
def plan_week(tz: str | None = None, start: date | None = None, db: Session = Depends(get_db),
              user: User = Depends(get_current_active_user)):
    return week.week_for(db, user, tz, start)
