"""Session record (the one payload the app sends at End Workout) and responses.

Every model forbids unknown fields, so anything that isn't a per-rep / per-session summary —
landmarks, frames, angle streams, video — is rejected (422). `service.assert_no_raw_pose`
additionally names the offending field.
"""
from datetime import date, datetime, timezone as dt_timezone
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator

from app.timeutil import iso

# output timestamps: ISO 8601 UTC with 'Z' (never a bare local time)
UtcDatetime = Annotated[datetime, PlainSerializer(iso, return_type=str, when_used='json')]

EXERCISE_TYPES = (
    "squat", "deadlift", "dumbbell_bicep_curl", "hip_thrust",
    "pushup", "dumbbell_side_bend", "dumbbell_bent_over_row", "dumbbell_shoulder_press",
)
# posture analysis sessions may be saved too; they're excluded from exercise analytics
SESSION_TYPES = EXERCISE_TYPES + ("posture_analysis",)
MAX_REPS = 500
MAX_PAYLOAD_BYTES = 200 * 1024

Key = Field(min_length=1, max_length=64)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RepError(Strict):
    key: str = Key
    first_ms: int | None = Field(default=None, ge=0)
    peak_severity: float | None = Field(default=None, ge=0, le=100)
    duration_ms: int | None = Field(default=None, ge=0)


class RepIn(Strict):
    rep_number: int | None = Field(default=None, ge=1)
    valid: bool
    rejected_reason: str | None = Field(default=None, max_length=40)
    accuracy_score: float = Field(ge=0, le=100)
    duration_ms: int | None = Field(default=None, ge=0, le=600_000)
    key_metric: float | None = Field(default=None, ge=-360, le=360)
    side: Literal["left", "right", "both", "body"] | None = None
    errors: list[RepError] = Field(default_factory=list, max_length=50)
    # a few named scalars (e.g. squat min_hip_angle) — never arrays
    extra: dict[str, float] | None = Field(default=None, max_length=5)


class PlanIn(Strict):
    date: date
    plan_week: int | None = Field(default=None, ge=1, le=52)
    reps_target: int | None = Field(default=None, ge=0, le=10_000)


class MismatchEpisodeIn(Strict):
    detected_as: str | None = Field(default=None, max_length=40)
    start_ms: int = Field(ge=0)
    duration_ms: int = Field(ge=0)


class InjuryFlagIn(Strict):
    risk_level: Literal["low", "medium", "high"]
    body_part: str = Field(min_length=1, max_length=40)
    description: str | None = Field(default=None, max_length=500)


class FatigueIn(Strict):
    first_third_accuracy: float = Field(ge=0, le=100)
    last_third_accuracy: float = Field(ge=0, le=100)
    drop: float = Field(ge=-100, le=100)
    message: str | None = Field(default=None, max_length=120)


class ChallengeIn(Strict):
    duration_s: int = Field(ge=1, le=600)
    score: int = Field(ge=0, le=MAX_REPS)
    personal_best: int | None = Field(default=None, ge=0, le=MAX_REPS)
    previous_best: int | None = Field(default=None, ge=0, le=MAX_REPS)
    new_best: bool = False


class TargetIn(Strict):
    """The exercise's set target (plan or custom): sets × reps, recommended rest between sets.
    One SET = one session (set_number says which)."""
    sets: int = Field(ge=1, le=5)
    reps: int = Field(ge=1, le=70)
    rest_s: int = Field(ge=0, le=180)

    @model_validator(mode="after")
    def enough_reps(self):
        if self.sets * self.reps < 5:
            raise ValueError("a target needs at least 5 reps in total (sets × reps)")
        return self


class AthleteMetricsIn(Strict):
    """Athlete-mode performance stats computed on the device from the per-rep data
    (frontend utils/athleteMetrics.js) — summaries only."""
    reps_per_min: float | None = Field(default=None, ge=0, le=600)
    consistency_pct: float | None = Field(default=None, ge=0, le=100)
    fatigue: FatigueIn | None = None
    challenge: ChallengeIn | None = None


class InjuryIn(Strict):
    overall_score: float | None = Field(default=None, ge=0, le=100)
    overall_level: str | None = Field(default=None, max_length=16)
    regions: dict[str, float | str | None] = Field(default_factory=dict, max_length=20)
    flags: list[InjuryFlagIn] = Field(default_factory=list, max_length=50)


