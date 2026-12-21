"""Meal plans (migration 022): the slots a user fixed for a day, and per-template feedback."""
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.timeutil import utcnow


class MealPlan(Base):
    __tablename__ = "meal_plans"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    local_date = Column(Date, primary_key=True)
    fixed = Column(JSONB, nullable=False, default=dict)          # {slot: entry the user chose (Swap)}
    shown = Column(JSONB, nullable=False, default=dict)          # {slot: template_id last shown} (variety)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class TemplateFeedback(Base):
    __tablename__ = "template_feedback"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    template_id = Column(String(40), primary_key=True)
    picks = Column(Integer, nullable=False, default=0)
    hidden = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
