"""Request dependencies: the logged-in actor, permission checks, paging and the caller's language."""

from collections.abc import Callable
from datetime import date
from typing import Annotated

from fastapi import Depends, Header, Query, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.errors import forbidden, unauthorized, validation
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import Staff
from app.services.actor import Actor, Lang
from app.services.audit import log_activity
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
    claims = decode_access_token(token)
    if claims is None:
        raise unauthorized("Your session has ended. Please log in again.")
    staff = db.get(Staff, claims.subject)
    if staff is None or not staff.is_active:
        raise unauthorized("This login is no longer active.")
    actor = actor_for(db, staff, lang, client_ip(request))
    request.state.actor = actor
    return actor


CurrentActor = Annotated[Actor, Depends(get_actor)]


def require(*permissions: str) -> Callable[..., Actor]:
    """A dependency that lets the request through when the actor holds any of the permissions."""

    def checker(request: Request, actor: CurrentActor, db: DbSession) -> Actor:
        if not actor.can_any(*permissions):
            needed = " or ".join(permissions)
            log_activity(db, actor, "open", f"Refused: {request.url.path} needs {needed}", refused=True)
            db.commit()
            raise forbidden(needed)
        return actor

    checker.__name__ = f"require_{'_or_'.join(p.replace('.', '_') for p in permissions)}"
    return checker


def get_page(
    page: Annotated[int, Query(ge=1, description="Page number, from 1.")] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1, le=MAX_PAGE_SIZE, description="Rows per page (at most 500).")] = 25,
) -> PageRequest:
    return PageRequest(page=page, page_size=page_size)


Paging = Annotated[PageRequest, Depends(get_page)]

#: ?format=csv on any list returns the whole filtered list as CSV (FR-PLT-11).
CsvFormat = Annotated[str | None, Query(alias="format", description="Send `csv` for the whole filtered list as a CSV file.")]


def wants_csv(value: str | None) -> bool:
    if value in (None, "", "json"):
        return False
    if value == "csv":
        return True
    raise validation({"format": "Use csv, or leave it out."})


def optional_text(value: str | None) -> str | None:
    """Empty query values mean "no filter" (pickers send ?q= while nothing is typed)."""
    return value.strip() or None if value else None


def optional_day(value: str | None, field: str) -> date | None:
    if not value or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip())
    except ValueError as error:
        raise validation({field: "Use a date like 2026-12-19."}) from error


CSV_RESPONSE = {200: {"content": {"text/csv": {}}, "description": "The page as JSON, or the whole filtered list as CSV with ?format=csv."}}
