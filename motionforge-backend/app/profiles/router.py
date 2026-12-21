from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.database import get_db
from app.users.models import User
from app.profiles.models import Profile
from app.profiles.schemas import (
    ProfileCreate, ModeUpdate, PreferencesUpdate,
    WorkoutPlanUpdate, ProfileUpdate, ProfileResponse,
)
from app.auth.dependencies import get_current_active_user

router = APIRouter()


def get_or_create_profile(user: User, db: Session) -> Profile:
    profile = db.query(Profile).filter(Profile.user_id == user.id).first()
    if not profile:
        profile = Profile(user_id=user.id)
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


@router.get("/me", response_model=ProfileResponse)
def get_profile(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return ProfileResponse(**get_or_create_profile(current_user, db).to_dict())


@router.post("/me", response_model=ProfileResponse, status_code=status.HTTP_201_CREATED)
def create_profile(
    data: ProfileCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    existing = db.query(Profile).filter(Profile.user_id == current_user.id).first()
    if existing:
        for key, value in data.model_dump(exclude_unset=True).items():
            setattr(existing, key, value)
        db.commit()
        db.refresh(existing)
        return ProfileResponse(**existing.to_dict())

    profile = Profile(user_id=current_user.id, **data.model_dump(exclude_unset=True))
    db.add(profile)
    db.commit()
    db.refresh(profile)
    return ProfileResponse(**profile.to_dict())


@router.put("/me", response_model=ProfileResponse)
def update_profile(
    data: ProfileUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    profile = get_or_create_profile(current_user, db)
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(profile, key, value)
    db.commit()
    db.refresh(profile)
    return ProfileResponse(**profile.to_dict())


@router.patch("/me/mode", response_model=ProfileResponse)
def update_mode(
    data: ModeUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    profile = get_or_create_profile(current_user, db)
    profile.preferred_mode = data.preferred_mode
    db.commit()
    db.refresh(profile)
    return ProfileResponse(**profile.to_dict())


@router.patch("/me/preferences", response_model=ProfileResponse)
def update_preferences(
    data: PreferencesUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    profile = get_or_create_profile(current_user, db)
    profile.workout_goal = data.workout_goal
    profile.days_per_week = data.days_per_week
    if data.fitness_level:
        profile.fitness_level = data.fitness_level
    # training days live in the plan JSON (no migration); a count without days drops an older choice (default days)
    plan = dict(profile.workout_plan) if isinstance(profile.workout_plan, dict) else {}
    if data.training_days is not None:
        plan["training_days"] = data.training_days
    else:
        plan.pop("training_days", None)
    profile.workout_plan = plan or None
    db.commit()
    db.refresh(profile)
    return ProfileResponse(**profile.to_dict())


@router.patch("/me/workout-plan", response_model=ProfileResponse)
def save_workout_plan(
    data: WorkoutPlanUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    profile = get_or_create_profile(current_user, db)
    profile.workout_plan = data.workout_plan
    db.commit()
    db.refresh(profile)
    return ProfileResponse(**profile.to_dict())
