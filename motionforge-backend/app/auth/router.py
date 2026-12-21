from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.database import get_db
from app.users.models import User
from app.profiles.models import Profile
from app.auth import schemas, service
from app.auth.dependencies import get_current_active_user

router = APIRouter()


@router.post("/register", response_model=schemas.TokenResponse, status_code=201)
def register(body: schemas.RegisterRequest, db: Session = Depends(get_db)):
    if db.query(User).filter(func.lower(User.email) == body.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    if len(body.password) < schemas.PASSWORD_MIN:
        raise HTTPException(status_code=400, detail=f"Password must be at least {schemas.PASSWORD_MIN} characters")
    user = User(
        email=body.email,
        hashed_password=service.hash_password(body.password),
    )
    db.add(user)
    db.flush()  # get user.id without committing
    profile = Profile(
        user_id=user.id,
        full_name=body.full_name.strip() if body.full_name else None,
    )
    db.add(profile)
    db.commit()
    db.refresh(user)
    token = service.create_access_token({"sub": str(user.id)})
    return {"access_token": token, "token_type": "bearer", "user": user.to_dict()}


@router.post("/login", response_model=schemas.TokenResponse)
def login(body: schemas.LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(func.lower(User.email) == body.email).first()
    # Same error for wrong email or wrong password (email enumeration protection)
    invalid = HTTPException(status_code=401, detail="Invalid email or password")
    if not user or not service.verify_password(body.password, user.hashed_password):
        raise invalid
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled")
    token = service.create_access_token({"sub": str(user.id)})
    return {"access_token": token, "token_type": "bearer", "user": user.to_dict()}


@router.post("/logout", response_model=schemas.MessageResponse)
def logout(_: User = Depends(get_current_active_user)):
    # JWT is stateless; client removes the token
    return {"message": "Logged out successfully"}


@router.post("/forgot-password", response_model=schemas.MessageResponse)
def forgot_password(body: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    # Always return success to prevent email enumeration
    user = db.query(User).filter(func.lower(User.email) == body.email).first()
    if user:
        token = service.create_reset_token(user.email)
        service.send_reset_email(user.email, token)
    return {"message": "If that email exists you will receive a reset link shortly"}


@router.post("/reset-password", response_model=schemas.MessageResponse)
def reset_password(body: schemas.ResetPasswordRequest, db: Session = Depends(get_db)):
    email = service.verify_reset_token(body.token)
    if not email:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    user = db.query(User).filter(func.lower(User.email) == email.strip().lower()).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token")
    if len(body.new_password) < schemas.PASSWORD_MIN:
        raise HTTPException(status_code=400, detail=f"Password must be at least {schemas.PASSWORD_MIN} characters")
    user.hashed_password = service.hash_password(body.new_password)
    db.commit()
    return {"message": "Password reset successfully"}


@router.put("/change-password", response_model=schemas.MessageResponse)
def change_password(
    body: schemas.ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    if not service.verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if len(body.new_password) < schemas.PASSWORD_MIN:
        raise HTTPException(status_code=400, detail=f"New password must be at least {schemas.PASSWORD_MIN} characters")
    current_user.hashed_password = service.hash_password(body.new_password)
    db.commit()
    return {"message": "Password changed successfully"}


@router.put("/onboarding-step", response_model=schemas.MessageResponse)
def update_onboarding_step(
    body: schemas.UpdateOnboardingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    valid_steps = {"not_started", "profile_done", "mode_done", "preferences_done", "plan_done", "completed"}
    if body.step not in valid_steps:
        raise HTTPException(status_code=400, detail=f"Invalid step. Must be one of: {valid_steps}")
    current_user.onboarding_step = body.step
    db.commit()
    return {"message": f"Onboarding step updated to {body.step}"}


@router.get("/me", response_model=schemas.UserResponse)
def get_me(current_user: User = Depends(get_current_active_user)):
    return current_user.to_dict()
