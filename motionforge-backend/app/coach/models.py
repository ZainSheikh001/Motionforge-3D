"""plan_adjustments (migration 018): the Coach's proposals and their audit trail."""
import uuid

from sqlalchemy import Column, Date, DateTime, ForeignKey, SmallInteger, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.timeutil import utcnow


class PlanAdjustment(Base):
    __tablename__ = "plan_adjustments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    week_start = Column(Date, nullable=False)
    exercise = Column(String(40), nullable=False)
    field = Column(String(8), nullable=False)             # sets | reps | level | kcal (8 since migration 021)
    delta = Column(SmallInteger, nullable=False)
    from_value = Column(SmallInteger, nullable=False)
    to_value = Column(SmallInteger, nullable=False)
    rule = Column(String(16), nullable=False)
    reason = Column(Text, nullable=False)
    inputs = Column(JSONB, nullable=False, default=dict)
    status = Column(String(10), nullable=False, default="proposed")
    events = Column(JSONB, nullable=False, default=list)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    decided_at = Column(DateTime(timezone=True))
    undone_at = Column(DateTime(timezone=True))
