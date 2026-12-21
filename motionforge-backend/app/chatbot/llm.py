"""The language model behind the assistant: the Claude Code server on the Oracle VM (food-claude-server POST /chat),
called SERVER-SIDE with its token from the backend .env (CHAT_API_URL, CHAT_API_TOKEN): the browser never sees it."""
import httpx

from app.config import settings


class AssistantOffline(Exception):
    """The model server isn't configured, can't be reached, or failed; the message is safe to show."""


def ask(question: str, context: str, history: list[dict]) -> dict:
    """→ {answer, model_ms}. Raises AssistantOffline."""
    if not settings.chat_api_url or not settings.chat_api_token:
        raise AssistantOffline("The assistant isn't set up on this server yet.")
    try:
        r = httpx.post(settings.chat_api_url.rstrip("/") + "/chat", timeout=settings.chat_timeout_s,
                       headers={"Authorization": f"Bearer {settings.chat_api_token}"},
                       json={"question": question, "context": context, "history": history})
    except httpx.TimeoutException:
        raise AssistantOffline("The assistant took too long to answer. Please try again.")
    except httpx.HTTPError:
        raise AssistantOffline("The assistant can't be reached right now. Please try again later.")
    if r.status_code != 200:
        raise AssistantOffline("The assistant couldn't answer right now. Please try again.")
    data = r.json()
    answer = str(data.get("answer") or "").strip()
    if not answer:
        raise AssistantOffline("The assistant gave an empty answer. Please try again.")
    return {"answer": answer, "model_ms": int(data.get("model_ms") or 0)}
