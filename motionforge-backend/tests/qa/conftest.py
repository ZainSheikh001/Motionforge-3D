import pytest

from app.config import settings
from tests.qa.harness import write_all


@pytest.fixture(autouse=True)
def no_real_email(monkeypatch):
    """Tests never send email: the real SMTP settings in .env are blanked, so
    send_reset_email() takes its dev path (prints the link) instead of contacting a server."""
    monkeypatch.setattr(settings, "smtp_user", "")
    monkeypatch.setattr(settings, "smtp_password", "")


def pytest_sessionfinish(session, exitstatus):
    write_all()
