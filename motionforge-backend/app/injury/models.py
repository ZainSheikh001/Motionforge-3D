"""Injury module tables (migration 023). Injury flags stay in app/sessions/models.py (injury_flags)."""
import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, SmallInteger, String
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.timeutil import utcnow


class PainCheckin(Base):
    __tablename__ = "pain_checkins"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    local_date = Column(Date, nullable=False)
    region = Column(String(10), nullable=False)
    score = Column(SmallInteger, nullable=False)
    sharp_pain = Column(Boolean, nullable=False, default=False)
    swelling = Column(Boolean, nullable=False, default=False)
    numbness = Column(Boolean, nullable=False, default=False)
    pain_at_rest = Column(Boolean, nullable=False, default=False)
    exercise = Column(String(40))                     # region "other": the exercise that hurt (migration 024)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    def to_dict(self) -> dict:
        return {"id": str(self.id), "local_date": self.local_date.isoformat(), "region": self.region, "score": self.score,
                "sharp_pain": self.sharp_pain, "swelling": self.swelling, "numbness": self.numbness,
                "pain_at_rest": self.pain_at_rest, "exercise": self.exercise, "feel": feel_of(self.score, self.sharp_pain
                or self.swelling or self.numbness or self.pain_at_rest)}


def feel_of(score, box=False) -> str:
    """A stored check-in as the Start check-in's answer: 5+ or an old box ticked → High, 3–4 → Medium, else Low."""
    return "High" if box or (score or 0) >= 5 else "Medium" if (score or 0) >= 3 else "Low"


class InjurySettings(Base):
    """The one-time consent before the first pain check-in (migration 024)."""
    __tablename__ = "injury_settings"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    consent_at = Column(DateTime(timezone=True), nullable=False)
    consent_version = Column(SmallInteger, nullable=False, default=1)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
