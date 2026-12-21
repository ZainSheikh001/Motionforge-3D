from pydantic import BaseModel, ConfigDict


class LeaderboardVisibilityIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    show: bool
