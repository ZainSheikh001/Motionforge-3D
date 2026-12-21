"""chat_history (migration 005): one row per message, 'user' or 'assistant'. Every query filters by user_id."""
import uuid

from sqlalchemy import Column, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.database import Base


class ChatMessage(Base):
    __tablename__ = "chat_history"
    __table_args__ = {"extend_existing": True}

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String, nullable=False)                 # 'user' | 'assistant'
    message = Column(Text, nullable=False)
    created_at = Column(DateTime, server_default=func.now())   # TIMESTAMP (no zone, UTC) as created by 005
