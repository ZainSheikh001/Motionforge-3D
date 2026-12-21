"""Nutrition tables (migration 016, food_items seeded by 017).

Only meal records reach the server — never a photo. MealLog is one logged meal (idempotent on the
device-made client_meal_id), MealItem its foods with the grams and nutrients the app computed,
NutritionFeedback a dish the user confirmed / corrected (prediction + choice only), NutritionSettings
the plate size and reference coin.
"""
import uuid

from sqlalchemy import ARRAY, Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base
from app.timeutil import utcnow


class FoodItem(Base):
    __tablename__ = "food_items"

    id = Column(String(40), primary_key=True)
    name = Column(String(80), nullable=False)
    name_urdu = Column(String(80))
    food_group = Column(String(30), nullable=False)
    category = Column(String(12), nullable=False)
    model_class = Column(String(40))
    kcal_100g = Column(Numeric, nullable=False)
    protein_100g = Column(Numeric, nullable=False)
    carbs_100g = Column(Numeric, nullable=False)
    fiber_100g = Column(Numeric)
    fat_100g = Column(Numeric, nullable=False)
    servings = Column(JSONB, nullable=False, default=list)
    variants = Column(JSONB, nullable=False, default=dict)
    aliases = Column(ARRAY(Text), nullable=False, default=list)
    quality = Column(String(12))
    is_proxy = Column(Boolean, nullable=False, default=False)
    uncertain_fields = Column(ARRAY(Text), nullable=False, default=list)


class MealLog(Base):
    __tablename__ = "meal_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    client_meal_id = Column(UUID(as_uuid=True), nullable=False, unique=True)
    eaten_at = Column(DateTime(timezone=True), nullable=False)
    timezone = Column(String(64), nullable=False, default="UTC")
    local_date = Column(Date, nullable=False)
    meal_type = Column(String(12), nullable=False, default="meal")
    mode = Column(String(12), nullable=False)
    note = Column(String(500))
    app_version = Column(String(20))
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    items = relationship("MealItem", back_populates="meal", cascade="all, delete-orphan",
                         order_by="MealItem.position", passive_deletes=True)


class MealItem(Base):
    __tablename__ = "meal_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    meal_id = Column(UUID(as_uuid=True), ForeignKey("meal_logs.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    position = Column(Integer, nullable=False, default=0)
    food_id = Column(String(40), ForeignKey("food_items.id"))           # 025: optional (a custom food has none)
    custom_name = Column(String(80))                                      # 025: e.g. "salmon nigiri" (Claude food API)
    grams = Column(Numeric, nullable=False)
    kcal = Column(Numeric, nullable=False)
    protein = Column(Numeric, nullable=False)
    carbs = Column(Numeric, nullable=False)
    fat = Column(Numeric, nullable=False)
    fiber = Column(Numeric)
    pieces = Column(Numeric)
    size_factor = Column(Numeric, nullable=False, default=1.0)
    oil_level = Column(String(8))
    name_source = Column(String(12), nullable=False)
    portion_source = Column(String(16), nullable=False)
    confidence = Column(Numeric)

    meal = relationship("MealLog", back_populates="items")


class NutritionFeedback(Base):
    __tablename__ = "nutrition_feedback"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    client_event_id = Column(UUID(as_uuid=True), nullable=False, unique=True)
    predicted_top1 = Column(String(40), nullable=False)
    predicted_top3 = Column(ARRAY(Text), nullable=False)
    chosen_dish = Column(String(40), nullable=False)
    confidence = Column(Numeric, nullable=False)
    model_version = Column(String(60), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)


class NutritionSettings(Base):
    __tablename__ = "nutrition_settings"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    plate_diameter_cm = Column(Numeric, nullable=False, default=26)
    coin_id = Column(String(16))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class NutritionProfile(Base):
    """Inputs for the daily targets (migration 018). NULL activity / goal = the suggested value;
    NULL overrides = calculated."""
    __tablename__ = "nutrition_profiles"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    sex = Column(String(12), nullable=False, default="unspecified")
    activity_level = Column(String(12))
    goal = Column(String(10))
    kcal_override = Column(Integer)
    protein_override = Column(Integer)
    carbs_override = Column(Integer)
    fat_override = Column(Integer)
    fiber_override = Column(Integer)
    pregnant_or_breastfeeding = Column(Boolean, nullable=False, default=False)   # 019: targets off
    hide_calories = Column(Boolean, nullable=False, default=False)               # 019
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class WeightLog(Base):
    """One weight per user per local day (migration 018)."""
    __tablename__ = "weight_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    local_date = Column(Date, nullable=False)
    kg = Column(Numeric, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class HealthScreening(Base):
    """Exercise pre-participation answers (migration 019; ACSM 2015 factors), yes / no only."""
    __tablename__ = "health_screenings"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    currently_active = Column(Boolean, nullable=False)
    symptoms = Column(Boolean, nullable=False)
    known_disease = Column(Boolean, nullable=False)
    answered_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class TargetHistory(Base):
    """A row whenever the calculated targets change, from its local effective day (migration 019)."""
    __tablename__ = "target_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    effective_date = Column(Date, nullable=False)
    kcal = Column(Integer)
    protein = Column(Integer)
    carbs = Column(Integer)
    fat = Column(Integer)
    fiber = Column(Integer)
    inputs = Column(JSONB, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
