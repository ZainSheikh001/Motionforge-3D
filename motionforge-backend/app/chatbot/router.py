"""AI Chatbot Assistant endpoints (shown in the app behind the `chatbot` feature flag).

  POST   /chatbot/message   {message, tz?}  → {question, answer, sources, knowledge, model_ms}
                            503 assistant offline · 429 daily limit · 409 still answering
  GET    /chatbot/history   → {items: [{id, role, text, created_at}], suggestions: [str], configured, daily_limit}
  DELETE /chatbot/history   → {deleted}
Every query is filtered by the signed-in user.
"""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.analytics.service import resolve_tz
from app.auth.dependencies import get_current_active_user
from app.chatbot import service
from app.chatbot.schemas import MessageIn
from app.database import get_db
from app.users.models import User

router = APIRouter()


@router.post("/message")
def message(data: MessageIn, db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return service.send(db, user, data.message, resolve_tz(db, user, data.tz))


@router.get("/history")
def get_history(tz: str | None = Query(None), db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return {"items": service.history(db, user), "suggestions": service.suggestions(db, user, resolve_tz(db, user, tz)),
            **service.status()}


@router.delete("/history")
def delete_history(db: Session = Depends(get_db), user: User = Depends(get_current_active_user)):
    return {"deleted": service.clear(db, user)}