class SessionRecordIn(Strict):
    client_session_id: UUID
    started_at: datetime
    ended_at: datetime
    timezone: str = Field(min_length=1, max_length=64)
    duration_seconds: int = Field(ge=0, le=24 * 3600)
    active_seconds: int = Field(ge=0, le=24 * 3600)
    mode: Literal["gym", "athlete", "rehab", "posture"]
    exercise_type: Literal[SESSION_TYPES]  # type: ignore[valid-type]
    camera_view: Literal["front", "side", "diagonal"] | None = None
    plan: PlanIn | None = None
    reps_valid: int = Field(ge=0, le=MAX_REPS)
    reps_rejected: int = Field(ge=0, le=MAX_REPS)
    rejected_reasons: dict[str, int] = Field(default_factory=dict, max_length=50)
    accuracy_avg: float | None = Field(default=None, ge=0, le=100)
    accuracy_best_rep: float | None = Field(default=None, ge=0, le=100)
    reps: list[RepIn] = Field(default_factory=list, max_length=MAX_REPS)
    error_counts: dict[str, int] = Field(default_factory=dict, max_length=100)
    mismatch_episodes: list[MismatchEpisodeIn] = Field(default_factory=list, max_length=100)
    injury: InjuryIn | None = None
    athlete_metrics: AthleteMetricsIn | None = None
    # one set = one session (frontend utils/setTracker): the exercise's target, which set this
    # session ran, whether its reps were reached, and the group (all sets of one exercise on one
    # local day + source). Null for 60-s challenge targets / older sessions.
    target: TargetIn | None = None
    source: Literal["plan", "custom", "challenge"] | None = None
    set_number: int | None = Field(default=None, ge=1, le=5)
    target_reached: bool | None = None
    group_id: str | None = Field(default=None, min_length=1, max_length=64)
    # (012, no longer sent: sets were one session each before 16 Oct)
    sets_completed: int | None = Field(default=None, ge=0, le=5)
    rest_seconds_total: int | None = Field(default=None, ge=0, le=24 * 3600)
    app_version: str | None = Field(default=None, max_length=32)
    # what the summary showed (frontend utils/sessionScoring.js); only 'completed' counts
    outcome: Literal["completed", "needs_work", "wrong_exercise", "no_movement", "too_short"] | None = None
    outcome_reason: str | None = Field(default=None, max_length=24)

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError(f"unknown timezone {v!r}")
        return v

    @field_validator("started_at", "ended_at")
    @classmethod
    def to_utc(cls, v: datetime) -> datetime:
        # stored as aware UTC (TIMESTAMPTZ); a naive input is taken as UTC already
        return v.astimezone(dt_timezone.utc) if v.tzinfo else v.replace(tzinfo=dt_timezone.utc)

    @model_validator(mode="after")
    def consistent(self):
        if self.ended_at < self.started_at:
            raise ValueError("ended_at is before started_at")
        if self.reps:
            valid = sum(1 for r in self.reps if r.valid)
            if valid != self.reps_valid or len(self.reps) - valid != self.reps_rejected:
                raise ValueError("reps_valid / reps_rejected don't match the reps list")
        return self


class SessionSummaryOut(BaseModel):
    """A row for lists (history, recent sessions)."""
    id: UUID
    client_session_id: UUID | None
    exercise_type: str | None
    mode: str | None
    status: str
    started_at: UtcDatetime
    ended_at: UtcDatetime | None
    timezone: str
    duration_seconds: int | None
    active_seconds: int | None
    reps_valid: int
    reps_rejected: int
    accuracy_avg: float | None
    accuracy_best_rep: float | None
    camera_view: str | None
    outcome: str | None = None
    outcome_reason: str | None = None
    athlete_metrics: dict[str, Any] | None = None
    target: dict[str, Any] | None = None
    source: str | None = None
    set_number: int | None = None
    target_reached: bool | None = None
    group_id: str | None = None


class SessionDetailOut(SessionSummaryOut):
    """The full record — same shape the app sent, plus server ids."""
    plan: dict[str, Any] | None
    rejected_reasons: dict[str, int]
    error_counts: dict[str, int]
    mismatch_episodes: list[dict[str, Any]]
    injury: dict[str, Any] | None
    reps: list[dict[str, Any]]
    flags: list[dict[str, Any]]
    app_version: str | None
    gamification_events: dict[str, Any] | None = None   # what this session earned (XP ledger)


class SessionListOut(BaseModel):
    items: list[SessionSummaryOut]
    page: int
    limit: int
    total: int


# ── fine-grained endpoints (kept for compatibility; the app uses /sessions/complete) ──
class SessionStartIn(Strict):
    mode: Literal["gym", "athlete", "rehab", "posture"] | None = None
    exercise_type: Literal[SESSION_TYPES] | None = None  # type: ignore[valid-type]
    timezone: str = "UTC"


class SessionEndIn(Strict):
    duration_seconds: int | None = Field(default=None, ge=0)
    overall_score: float | None = Field(default=None, ge=0, le=100)
    total_reps: int | None = Field(default=None, ge=0)
    injury_risk_score: float | None = Field(default=None, ge=0, le=100)
    notes: str | None = Field(default=None, max_length=2000)


class SetIn(Strict):
    exercise_type: Literal[SESSION_TYPES]  # type: ignore[valid-type]
    rep_count: int = Field(default=0, ge=0, le=MAX_REPS)
    avg_accuracy: float | None = Field(default=None, ge=0, le=100)
    avg_speed_ms: float | None = Field(default=None, ge=0)
    avg_depth_degrees: float | None = None


class RepsBatchIn(Strict):
    reps: list[RepIn] = Field(max_length=MAX_REPS)


class InjuryFlagsIn(Strict):
    flags: list[InjuryFlagIn] = Field(max_length=50)
