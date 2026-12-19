"""
Passwords and login tokens (FR-PLT-01).

- Passwords are stored as Argon2id hashes (pwdlib), never in plain text.
- Tokens are signed JWTs (HS256 by default) that last 12 hours. The web app reads only `exp`
  to know when to send the officer back to the login page; the server checks the signature,
  issuer and expiry on every request and reloads the person's permissions each time (FR-PLT-02).
"""

import uuid
from dataclasses import dataclass
from datetime import timedelta

import jwt
from pwdlib import PasswordHash

from app.core.clock import utcnow
from app.core.config import get_settings

_hasher = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password, password_hash)
    except Exception:  # A malformed stored hash must never let anyone in.
        return False


@dataclass(frozen=True)
class TokenClaims:
    subject: str
    token_id: str


def create_access_token(staff_id: str, name: str) -> str:
    settings = get_settings()
    now = utcnow()
    payload = {
        "sub": staff_id,
        "name": name,
        "iss": settings.jwt_issuer,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.access_token_hours)).timestamp()),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> TokenClaims | None:
    """The token's subject when its signature, issuer and expiry are good; otherwise None."""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "exp", "iat", "iss"]},
        )
    except jwt.PyJWTError:
        return None
    return TokenClaims(subject=str(payload["sub"]), token_id=str(payload.get("jti", "")))
