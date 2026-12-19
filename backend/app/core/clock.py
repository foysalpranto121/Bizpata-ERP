"""
The one place that knows what day it is. Calendar days are Asia/Dhaka (SRS); moments are UTC.

Tests freeze the day with `clock.freeze(date(...))` so rules such as "retest due within 7 days"
are checked against a known date.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import get_settings

_frozen: date | None = None


def today() -> date:
    """Today's calendar day in the business time zone."""
    if _frozen is not None:
        return _frozen
    return datetime.now(ZoneInfo(get_settings().timezone)).date()


def utcnow() -> datetime:
    return datetime.now(UTC)


def days_until(day: date) -> int:
    return (day - today()).days


def warning_horizon() -> date:
    """Retests on or before this day are due (FR-PUR-06)."""
    return today() + timedelta(days=get_settings().retest_warning_days)


@contextmanager
def freeze(day: date) -> Iterator[None]:
    global _frozen
    previous, _frozen = _frozen, day
    try:
        yield
    finally:
        _frozen = previous
