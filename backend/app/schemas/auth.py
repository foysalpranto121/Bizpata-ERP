"""Login and session (SRS 6.1, FR-PLT-01, 02)."""

from pydantic import BaseModel, Field

from app.schemas.common import ApiModel


class LoginRequest(ApiModel):
    login: str = Field(min_length=1, max_length=60, examples=["rubina"])
    password: str = Field(min_length=1, max_length=200, examples=["demo"])


class StaffOut(ApiModel):
    id: str
    name: str
    #: Job title, e.g. "QC Officer".
    role_title: str
    location: str


class SessionOut(ApiModel):
    staff: StaffOut
    #: Union of the person's current role assignments, named module.action; "*" is every permission.
    permissions: list[str]


class LoginResponse(SessionOut):
    #: Signed JWT for the Authorization: Bearer header; valid 12 hours.
    token: str


class TokenResponse(BaseModel):
    """
    OAuth2 password-flow answer, used by the API docs' Authorize button and API clients. The
    OAuth2 spec names these fields in snake_case, so this one model is not camelCased.
    """

    access_token: str
    token_type: str = "bearer"
