"""
Shapes shared by every route. Field names are snake_case in Python and camelCase on the wire,
matching the web app's TypeScript types (web/src/api/types). Weights are kg strings with 3
decimals, percentages plain numbers, days "YYYY-MM-DD" and moments ISO timestamps in UTC.
"""

from datetime import datetime
from typing import Any, Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

T = TypeVar("T")
S = TypeVar("S")

Lang = Literal["en", "bn"]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class Named(ApiModel):
    """A link to another record, with the name to show."""

    id: str
    name: str


class Page(ApiModel, Generic[T]):
    """One page of a list, with the total for "1–25 of 312"."""

    items: list[T]
    total: int
    summary: None = None


class SummaryPage(ApiModel, Generic[T, S]):
    """A page plus figures for the whole filtered list."""

    items: list[T]
    total: int
    summary: S | None = None


class HistoryEntry(ApiModel):
    at: datetime
    by: str
    text: str


class ErrorDetail(ApiModel):
    code: str
    message: str
    details: Any = None


class ErrorResponse(ApiModel):
    """Every failure: { "error": { "code", "message", "details" } } (SRS 6.1)."""

    error: ErrorDetail


#: Shown in the API docs for each route, so clients know the failure shape.
ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorResponse, "description": "Not logged in, or the session has ended."},
    403: {"model": ErrorResponse, "description": "The person lacks the permission this needs."},
    422: {"model": ErrorResponse, "description": "Input is missing or wrong; details.fields names each field."},
}
