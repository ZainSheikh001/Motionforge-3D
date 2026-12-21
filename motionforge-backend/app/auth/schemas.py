import re
from typing import Optional

from pydantic import BaseModel, EmailStr, TypeAdapter, field_validator

_STRICT_EMAIL = TypeAdapter(EmailStr)
_EMAIL_SHAPE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


PASSWORD_MIN = 8          # E2E 2026-12-06: was 6 ("123456" was accepted); existing passwords still log in
PASSWORD_MAX_BYTES = 72   # bcrypt hashes at most 72 bytes (bcrypt ≥ 5 refuses longer input → was a 500, QA D-5)
PASSWORD_TOO_LONG = ("Password is too long: use at most 72 bytes "
                     "(72 plain letters, digits or symbols; accented letters and emoji count as more)")


def check_password_length(v: str) -> str:
    if isinstance(v, str) and len(v.encode("utf-8")) > PASSWORD_MAX_BYTES:
        raise ValueError(PASSWORD_TOO_LONG)
    return v


def normalize_email(v: str) -> str:
    """One spelling per address: trimmed and lower-cased (register, login, reset — QA D-7)."""
    return v.strip().lower()


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str
    full_name: Optional[str] = None

    _pw_len = field_validator("password")(check_password_length)

    @field_validator("email", mode="before")
    @classmethod
    def trim_email(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("email")
    @classmethod
    def lower_email(cls, v: str) -> str:
        return normalize_email(v)


class LoginRequest(BaseModel):
    email: str
    password: str

    @field_validator("email")
    @classmethod
    def login_email(cls, v: str) -> str:
        """Same normalisation as registration (EmailStr) for every normal address. Login only
        looks an account up, so it also accepts reserved domains that registration rejects, e.g.
        the seeded demo@motionforge.local accounts (scripts/seed_demo_user.py)."""
        v = v.strip()
        try:
            return normalize_email(_STRICT_EMAIL.validate_python(v))
        except ValueError:
            if not _EMAIL_SHAPE.match(v):
                raise ValueError("value is not a valid email address")
            return normalize_email(v)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class UserResponse(BaseModel):
    id: str
    email: str
    role: str
    is_active: bool
    show_on_leaderboard: bool
    onboarding_step: str
    notifications_settings: dict
    created_at: str | None
    updated_at: str | None


class ForgotPasswordRequest(BaseModel):
    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def trim_email(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("email")
    @classmethod
    def lower_email(cls, v: str) -> str:
        return normalize_email(v)


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    _pw_len = field_validator("new_password")(check_password_length)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

    _pw_len = field_validator("new_password")(check_password_length)


class UpdateOnboardingRequest(BaseModel):
    step: str


class MessageResponse(BaseModel):
    message: str
