"""
CSV export of any list (FR-PLT-11): needs reports.export, is written to the activity log, and is
UTF-8 with a byte-order mark and CRLF line ends so Excel opens Bangla text correctly (FR-ACC-09).
"""

import csv
import io
import re
from collections.abc import Callable, Iterable, Sequence
from typing import Any, TypeVar

from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.services.actor import Actor
from app.services.audit import log_activity

R = TypeVar("R")
Column = tuple[str, Callable[[R], Any]]

_NUMBER = re.compile(r"^-?\d+(\.\d+)?$")


def _safe_cell(value: Any) -> str:
    """Neutralises spreadsheet formulas (CSV injection) without touching plain negative numbers."""
    if value is None:
        return ""
    text = str(value)
    if (text and text[0] in "=+@\t\r") or (text.startswith("-") and not _NUMBER.match(text)):
        return f"'{text}"
    return text


def ensure_can_export(db: Session, actor: Actor, name: str) -> None:
    if not actor.can("reports.export"):
        log_activity(db, actor, "export", f"{name} CSV", refused=True)
        db.commit()
        raise AppError(403, "FORBIDDEN", "Exports need the permission reports.export.")


def csv_response(db: Session, actor: Actor, name: str, columns: Sequence[Column[R]], rows: Iterable[R], file_name: str) -> Response:
    ensure_can_export(db, actor, name)
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow([header for header, _ in columns])
    count = 0
    for row in rows:
        writer.writerow([_safe_cell(get(row)) for _, get in columns])
        count += 1
    log_activity(db, actor, "export", f"{name} CSV ({count} rows)")
    db.commit()
    return Response(
        content="\ufeff" + buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{file_name}.csv"'},
    )
