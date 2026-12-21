"""AI Chatbot Assistant (SRS 1.7.10, final release).
FE-1: answers questions about form, training and progress in a chat.
FE-2: personalised from the user's own session history: every question retrieves the user's current data
(retrieval.py) and sends it with the question and the last turns to the model (llm.py). Every query is filtered by
the signed-in user; nothing about other users is ever read.
"""
import logging
import threading
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.chatbot import llm
from app.chatbot.models import ChatMessage
from app.chatbot.retrieval import NAME, REGION, knowledge_chunks, render_context, select_context, user_chunks
from app.config import settings
from app.timeutil import iso
from app.users.models import User

log = logging.getLogger(__name__)
HISTORY_TURNS = 6                 # earlier messages sent with a question (3 questions + 3 answers)
_busy: set = set()                # users with a question being answered (one at a time: one small VM)
_busy_lock = threading.Lock()


def _utc_iso(dt):
    return iso(dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt)


def _out(m: ChatMessage) -> dict:
    return {"id": str(m.id), "role": m.role, "text": m.message, "created_at": _utc_iso(m.created_at)}


def history(db: Session, user: User, limit: int = 50) -> list[dict]:
    rows = db.execute(select(ChatMessage).where(ChatMessage.user_id == user.id)
                      .order_by(ChatMessage.created_at.desc(), ChatMessage.role.desc()).limit(limit)).scalars().all()
    return [_out(m) for m in reversed(rows)]


def clear(db: Session, user: User) -> int:
    n = db.execute(delete(ChatMessage).where(ChatMessage.user_id == user.id)).rowcount or 0
    db.commit()
    return n


def asked_today(db: Session, user: User) -> int:
    since = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(hours=24)
    return db.execute(select(func.count()).select_from(ChatMessage).where(
        ChatMessage.user_id == user.id, ChatMessage.role == "user", ChatMessage.created_at >= since)).scalar() or 0


def send(db: Session, user: User, message: str, tz: ZoneInfo) -> dict:
    q = " ".join(message.split())
    if not q:
        raise HTTPException(422, "Type a question first.")
    if asked_today(db, user) >= settings.chat_daily_limit:
        raise HTTPException(429, f"You've asked {settings.chat_daily_limit} questions in the last 24 hours. Please try again later.")
    with _busy_lock:
        if user.id in _busy:
            raise HTTPException(409, "Still answering your last question.")
        _busy.add(user.id)
    try:
        turns = [{"role": m["role"], "text": m["text"]} for m in history(db, user, HISTORY_TURNS)]
        chunks = user_chunks(db, user, tz) + knowledge_chunks()
        chosen = select_context(chunks, q)
        try:
            res = llm.ask(q, render_context(chosen), turns)
        except llm.AssistantOffline as e:
            raise HTTPException(503, str(e))
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        um = ChatMessage(user_id=user.id, role="user", message=q, created_at=now)
        am = ChatMessage(user_id=user.id, role="assistant", message=res["answer"], created_at=now + timedelta(milliseconds=1))
        db.add_all([um, am])
        db.commit()
        sources = [c.title for c in chosen if c.kind == "user" and c.score > 0][:4]
        return {"question": _out(um), "answer": _out(am), "sources": sources,
                "knowledge": [c.title for c in chosen if c.kind == "knowledge"], "model_ms": res["model_ms"]}
    finally:
        with _busy_lock:
            _busy.discard(user.id)


def suggestions(db: Session, user: User, tz: ZoneInfo) -> list[str]:
    """Up to 4 starter questions from the user's own data (their top faults, body check, progress, nutrition)."""
    out: list[str] = []
    try:
        from app.analytics import service as A
        ex = sorted(A.exercises(db, user, tz, "month")["exercises"], key=lambda e: -(e.get("sessions") or 0))
        for e in ex[:2]:
            if e.get("top_error"):
                out.append(f"How do I fix my {e['top_error']['label'].lower()} on {NAME.get(e['exercise_type'], 'that exercise')}s?")
        if ex:
            out.append("How has my form improved this month?")
    except Exception:                                    # noqa: BLE001 — suggestions are optional
        log.exception("chatbot: suggestions (analytics)")
    try:
        from app.injury import service as I
        s = I.summary(db, user, tz)
        for r, label in REGION.items():
            if s["regions"][r]["level"] in ("Medium", "High"):
                out.insert(0, f"Why is my {label} risk {s['regions'][r]['level']}, and what should I change?")
                break
    except Exception:                                    # noqa: BLE001
        log.exception("chatbot: suggestions (injury)")
    try:
        from app.preferences.models import UserPreferences
        p = db.get(UserPreferences, user.id)
        if p is not None and p.nutrition_enabled:
            out.append("Am I eating enough protein for my training?")
    except Exception:                                    # noqa: BLE001
        log.exception("chatbot: suggestions (nutrition)")
    if not out:
        out = ["How do I start with squats safely?", "How does the app count my reps?",
               "What should I train this week?", "How do I set up my camera?"]
    seen, uniq = set(), []
    for s in out:
        if s not in seen:
            seen.add(s)
            uniq.append(s)
    return uniq[:4]


def status() -> dict:
    return {"configured": bool(settings.chat_api_url and settings.chat_api_token), "daily_limit": settings.chat_daily_limit}
