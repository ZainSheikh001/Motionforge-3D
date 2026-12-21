from datetime import date

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from app.database import get_db
from app.users.models import User
from app.auth.dependencies import get_current_active_user
from app.auth.schemas import MessageResponse, UserResponse
from app.gamification.schemas import LeaderboardVisibilityIn

router = APIRouter()


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_active_user)):
    return current_user.to_dict()


@router.get("/me/export")
def export_my_data(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """The caller's own data (account, profile, session summaries, XP ledger, badges, challenges)
    as a JSON file download."""
    from app.users.export import export_user_data
    return JSONResponse(export_user_data(db, current_user), headers={
        "Content-Disposition": f'attachment; filename="motionforge-data-{date.today().isoformat()}.json"'})


@router.delete("/me", response_model=MessageResponse)
def delete_account(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    db.delete(current_user)
    db.commit()
    return {"message": "Account deleted successfully"}


@router.put("/me/notifications", response_model=MessageResponse)
def update_notifications(
    settings: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    current_user.notifications_settings = settings
    db.commit()
    return {"message": "Notification settings updated"}


@router.put("/me/leaderboard")
def update_leaderboard_visibility(
    data: LeaderboardVisibilityIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """Show / hide me on the leaderboard (users.show_on_leaderboard) — takes effect at once."""
    current_user.show_on_leaderboard = data.show
    db.commit()
    return {"show_on_leaderboard": current_user.show_on_leaderboard}
