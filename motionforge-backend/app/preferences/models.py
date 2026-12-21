"""user_preferences (migration 020): the nutrition layer, "Set up nutrition" answers, coaching style."""
from sqlalchemy import ARRAY, Boolean, Column, DateTime, ForeignKey, String, Text, Time
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.timeutil import utcnow


class UserPreferences(Base):
    __tablename__ = "user_preferences"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    nutrition_enabled = Column(Boolean, nullable=False, default=False)
    setup_done = Column(Boolean, nullable=False, default=False)
    setup_steps = Column(ARRAY(Text), nullable=False, default=list)
    cuisines = Column(ARRAY(Text), nullable=False, default=list)
    diet_rules = Column(ARRAY(Text), nullable=False, default=list)
    allergies = Column(ARRAY(Text), nullable=False, default=list)
    wake_time = Column(Time)
    work_start = Column(Time)
    work_end = Column(Time)
    meal_times = Column(ARRAY(Time), nullable=False, default=list)
    workout_time = Column(Time)
    workout_window = Column(JSONB)
    coaching_style = Column(String(8), nullable=False, default="guided")
    meal_split = Column(JSONB)                    # migration 022: {breakfast, lunch, snack, dinner} shares; NULL = default
    level = Column(String(8))                     # migration 021: start | build | strong; NULL = from the plan's days
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
