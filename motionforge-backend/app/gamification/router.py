"""Gamification endpoints (mounted at /api/v1/gamification). Everything is computed here on the
backend from the user's own data; the app only renders it."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.auth.dependencies import get_admin_user, get_current_active_user
from app.database import get_db
from app.gamification import catalog as C
from app.gamification import service
from app.users.models import User

router = APIRouter()


@router.get("/me")
def get_me(tz: str | None = Query(None), db: Session = Depends(get_db),
           current_user: User = Depends(get_current_active_user)):
    """Level, XP, streaks, all 9 badges with progress, next badge, this week's challenges."""
    return service.me(db, current_user, service.parse_tz(tz))


@router.get("/challenges")
def get_challenges(tz: str | None = Query(None), db: Session = Depends(get_db),
                   current_user: User = Depends(get_current_active_user)):
    return service.challenges(db, current_user, service.parse_tz(tz))


@router.get("/leaderboard")
def get_leaderboard(period: str = Query("week", pattern="^(week|month|all)$"),
                    limit: int = Query(C.LEADERBOARD_DEFAULT_LIMIT, ge=1, le=C.LEADERBOARD_MAX_LIMIT),
                    offset: int = Query(0, ge=0),
                    db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """Period XP from the ledger (Asia/Karachi weeks / months). Rows carry no ids or emails."""
    return service.leaderboard(db, current_user, period, limit, offset)


@router.post("/rebuild/{user_id}")
def rebuild(user_id: UUID, recompute: bool = Query(False), db: Session = Depends(get_db),
            admin: User = Depends(get_admin_user)):
    """Admin only: recompute one user's XP, badges, challenges and cache from their sessions
    (recompute=true also corrects existing session awards to the current XP rules)."""
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    ctx = service.rebuild_profile(db, user, recompute=recompute)
    db.commit()
    return {"user_id": str(user_id), "xp_points": ctx["profile"].xp_points, "level": ctx["profile"].level}
