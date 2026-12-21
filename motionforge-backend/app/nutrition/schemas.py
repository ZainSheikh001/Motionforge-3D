"""Nutrition API shapes. A meal record is small (≤ 30 items, a few KB) and holds no image data."""
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_ITEMS = 30
COINS = ("pk_re_1", "pk_rs_2", "pk_rs_5", "pk_rs_10")


class MealItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")      # unknown fields (e.g. pixels, masks) are refused

    food_id: str | None = Field(default=None, min_length=1, max_length=40)     # None = a custom food (025)
    custom_name: str | None = Field(default=None, min_length=1, max_length=80)  # the food's own name (Claude food API)
    grams: float = Field(gt=0, le=5000)
    kcal: float = Field(ge=0, le=20000)
    protein: float = Field(ge=0, le=5000)
    carbs: float = Field(ge=0, le=5000)
    fat: float = Field(ge=0, le=5000)
    fiber: float | None = Field(default=None, ge=0, le=5000)
    pieces: float | None = Field(default=None, gt=0, le=100)
    size_factor: float = Field(default=1.0, ge=0.5, le=2.0)
    oil_level: Literal["less", "normal", "more"] | None = None
    name_source: Literal["photo", "text", "user"]
    portion_source: Literal["coin", "plate", "default_serving", "pieces", "text", "user", "ai"]   # ai: Claude's estimate
    confidence: float | None = Field(default=None, ge=0, le=1)


class MealIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client_meal_id: UUID
    eaten_at: datetime
    timezone: str = Field(default="UTC", max_length=64)
    local_date: date
    meal_type: Literal["breakfast", "lunch", "dinner", "snack", "meal"] = "meal"
    mode: Literal["photo", "photo_text", "text"]
    note: str | None = Field(default=None, max_length=500)
    app_version: str | None = Field(default=None, max_length=20)
    items: list[MealItemIn] = Field(min_length=1, max_length=MAX_ITEMS)

    @field_validator("eaten_at")
    @classmethod
    def aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("eaten_at needs a timezone (ISO 8601 with Z or an offset)")
        return v


class MealUpdateIn(BaseModel):
    """Edit a saved meal: the whole item list is replaced (same rules as a new meal)."""
    model_config = ConfigDict(extra="forbid")

    meal_type: Literal["breakfast", "lunch", "dinner", "snack", "meal"] | None = None
    note: str | None = Field(default=None, max_length=500)
    items: list[MealItemIn] = Field(min_length=1, max_length=MAX_ITEMS)


class FeedbackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")      # prediction + choice only, never image data

    client_event_id: UUID
    predicted_top1: str = Field(min_length=1, max_length=40)
    predicted_top3: list[str] = Field(min_length=1, max_length=3)
    chosen_dish: str = Field(min_length=1, max_length=40)
    confidence: float = Field(ge=0, le=1)
    model_version: str = Field(min_length=1, max_length=60)
    created_at: datetime


class FeedbackBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    events: list[FeedbackIn] = Field(min_length=1, max_length=100)


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plate_diameter_cm: float = Field(ge=10, le=45)
    coin_id: Literal[COINS] | None = None   # type: ignore[valid-type]
