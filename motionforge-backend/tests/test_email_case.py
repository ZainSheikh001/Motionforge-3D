"""D-7: one account per email address whatever the letter case; login / reset ignore case."""
import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.auth.service import create_reset_token
from app.database import SessionLocal
from app.users.models import User

API = "/api/v1/auth"


def test_register_stores_lowercase_and_blocks_case_duplicates(client):
    tag = uuid.uuid4().hex[:6]
    r = client.post(f"{API}/register", json={"email": f"  Ali.{tag}@Example.COM ", "password": "Secret#2026"})
    assert r.status_code == 201 and r.json()["user"]["email"] == f"ali.{tag}@example.com"
    d = client.post(f"{API}/register", json={"email": f"ALI.{tag}@example.com", "password": "Secret#2026"})
    assert d.status_code == 400 and d.json()["detail"] == "Email already registered"


def test_login_and_reset_ignore_case(client):
    tag = uuid.uuid4().hex[:6]
    client.post(f"{API}/register", json={"email": f"sara.{tag}@example.com", "password": "Secret#2026"})
    assert client.post(f"{API}/login", json={"email": f" SARA.{tag}@EXAMPLE.com", "password": "Secret#2026"}).status_code == 200
    tok = create_reset_token(f"Sara.{tag}@Example.com")
    assert client.post(f"{API}/reset-password", json={"token": tok, "new_password": "NewPass#1"}).status_code == 200
    assert client.post(f"{API}/login", json={"email": f"sara.{tag}@example.com", "password": "NewPass#1"}).status_code == 200


def test_legacy_mixed_case_account_still_logs_in(client):
    """An account stored with capitals before the fix (no case twin) logs in with any case."""
    from app.auth.service import hash_password
    tag = uuid.uuid4().hex[:6]
    s = SessionLocal()
    s.add(User(email=f"Old.{tag}@Example.com", hashed_password=hash_password("Secret#2026")))
    s.commit(); s.close()
    assert client.post(f"{API}/login", json={"email": f"old.{tag}@example.com", "password": "Secret#2026"}).status_code == 200


def test_database_refuses_case_duplicates():
    """Migration 015: unique index on lower(email)."""
    tag = uuid.uuid4().hex[:6]
    s = SessionLocal()
    s.add(User(email=f"dup.{tag}@example.com", hashed_password="x"))
    s.commit()
    s.add(User(email=f"DUP.{tag}@example.com", hashed_password="x"))
    with pytest.raises(IntegrityError):
        s.commit()
    s.rollback(); s.close()
