"""Sign-in (SRS 6.1, FR-PLT-01): JSON login for the web app, OAuth2 form login for the API docs."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.security import OAuth2PasswordRequestForm

from app.api.deps import CurrentActor, DbSession, client_ip, get_lang
from app.schemas.auth import LoginRequest, LoginResponse, SessionOut, TokenResponse
from app.schemas.common import ERROR_RESPONSES, ErrorResponse
from app.services import auth as auth_service
from app.services.actor import Lang

router = APIRouter(prefix="/api/auth", tags=["Auth"])

LOGIN_ERRORS = {
    401: {"model": ErrorResponse, "description": "Login or password is wrong."},
    429: {"model": ErrorResponse, "description": "Too many wrong passwords; details.retryAfterSeconds says how long to wait."},
}


@router.post("/login", response_model=LoginResponse, summary="Sign in", responses=LOGIN_ERRORS)
def login(body: LoginRequest, request: Request, db: DbSession, lang: Annotated[Lang, Depends(get_lang)]) -> LoginResponse:
    """Checks the login and password and returns a signed token (12 hours) with the person's permissions."""
    return auth_service.authenticate(db, body.login, body.password, lang=lang, ip=client_ip(request))


@router.post("/token", response_model=TokenResponse, summary="Sign in (OAuth2 form, for API clients)", responses=LOGIN_ERRORS)
def token(form: Annotated[OAuth2PasswordRequestForm, Depends()], request: Request, db: DbSession) -> TokenResponse:
    """The same sign-in as /login, as an OAuth2 password form, so the docs' Authorize button works."""
    result = auth_service.authenticate(db, form.username, form.password, ip=client_ip(request))
    return TokenResponse(access_token=result.token)


@router.get("/me", response_model=SessionOut, summary="Who am I", responses={401: ERROR_RESPONSES[401]})
def me(actor: CurrentActor) -> SessionOut:
    """The logged-in person and their current permissions; the web app calls this after a page reload."""
    return auth_service.session_out(actor)
