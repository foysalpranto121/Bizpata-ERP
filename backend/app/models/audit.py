"""
The audit trail (FR-PLT-05, 06): who changed what, from what, to what and why; and who opened,
searched, exported or was refused what. Rows are only ever added.
"""

from datetime import datetime

from sqlalchemy import Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utcnow
from app.db.base import Base, UTCDateTime


class ChangeLog(Base):
    __tablename__ = "change_log"
    __table_args__ = (
        Index("ix_change_log_entity", "entity_type", "entity_id", "occurred_at"),
        Index("ix_change_log_type_time", "entity_type", "occurred_at", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    actor_id: Mapped[str | None] = mapped_column(String(40))
    actor_name: Mapped[str] = mapped_column(String(120))
    #: "lot", "quality_test" …
    entity_type: Mapped[str] = mapped_column(String(30))
    entity_id: Mapped[str] = mapped_column(String(40))
    #: How people name the record, e.g. "Lot L-26607".
    entity_label: Mapped[str] = mapped_column(String(120))
    field: Mapped[str] = mapped_column(String(60))
    before_value: Mapped[str] = mapped_column(Text, default="—")
    after_value: Mapped[str] = mapped_column(Text, default="—")
    reason: Mapped[str] = mapped_column(Text, default="")


class ActivityLog(Base):
    __tablename__ = "activity_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True)
    actor_id: Mapped[str | None] = mapped_column(String(40), index=True)
    actor_name: Mapped[str] = mapped_column(String(120))
    #: login, open, search, edit, export, refused …
    action: Mapped[str] = mapped_column(String(20))
    target: Mapped[str] = mapped_column(Text)
    ip_address: Mapped[str | None] = mapped_column(String(64))
    refused: Mapped[bool] = mapped_column(default=False)


class AppMeta(Base):
    """Small facts about the database itself: dataset version, when it was seeded, the demo anchor day."""

    __tablename__ = "app_meta"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, onupdate=utcnow)
