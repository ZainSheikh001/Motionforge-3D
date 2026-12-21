"""Adaptive Coach API (mounted at /api/v1/coach; migration 018). Only plan target sets / reps, only
with the user's approval; every decision is kept (audit trail) and can be undone.

POST /coach/review                  this week's suggestions for the plan the app shows (≤ 1 per exercise per week)
GET  /coach/adjustments             approved changes (per exercise), suggestions waiting, full history
POST /coach/adjustments/{id}/approve · /reject · /undo
POST /coach/adjustments/reset       "Reset to plan": undo every approved change
"""
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_active_user
from app.coach import service
from app.database import get_db
from app.users.models import User

router = APIRouter()
EXERCISES = ("squat", "pushup", "dumbbell_bicep_curl", "dumbbell_bent_over_row", "dumbbell_side_bend", "deadlift", "hip_thrust",
             "dumbbell_shoulder_press")


class PlanExercise(BaseModel):
    model_config = ConfigDict(extra="forbid")
    exercise: str
    sets: int = Field(ge=1, le=10)
    reps: int = Field(ge=1, le=100)
    reps_band: tuple[int, int]

    @model_validator(mode="after")
    def _check(self):
        if self.exercise not in EXERCISES:
            raise ValueError(f"unknown exercise {self.exercise!r}")
        lo, hi = self.reps_band
        if not (1 <= lo <= hi <= 100):
            raise ValueError("reps_band must be [lo, hi] within 1-100")
        return self


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tz: str | None = None
    plan: list[PlanExercise] = Field(min_length=1, max_length=10)
    injury: bool = False            # the app's `injury` flag (injury module I4): off → unchanged behaviour


class TzIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tz: str | None = None


@router.post("/review")
def review(data: ReviewIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    plan = {p.exercise: p.model_dump() for p in data.plan}          # one entry per exercise
    return service.review(db, user, list(plan.values()), data.tz, injury=data.injury)


class AnswerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tz: str | None = None
    answer: str


@router.post("/weekly-review")
def weekly_review(data: ReviewIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """Checkpoint 6b: the weekly review (layer ON + Guided): a diagnosis and at most ONE change a week."""
    from app.coach import weekly_service
    plan = {p.exercise: p.model_dump() for p in data.plan}
    return {**weekly_service.review(db, user, list(plan.values()), data.tz, injury=data.injury), **service.state(db, user)}


class ReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tz: str | None = None


class ReportDecisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tz: str | None = None
    action: str


@router.post("/weekly-report")
def weekly_report(data: ReportIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """The deep weekly report (2026-12-09), for every user: last Mon–Sun day by day, a verdict and ONE suggestion.
    Created (and saved) on the first call of the week; "Week 1 · building your baseline" until the first full Mon–Sun week has ended."""
    from app.coach import report_service
    return report_service.get_or_create(db, user, data.tz)


@router.post("/weekly-report/decide")
def weekly_report_decide(data: ReportDecisionIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """accept (the change applies at once) · keep (declined, plan unchanged) · got_it (a tip, read)."""
    from app.coach import report_service
    return report_service.decide(db, user, data.tz, data.action)


@router.get("/weekly-reports")
def weekly_reports(tz: str | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    """The report history: every completed week since Week 1 (4-week blocks = months), saved or not."""
    from app.coach import report_history
    return report_history.index(db, user, tz)


@router.get("/weekly-reports/week")
def weekly_reports_week(start: str, tz: str | None = None, db: Session = Depends(get_db),
                        user: User = Depends(get_current_active_user)):
    """One week's report: the latest = the live one (answerable); older = saved, else rebuilt read-only."""
    from app.coach import report_history
    return report_history.week(db, user, tz, start)


@router.get("/weekly-reports/month")
def weekly_reports_month(n: int, tz: str | None = None, db: Session = Depends(get_db),
                         user: User = Depends(get_current_active_user)):
    """The monthly report (4 weeks): a summary and a verdict, no change."""
    from app.coach import report_history
    return report_history.month(db, user, tz, n)


@router.post("/weekly-review/answer")
def weekly_answer(data: AnswerIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    from app.coach import weekly_service
    return weekly_service.answer(db, user, data.tz, data.answer)


@router.get("/adjustments")
def adjustments(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.state(db, user)


@router.post("/adjustments/reset")
def reset(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.reset(db, user)


@router.post("/adjustments/{adj_id}/approve")
def approve(adj_id: UUID, data: TzIn | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.approve(db, user, adj_id, data.tz if data else None)


@router.post("/adjustments/{adj_id}/reject")
def reject(adj_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.reject(db, user, adj_id)


@router.post("/adjustments/{adj_id}/undo")
def undo(adj_id: UUID, data: TzIn | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.undo(db, user, adj_id, data.tz if data else None)
