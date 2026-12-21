"""Login accepts the seeded demo accounts (reserved .local domain) while registration stays strict;
normal addresses are normalised exactly as before."""
from app.auth.service import hash_password
from app.database import SessionLocal
from app.users.models import User


def _user(email, password="local-test-pass-1"):
    db = SessionLocal()
    try:
        db.add(User(email=email, hashed_password=hash_password(password)))
        db.commit()
    finally:
        db.close()


def test_demo_local_account_can_log_in(client):
    _user("demo@motionforge.local")
    r = client.post("/api/v1/auth/login", json={"email": "demo@motionforge.local", "password": "local-test-pass-1"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "demo@motionforge.local"


def test_wrong_password_and_unknown_local_account_still_rejected(client):
    _user("demo@motionforge.local")
    assert client.post("/api/v1/auth/login", json={"email": "demo@motionforge.local", "password": "nope"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "ghost@motionforge.local", "password": "x"}).status_code == 401


def test_normal_email_normalised_like_registration(client):
    r = client.post("/api/v1/auth/register", json={"email": "Sana.K@Example.COM", "password": "secret123"})
    assert r.status_code == 201 or r.status_code == 200, r.text
    stored = r.json()["user"]["email"]
    r = client.post("/api/v1/auth/login", json={"email": "Sana.K@Example.COM", "password": "secret123"})
    assert r.status_code == 200 and r.json()["user"]["email"] == stored


def test_registration_still_rejects_reserved_domains_and_garbage_login(client):
    assert client.post("/api/v1/auth/register", json={"email": "new@motionforge.local", "password": "secret123"}).status_code == 422
    assert client.post("/api/v1/auth/login", json={"email": "not-an-email", "password": "x"}).status_code == 422
