"""Gamification tables (migrations 004 + 009).

xp_events is the ledger and the source of truth for XP; gamification_profiles is a cache
recomputed from it (service.rebuild_profile). Timestamps are aware UTC (TIMESTAMPTZ).
"""
import uuid

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.timeutil import utcnow


class XpEvent(Base):
    __tablename__ = "xp_events"
    __table_args__ = (UniqueConstraint("user_id", "source", "source_id", name="xp_events_user_source_key"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    source = Column(String(16), nullable=False)        # session | badge | challenge | backfill | revoke
    source_id = Column(String(80), nullable=False)     # session id / badge key / challenge id (+ #n on re-award)
    amount = Column(Integer, nullable=False)           # negative for revoke
    breakdown = Column(JSONB, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class UserBadge(Base):
    __tablename__ = "user_badges"
    __table_args__ = (UniqueConstraint("user_id", "badge_key", name="user_badges_user_badge_key"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    badge_key = Column(String(40), nullable=False)
    earned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    session_id = Column(UUID(as_uuid=True), ForeignKey("workout_sessions.id", ondelete="SET NULL"))


class UserChallenge(Base):
    __tablename__ = "user_challenges"
    __table_args__ = (UniqueConstraint("user_id", "challenge_key", "week_start", name="user_challenges_user_key_week"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    challenge_key = Column(String(40), nullable=False)
    week_start = Column(Date, nullable=False)
    target = Column(Integer, nullable=False)
    progress = Column(Integer, default=0, nullable=False)
    xp_reward = Column(Integer, nullable=False)
    status = Column(String(12), default="active", nullable=False)   # active | completed | expired
    completed_at = Column(DateTime(timezone=True))
    completed_session_id = Column(UUID(as_uuid=True), ForeignKey("workout_sessions.id", ondelete="SET NULL"))
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class GamificationProfile(Base):
    """Cache only — never the source of truth (see xp_events)."""
    __tablename__ = "gamification_profiles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    xp_points = Column(Integer, default=0)
    level = Column(Integer, default=1)
    level_title = Column(String(40), default="Beginner")
    current_streak = Column(Integer, default=0)
    best_streak = Column(Integer, default=0)
    total_sessions = Column(Integer, default=0)
    last_awarded_session_at = Column(DateTime(timezone=True))
    badges = Column(JSONB, default=list)       # legacy (004), no longer read
    challenges = Column(JSONB, default=list)   # legacy (004), no longer read
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
