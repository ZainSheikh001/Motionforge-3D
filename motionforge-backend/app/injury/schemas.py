from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class PainCheckinIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    region: Literal["knee", "spine", "shoulder", "other"]
    feel: Literal["Low", "Medium", "High"] | None = None   # the Start check-in (simple Joint Health, 2026-12-09)
    score: int | None = Field(default=None, ge=0, le=10)  # an old 0–10 check-in (an older app's outbox)
    sharp_pain: bool = False
    swelling: bool = False
    numbness: bool = False
    pain_at_rest: bool = False
    local_date: date | None = None          # default: today in the user's timezone
    exercise: str | None = Field(default=None, max_length=40)   # region "other": the exercise that hurt (A5)

    @model_validator(mode="after")
    def _one_answer(self):
        if self.feel is None and self.score is None:
            raise ValueError("feel (Low / Medium / High) is required")
        return self
