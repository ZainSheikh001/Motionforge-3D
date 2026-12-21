from pydantic import BaseModel, field_validator, model_validator
from typing import Optional, Any

# training days (2026-12-09): the user picks 1–6 workout days (frontend constants TRAINING_DAYS)
MIN_TRAINING_DAYS, MAX_TRAINING_DAYS = 1, 6


class ProfileCreate(BaseModel):
    full_name: Optional[str] = None
    age: Optional[int] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    fitness_level: str = "beginner"
    injury_history: Optional[str] = None

    @field_validator('age')
    @classmethod
    def validate_age(cls, v):
        if v is not None and (v < 10 or v > 100):
            raise ValueError('Age must be between 10 and 100')
        return v

    @field_validator('height_cm')
    @classmethod
    def validate_height(cls, v):
        if v is not None and (v < 50 or v > 250):
            raise ValueError('Height must be between 50cm and 250cm')
        return v

    @field_validator('weight_kg')
    @classmethod
    def validate_weight(cls, v):
        if v is not None and (v < 10 or v > 300):
            raise ValueError('Weight must be between 10kg and 300kg')
        return v

    @field_validator('fitness_level')
    @classmethod
    def validate_fitness(cls, v):
        valid = ['beginner', 'intermediate', 'advanced']
        if v not in valid:
            raise ValueError(f'Must be one of: {valid}')
        return v


class ModeUpdate(BaseModel):
    preferred_mode: str

    @field_validator('preferred_mode')
    @classmethod
    def validate_mode(cls, v):
        valid = ['gym', 'athlete', 'posture']
        if v not in valid:
            raise ValueError(f'Must be one of: {valid}')
        return v


class PreferencesUpdate(BaseModel):
    workout_goal: str
    days_per_week: int
    fitness_level: Optional[str] = None
    training_days: Optional[list[int]] = None   # weekdays the user trains, 0 = Sun … 6 = Sat; the rest are rest days

    @field_validator('workout_goal')
    @classmethod
    def validate_goal(cls, v):
        valid = ['strength', 'muscle', 'weight', 'active', 'stamina', 'calories', 'agility']
        if v not in valid:
            raise ValueError(f'Must be one of: {valid}')
        return v

    @field_validator('days_per_week')
    @classmethod
    def validate_days(cls, v):
        # training days (2026-12-09): 1–6 workout days, at least one rest day a week
        if not MIN_TRAINING_DAYS <= v <= MAX_TRAINING_DAYS:
            raise ValueError(f'Must be {MIN_TRAINING_DAYS} to {MAX_TRAINING_DAYS}')
        return v

    @field_validator('training_days')
    @classmethod
    def validate_training_days(cls, v):
        if v is None:
            return v
        if len(set(v)) != len(v) or any(d < 0 or d > 6 for d in v):
            raise ValueError('Each day once, 0 (Sunday) to 6 (Saturday)')
        if not MIN_TRAINING_DAYS <= len(v) <= MAX_TRAINING_DAYS:
            raise ValueError(f'Pick {MIN_TRAINING_DAYS} to {MAX_TRAINING_DAYS} workout days (at least one rest day)')
        return sorted(v)

    @model_validator(mode='after')
    def days_match(self):
        if self.training_days is not None and len(self.training_days) != self.days_per_week:
            raise ValueError('days_per_week must be the number of training_days')
        return self

    @field_validator('fitness_level')
    @classmethod
    def validate_fitness(cls, v):
        if v is not None and v not in ['beginner', 'intermediate', 'advanced']:
            raise ValueError('Must be one of: beginner, intermediate, advanced')
        return v


class WorkoutPlanUpdate(BaseModel):
    workout_plan: Any


class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    age: Optional[int] = None
    height_cm: Optional[float] = None
    weight_kg: Optional[float] = None
    fitness_level: Optional[str] = None
    injury_history: Optional[str] = None
    preferred_mode: Optional[str] = None
    workout_goal: Optional[str] = None
    days_per_week: Optional[int] = None

    @field_validator('preferred_mode')
    @classmethod
    def validate_mode(cls, v):
        if v is not None and v not in ['gym', 'athlete', 'posture']:
            raise ValueError('Must be one of: gym, athlete, posture')
        return v


class ProfileResponse(BaseModel):
    id: str
    user_id: str
    full_name: Optional[str]
    age: Optional[int]
    height_cm: Optional[float]
    weight_kg: Optional[float]
    fitness_level: str
    injury_history: Optional[str]
    preferred_mode: str
    workout_goal: str
    days_per_week: int
    workout_plan: Optional[Any]
    created_at: Optional[str]
    updated_at: Optional[str]

    class Config:
        from_attributes = True
