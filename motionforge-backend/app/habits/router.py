"""Habit XP API (mounted at /api/v1/habits; migration 021).

POST /habits/sync   reconcile the user's habit XP with their data (idempotent) → this week's habit XP
GET  /habits/me     this week's habit XP (no writes)
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.habits import service
from app.users.models import User

router = APIRouter()


@router.post("/sync")
def sync(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.reconcile(db, user)


@router.get("/me")
def me(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.summary(db, user)
