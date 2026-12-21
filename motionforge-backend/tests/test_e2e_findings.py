"""E2E findings (2026-12-06), backend side: account times in UTC with 'Z', the 8-character password minimum,
readable labels for pattern keys."""
import uuid

from app.analytics import metrics as M


def test_register_needs_8_characters_and_times_end_in_z(client):
    email = f"pw.{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "1234567", "full_name": "Seven"})
    assert r.status_code == 400 and "at least 8 characters" in r.json()["detail"]
    r = client.post("/api/v1/auth/register", json={"email": email, "password": "12345678", "full_name": "Eight"})
    assert r.status_code == 201, r.text
    tok = r.json()["access_token"]
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["created_at"].endswith("Z") and me["updated_at"].endswith("Z"), me


def test_pattern_keys_have_readable_labels():
    assert M.ERROR_LABELS["arm_down"] == "Arm lowered (not a press)"
