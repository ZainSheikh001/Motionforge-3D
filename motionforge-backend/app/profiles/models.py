import uuid
from sqlalchemy import Column, String, Integer, Numeric, Text, DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.sql import func
from app.database import Base


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    full_name = Column(String(100), nullable=True)
    age = Column(Integer, nullable=True)
    height_cm = Column(Numeric(5, 2), nullable=True)
    weight_kg = Column(Numeric(5, 2), nullable=True)
    fitness_level = Column(String(20), default="beginner", nullable=False)
    injury_history = Column(Text, nullable=True)
    preferred_mode = Column(String(20), default="athlete", nullable=False)
    workout_goal = Column(String(20), default="strength", nullable=False)
    days_per_week = Column(Integer, default=4, nullable=False)
    workout_plan = Column(JSONB, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    def to_dict(self):
        return {
            "id": str(self.id),
            "user_id": str(self.user_id),
            "full_name": self.full_name,
            "age": self.age,
            "height_cm": float(self.height_cm) if self.height_cm else None,
            "weight_kg": float(self.weight_kg) if self.weight_kg else None,
            "fitness_level": self.fitness_level,
            "injury_history": self.injury_history,
            "preferred_mode": self.preferred_mode,
            "workout_goal": self.workout_goal,
            "days_per_week": self.days_per_week,
            "workout_plan": self.workout_plan,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
