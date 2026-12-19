"""
Rolling demo dates (DEMO_ROLLING_DATES=true, demo use only).

The browser demo re-seeds itself relative to today on every page load. A database seeded last
week would otherwise drift: retests "due in 4 days" become overdue. On start-up this slides every
business date forward by the days since the data was last anchored, and renumbers year-prefixed
documents when the year changes, so relative ages stay what they were.

Real activity timestamps (activity_log) are never moved. Production refuses this setting.
"""

import logging
from datetime import date, datetime, timedelta

from sqlalchemy import Column, Table, bindparam, select, update
from sqlalchemy.orm import Session

from app.core.clock import today as business_today
from app.models import (
    AppMeta,
    BagMovement,
    BatchMovement,
    ChangeLog,
    Invoice,
    LotArrival,
    PackBatch,
    QualityTest,
    RoleAssignment,
)
from app.seed.loader import renumber

logger = logging.getLogger("bizpata.seed")

DATE_COLUMNS: list[tuple[type, tuple[str, ...]]] = [
    (RoleAssignment, ("valid_from", "valid_to")),
    (LotArrival, ("received_on",)),
    (BagMovement, ("moved_on",)),
    (PackBatch, ("packed_on",)),
    (BatchMovement, ("moved_on",)),
    (QualityTest, ("tested_on", "retest_on", "created_at")),
    (Invoice, ("invoice_date",)),
    (ChangeLog, ("occurred_at",)),
]

DOC_COLUMNS: list[tuple[type, str]] = [
    (LotArrival, "receipt_no"),
    (PackBatch, "batch_no"),
    (BagMovement, "doc_no"),
    (BatchMovement, "doc_no"),
    (Invoice, "invoice_no"),
]


def _shift(value: date | datetime | None, days: int) -> date | datetime | None:
    return None if value is None else value + timedelta(days=days)


def _update_rows(db: Session, table: Table, key: Column, values: list[dict]) -> None:
    if not values:
        return
    columns = [name for name in values[0] if name != "_key"]
    stmt = update(table).where(key == bindparam("_key")).values({name: bindparam(f"_{name}") for name in columns})
    db.connection().execute(stmt, [{"_key": row["_key"], **{f"_{name}": row[name] for name in columns}} for row in values])


def roll_dates(db: Session, today: date | None = None) -> int:
    """Slides the data forward to today. Returns the number of days moved (0 when already current)."""
    day = today or business_today()
    # Locked (PostgreSQL), so two instances starting together cannot both move the data.
    meta = db.get(AppMeta, "data_anchor_date", with_for_update=True)
    if meta is None:
        db.rollback()
        return 0
    anchor = date.fromisoformat(meta.value)
    days = (day - anchor).days
    if days <= 0:
        db.rollback()
        return 0

    for model, names in DATE_COLUMNS:
        table: Table = model.__table__
        key = next(iter(table.primary_key.columns))
        rows = db.connection().execute(select(key, *[table.c[name] for name in names])).all()
        _update_rows(db, table, key, [{"_key": row[0], **{name: _shift(row[i + 1], days) for i, name in enumerate(names)}} for row in rows])

    if anchor.year != day.year:
        for model, name in DOC_COLUMNS:
            table = model.__table__
            key = next(iter(table.primary_key.columns))
            rows = db.connection().execute(select(key, table.c[name])).all()
            renumbered = ((k, v, renumber(v, anchor.year, day.year)) for k, v in rows)
            _update_rows(db, table, key, [{"_key": k, name: new} for k, old, new in renumbered if new != old])

    meta.value = day.isoformat()
    db.commit()
    logger.info("Rolled the demo data forward %d days to %s.", days, day.isoformat())
    return days
