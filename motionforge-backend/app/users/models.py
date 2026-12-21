import uuid
from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from app.database import Base
from app.timeutil import iso


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=False)
    role = Column(String, default="user", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    show_on_leaderboard = Column(Boolean, default=True, nullable=False)
    onboarding_step = Column(String, default="not_started", nullable=False)
    notifications_settings = Column(JSONB, default={})
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    def to_dict(self):
        return {
            "id": str(self.id),
            "email": self.email,
            "role": self.role,
            "is_active": self.is_active,
            "show_on_leaderboard": self.show_on_leaderboard,
            "onboarding_step": self.onboarding_step,
            "notifications_settings": self.notifications_settings or {},
            # ISO 8601 UTC with 'Z' like every other API time (E2E 2026-12-06: these had no offset)
            "created_at": iso(self.created_at),
            "updated_at": iso(self.updated_at),
        }
