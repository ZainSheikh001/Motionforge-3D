"""D-5: passwords over bcrypt's 72-byte limit get a 422 with a clear message, never a 500."""
import uuid

from app.auth.schemas import PASSWORD_TOO_LONG

API = "/api/v1/auth"


def _msg(r):
    return r.json()["detail"][0]["msg"]


def test_register_limits(client):
    e = lambda: f"pw.{uuid.uuid4().hex[:6]}@example.com"  # noqa: E731
    assert client.post(f"{API}/register", json={"email": e(), "password": "a" * 72}).status_code == 201
    r = client.post(f"{API}/register", json={"email": e(), "password": "a" * 73})
    assert r.status_code == 422 and PASSWORD_TOO_LONG in _msg(r)
    r = client.post(f"{API}/register", json={"email": e(), "password": "é" * 37})   # 74 bytes, 37 characters
    assert r.status_code == 422


def test_change_reset_and_login_never_500(client):
    email = f"pw.{uuid.uuid4().hex[:6]}@example.com"
    tok = client.post(f"{API}/register", json={"email": email, "password": "Secret#2026"}).json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    r = client.put(f"{API}/change-password", json={"current_password": "Secret#2026", "new_password": "P" * 80}, headers=h)
    assert r.status_code == 422 and PASSWORD_TOO_LONG in _msg(r)
    from app.auth.service import create_reset_token
    r = client.post(f"{API}/reset-password", json={"token": create_reset_token(email), "new_password": "P" * 80})
    assert r.status_code == 422
    assert client.post(f"{API}/login", json={"email": email, "password": "P" * 80}).status_code == 401
