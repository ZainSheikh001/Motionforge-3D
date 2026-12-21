"""Workout session tables (migrations 003 + 007).

One WorkoutSession per completed exercise run, one ExerciseSet under it, RepData per rep,
InjuryFlag per flag raised. Timestamps are aware UTC (TIMESTAMPTZ, migration 010); `timezone` holds the
user's IANA zone for local-calendar bucketing. Only summaries — never landmarks or video.
"""
import uuid

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base
from app.timeutil import utcnow


class WorkoutSession(Base):
    __tablename__ = "workout_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    client_session_id = Column(UUID(as_uuid=True), unique=True)
    mode = Column(String)
    exercise_type = Column(String(40))
    started_at = Column(DateTime(timezone=True), default=utcnow)
    ended_at = Column(DateTime(timezone=True))
    timezone = Column(String(64), default="UTC")
    duration_seconds = Column(Integer)
    active_seconds = Column(Integer, default=0)
    camera_view = Column(String(16))
    overall_score = Column(Numeric)            # accuracy_avg: mean over all attempted reps
    accuracy_best_rep = Column(Numeric)
    total_reps = Column(Integer, default=0)    # attempted = valid + rejected
    reps_valid = Column(Integer, default=0)
    reps_rejected = Column(Integer, default=0)
    status = Column(String(16), default="completed")
    outcome = Column(String(20))             # completed / needs_work / wrong_exercise / no_movement / too_short
    outcome_reason = Column(String(24))
    plan_date = Column(Date)
    plan_week = Column(Integer)
    reps_target = Column(Integer)
    rejected_reasons = Column(JSONB, default=dict)
    error_counts = Column(JSONB, default=dict)
    mismatch_episodes = Column(JSONB, default=list)
    injury_summary = Column(JSONB)
    athlete_metrics = Column(JSONB)          # Athlete mode only (migration 011)
    # sets / target the live workout followed (migration 012) — null = free workout
    target = Column(JSONB)
    sets_completed = Column(Integer)
    target_reached = Column(Boolean)
    rest_seconds_total = Column(Integer)
    # one set = one session (migration 013)
    source = Column(String(16))              # plan | custom | challenge
    set_number = Column(Integer)
    group_id = Column(String(64), index=True)
    injury_risk_score = Column(Numeric)
    app_version = Column(String(32))
    notes = Column(Text)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    sets = relationship("ExerciseSet", back_populates="session", cascade="all, delete-orphan", passive_deletes=True)
    flags = relationship("InjuryFlag", back_populates="session", cascade="all, delete-orphan", passive_deletes=True)


class ExerciseSet(Base):
    __tablename__ = "exercise_sets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    exercise_type = Column(String)
    rep_count = Column(Integer, default=0)
    avg_accuracy = Column(Numeric)
    avg_speed_ms = Column(Numeric)
    avg_depth_degrees = Column(Numeric)
    started_at = Column(DateTime(timezone=True), default=utcnow)
    ended_at = Column(DateTime(timezone=True))

    session = relationship("WorkoutSession", back_populates="sets")
    reps = relationship("RepData", back_populates="set", cascade="all, delete-orphan", passive_deletes=True,
                        order_by="RepData.attempt_index")


class RepData(Base):
    __tablename__ = "rep_data"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    set_id = Column(UUID(as_uuid=True), ForeignKey("exercise_sets.id", ondelete="CASCADE"), nullable=False)
    rep_number = Column(Integer)            # valid reps 1..n; null for rejected attempts
    attempt_index = Column(Integer)         # every attempt in order, rejected included
    accuracy_score = Column(Numeric)
    duration_ms = Column(Integer)
    depth_degrees = Column(Numeric)
    key_metric = Column(Numeric)
    valid = Column(Boolean, default=True)
    rejected_reason = Column(String(40))
    side = Column(String(8))
    errors_detected = Column(JSONB, default=list)
    extra = Column(JSONB)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    set = relationship("ExerciseSet", back_populates="reps")


class InjuryFlag(Base):
    __tablename__ = "injury_flags"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(UUID(as_uuid=True), ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    set_id = Column(UUID(as_uuid=True), ForeignKey("exercise_sets.id", ondelete="SET NULL"))
    risk_level = Column(String)
    body_part = Column(String)
    description = Column(Text)
    flagged_at = Column(DateTime(timezone=True), default=utcnow)

    session = relationship("WorkoutSession", back_populates="flags")
