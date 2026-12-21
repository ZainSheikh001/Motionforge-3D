"""weekly_reviews (migration 021): one diagnosis per user per week, and the "why?" answer."""
from sqlalchemy import Column, Date, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.timeutil import utcnow


class WeeklyReview(Base):
    __tablename__ = "weekly_reviews"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    week_start = Column(Date, primary_key=True)
    outcome = Column(String(12), nullable=False)
    message = Column(Text, nullable=False)
    inputs = Column(JSONB, nullable=False, default=dict)
    answer = Column(String(12))
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
