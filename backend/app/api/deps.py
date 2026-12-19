"""Request dependencies: the logged-in actor, permission checks, paging, the caller's language and query types."""

from collections.abc import Callable
from datetime import date
from typing import Annotated, Literal

from fastapi import Depends, Header, Query, Request
from fastapi.security import OAuth2PasswordBearer
from pydantic import AfterValidator, BeforeValidator
from sqlalchemy.orm import Session

from app.core.errors import unauthorized
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import Staff
from app.services.actor import Actor, Lang
from app.services.audit import ensure_permission
from app.services.auth import actor_for
from app.services.paging import MAX_PAGE_SIZE, PageRequest

# The API docs' "Authorize" button signs in through /api/auth/token; the web app sends the same Bearer token.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/token", auto_error=False, description="Bizpata ERP login")

DbSession = Annotated[Session, Depends(get_db)]


def get_lang(accept_language: Annotated[str | None, Header()] = None) -> Lang:
    """Bangla when the browser asks for it (the web app sends its language in Accept-Language)."""
    return "bn" if (accept_language or "").lower().startswith("bn") else "en"


def client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


def get_actor(
    request: Request,
    db: DbSession,
    lang: Annotated[Lang, Depends(get_lang)],
    token: Annotated[str | None, Depends(oauth2_scheme)],
) -> Actor:
    """The logged-in person. Permissions are read again on every request (FR-PLT-02)."""
    if not token:
        raise unauthorized()
    staff_id = decode_access_token(token)
    if staff_id is None:
        raise unauthorized("Your session has ended. Please log in again.")
    staff = db.get(Staff, staff_id)
    if staff is None or not staff.is_active:
        raise unauthorized("This login is no longer active.")
    return actor_for(db, staff, lang, client_ip(request))


CurrentActor = Annotated[Actor, Depends(get_actor)]


def require(*permissions: str) -> Callable[..., Actor]:
    """A dependency that lets the request through when the actor holds any of the permissions."""

    def checker(request: Request, actor: CurrentActor, db: DbSession) -> Actor:
        ensure_permission(db, actor, *permissions, action="open", target=f"{request.method} {request.url.path}")
        return actor

    return checker


PurchasingEditor = Annotated[Actor, Depends(require("purchasing.edit"))]


def get_page(
    page: Annotated[int, Query(ge=1, description="Page number, from 1.")] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=MAX_PAGE_SIZE, description="Rows per page (at most 500).")] = 25,
) -> PageRequest:
    return PageRequest(page=page, page_size=page_size)


Paging = Annotated[PageRequest, Depends(get_page)]


# ---------------------------------------------------------------- query parameter types
# The web app's pickers send an empty value (?lotId=) while nothing is chosen: that means "no filter".


def _blank_to_none(value: object) -> object:
    return None if isinstance(value, str) and not value.strip() else value


def _blank_to_false(value: object) -> object:
    return False if _blank_to_none(value) is None else value


Blank = BeforeValidator(_blank_to_none)

OptionalId = Annotated[str | None, Blank]
OptionalDay = Annotated[date | None, Blank]
#: 1/0 or true/false; empty means no.
Flag = Annotated[bool, BeforeValidator(_blank_to_false)]
#: Free search text, trimmed.
SearchText = Annotated[str, AfterValidator(str.strip)]

#: ?format=csv on any list returns the whole filtered list as CSV (FR-PLT-11).
CsvFormat = Annotated[
    Literal["json", "csv"] | None,
    Blank,
    Query(alias="format", description="`csv` for the whole filtered list as a CSV file (needs reports.export)."),
]

CSV_RESPONSE = {200: {"content": {"text/csv": {}}, "description": "The page as JSON, or the whole filtered list as CSV with ?format=csv."}}
