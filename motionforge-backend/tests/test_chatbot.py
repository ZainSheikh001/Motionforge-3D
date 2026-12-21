"""AI Chatbot Assistant (SRS 1.7.10, 2026-12-05): FE-1 chat about form / training / progress, FE-2 personalised from
the user's own history (retrieval). The model call (the Claude Code server on the VM) is replaced by a fake that
records what it was sent — no network."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from app.chatbot import llm, retrieval
from app.chatbot import service as chat
from app.config import settings
from tests.conftest import make_record, make_user

API = "/api/v1"
UTC = ZoneInfo("UTC")


def knee_reps(n=10):
    return [{"rep_number": i + 1, "valid": True, "accuracy_score": 80.0, "duration_ms": 2000, "key_metric": 100.0,
             "side": "body", "errors": [{"key": "knee_valgus", "duration_ms": 900}] if i < 6 else []} for i in range(n)]


def seed(client, h, exercise="squat", days=(1, 2, 3), reps=None):
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    for d in days:
        r = client.post(f"{API}/sessions/complete", headers=h, json=make_record(
            now - timedelta(days=d), exercise=exercise, reps=reps or knee_reps(), camera_view="front",
            error_counts={"knee_valgus": 6} if exercise == "squat" else {}))
        assert r.status_code in (200, 201), r.text


@pytest.fixture
def fake_model(monkeypatch):
    calls = []

    def ask(question, context, history):
        calls.append({"question": question, "context": context, "history": history})
        return {"answer": f"Answer {len(calls)} to: {question}", "model_ms": 1234}
    monkeypatch.setattr(llm, "ask", ask)
    monkeypatch.setattr(settings, "chat_api_url", "http://model.test")
    monkeypatch.setattr(settings, "chat_api_token", "t")
    return calls


def test_retrieval_uses_the_users_own_history_and_ranks_the_knee_first(client, db):
    user, h = make_user()
    seed(client, h)
    seed(client, h, exercise="dumbbell_bicep_curl", days=(4,), reps=[{**r, "errors": []} for r in knee_reps()])
    chunks = retrieval.user_chunks(db, user, UTC)
    ids = {c.id for c in chunks}
    assert {"profile", "overview", "ex:squat", "ex:dumbbell_bicep_curl", "injury", "xp"} <= ids
    squat = next(c for c in chunks if c.id == "ex:squat")
    assert "3 completed sessions" in squat.text and "Knee valgus 18×" in squat.text and "median key angle 100°" in squat.text
    inj = next(c for c in chunks if c.id == "injury")
    assert inj.text.startswith("knee: Medium") and "on 18 of 30 squat reps" in inj.text
    chosen = retrieval.select_context(chunks + retrieval.knowledge_chunks(), "why does my knee hurt after squats?")
    user_order = [c.id for c in chosen if c.kind == "user" and not c.always]
    assert user_order[0] in ("ex:squat", "injury")                      # the most relevant of the user's data first
    assert "Fixing knees caving in (valgus)" in [c.title for c in chosen if c.kind == "knowledge"]
    ctx = retrieval.render_context(chosen)
    assert ctx.startswith("USER DATA") and "APP KNOWLEDGE" in ctx and len(ctx) <= retrieval.BUDGET_CHARS + 500


def test_context_never_holds_other_users_data_or_the_email(client, db):
    me, h = make_user()
    other, h2 = make_user()
    seed(client, h2, exercise="pushup")                                 # someone else's push-ups
    ctx = retrieval.render_context(retrieval.select_context(retrieval.user_chunks(db, me, UTC), "push-up progress"))
    assert "push-up history" not in ctx and other.email not in ctx and me.email not in ctx


def test_budget_keeps_always_chunks_and_drops_the_rest():
    chunks = [retrieval.Chunk("profile", "About", "x" * 100, always=True)] + \
             [retrieval.Chunk(f"u{i}", f"Squat {i}", "squat " * 200) for i in range(30)]
    chosen = retrieval.select_context(chunks, "squat", budget=3000)
    assert chosen[0].id == "profile" and sum(len(c.render()) + 2 for c in chosen) <= 3000


def test_message_saves_both_sides_sends_history_and_returns_sources(client, fake_model):
    _, h = make_user()
    seed(client, h)
    r = client.post(f"{API}/chatbot/message", json={"message": "  How is my squat going?  ", "tz": "UTC"}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["answer"]["text"] == "Answer 1 to: How is my squat going?" and d["question"]["role"] == "user"
    assert "Your squat history" in d["sources"] and d["model_ms"] == 1234
    ctx = fake_model[0]["context"]
    assert "Your squat history" in ctx and "3 completed sessions" in ctx                 # FE-2: their own records
    r2 = client.post(f"{API}/chatbot/message", json={"message": "And my knees?"}, headers=h)
    assert r2.status_code == 200
    assert [t["role"] for t in fake_model[1]["history"]] == ["user", "assistant"]          # the earlier turn goes along
    items = client.get(f"{API}/chatbot/history", headers=h).json()["items"]
    assert [m["role"] for m in items] == ["user", "assistant", "user", "assistant"]
    assert items[0]["created_at"].endswith("Z")


def test_history_suggestions_come_from_the_users_data(client, fake_model):
    _, h = make_user()
    seed(client, h)
    d = client.get(f"{API}/chatbot/history", params={"tz": "UTC"}, headers=h).json()
    assert d["configured"] is True and 1 <= len(d["suggestions"]) <= 4
    assert any("squat" in s.lower() or "knee" in s.lower() for s in d["suggestions"]), d["suggestions"]
    _, h2 = make_user()
    assert len(client.get(f"{API}/chatbot/history", headers=h2).json()["suggestions"]) == 4   # a new user: starters


def test_delete_history_and_export(client, fake_model):
    _, h = make_user()
    client.post(f"{API}/chatbot/message", json={"message": "hi"}, headers=h)
    exp = client.get(f"{API}/users/me/export", headers=h).json()
    assert [m["role"] for m in exp["chat_history"]] == ["user", "assistant"]
    assert client.delete(f"{API}/chatbot/history", headers=h).json() == {"deleted": 2}
    assert client.get(f"{API}/chatbot/history", headers=h).json()["items"] == []


def test_offline_model_is_a_503_and_nothing_is_saved(client, monkeypatch):
    _, h = make_user()
    monkeypatch.setattr(settings, "chat_api_url", "")
    r = client.post(f"{API}/chatbot/message", json={"message": "hi"}, headers=h)
    assert r.status_code == 503 and "isn't set up" in r.json()["detail"]
    assert client.get(f"{API}/chatbot/history", headers=h).json()["items"] == []

    def down(*a, **k):
        raise llm.AssistantOffline("The assistant can't be reached right now. Please try again later.")
    monkeypatch.setattr(llm, "ask", down)
    monkeypatch.setattr(settings, "chat_api_url", "http://model.test")
    monkeypatch.setattr(settings, "chat_api_token", "t")
    assert client.post(f"{API}/chatbot/message", json={"message": "hi"}, headers=h).status_code == 503


def test_limits_auth_and_validation(client, fake_model, monkeypatch):
    _, h = make_user()
    assert client.post(f"{API}/chatbot/message", json={"message": "hi"}).status_code in (401, 403)
    assert client.post(f"{API}/chatbot/message", json={"message": ""}, headers=h).status_code == 422
    assert client.post(f"{API}/chatbot/message", json={"message": "x" * 1001}, headers=h).status_code == 422
    assert client.post(f"{API}/chatbot/message", json={"message": "hi", "extra": 1}, headers=h).status_code == 422
    monkeypatch.setattr(settings, "chat_daily_limit", 1)
    assert client.post(f"{API}/chatbot/message", json={"message": "one"}, headers=h).status_code == 200
    assert client.post(f"{API}/chatbot/message", json={"message": "two"}, headers=h).status_code == 429


def test_one_question_at_a_time_per_user(client, fake_model, monkeypatch):
    user, h = make_user()
    chat._busy.add(user.id)
    try:
        assert client.post(f"{API}/chatbot/message", json={"message": "hi"}, headers=h).status_code == 409
    finally:
        chat._busy.discard(user.id)


def test_vm_client_maps_failures_to_safe_messages(monkeypatch):
    import httpx
    monkeypatch.setattr(settings, "chat_api_url", "http://model.test")
    monkeypatch.setattr(settings, "chat_api_token", "secret-token")
    sent = {}

    def post(url, **kw):
        sent.update(url=url, **kw)
        return httpx.Response(200, json={"answer": " ok ", "model_ms": 5}, request=httpx.Request("POST", url))
    monkeypatch.setattr(httpx, "post", post)
    assert llm.ask("q", "ctx", []) == {"answer": "ok", "model_ms": 5}
    assert sent["url"] == "http://model.test/chat" and sent["headers"]["Authorization"] == "Bearer secret-token"
    monkeypatch.setattr(httpx, "post", lambda url, **kw: httpx.Response(502, request=httpx.Request("POST", url)))
    with pytest.raises(llm.AssistantOffline):
        llm.ask("q", "ctx", [])

    def boom(url, **kw):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(httpx, "post", boom)
    with pytest.raises(llm.AssistantOffline, match="can't be reached"):
        llm.ask("q", "ctx", [])
