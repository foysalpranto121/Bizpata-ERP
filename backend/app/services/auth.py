"""Signing in and permissions (FR-PLT-01, 02)."""

import threading
import time
from collections import deque
from datetime import date
from functools import cache

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.clock import today
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import create_access_token, hash_password, verify_password
from app.models import RoleAssignment, RolePermission, Staff
from app.schemas.auth import LoginResponse, SessionOut, StaffOut
from app.services.actor import Actor, Lang
from app.services.audit import log_activity


@cache
def _dummy_hash() -> str:
    """Checked against when the login does not exist, so a wrong login takes as long as a wrong password."""
    return hash_password("not-a-real-password")


def permissions_of(db: Session, staff_id: str, on: date | None = None) -> frozenset[str]:
    """The union of the roles the person holds on that day (FR-PLT-02)."""
    day = on or today()
    rows = db.scalars(
        select(RolePermission.permission)
        .join(RoleAssignment, RoleAssignment.role_id == RolePermission.role_id)
        .where(
            RoleAssignment.staff_id == staff_id,
            RoleAssignment.valid_from <= day,
            or_(RoleAssignment.valid_to.is_(None), RoleAssignment.valid_to >= day),
        )
        .distinct()
    )
    return frozenset(rows)


def actor_for(db: Session, staff: Staff, lang: Lang = "en", ip: str | None = None) -> Actor:
    return Actor(
        id=staff.id,
        name=staff.full_name,
        post=staff.post,
        location=staff.location,
        permissions=permissions_of(db, staff.id),
        lang=lang,
        ip=ip,
    )


def session_out(actor: Actor) -> SessionOut:
    return SessionOut(
        staff=StaffOut(id=actor.id, name=actor.name, role_title=actor.post, location=actor.location),
        permissions=sorted(actor.permissions),
    )


class LoginThrottle:
    """Locks a login for a while after too many wrong passwords in a row (per process)."""

    def __init__(self) -> None:
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        settings = get_settings()
        with self._lock:
            failures = self._failures.get(key)
            if not failures:
                return
            window_start = time.monotonic() - settings.login_lockout_seconds
            while failures and failures[0] < window_start:
                failures.popleft()
            if len(failures) >= settings.login_max_attempts:
                wait = int(failures[0] + settings.login_lockout_seconds - time.monotonic()) + 1
                raise AppError(
                    429,
                    "TOO_MANY_ATTEMPTS",
                    f"Too many wrong passwords. Try again in {max(wait, 1)} seconds.",
                    {"retryAfterSeconds": max(wait, 1)},
                )

    def fail(self, key: str) -> None:
        with self._lock:
            self._failures.setdefault(key, deque()).append(time.monotonic())

    def clear(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()


throttle = LoginThrottle()


def authenticate(db: Session, login: str, password: str, *, lang: Lang = "en", ip: str | None = None) -> LoginResponse:
    key = login.strip().lower()
    throttle.check(key)
    staff = db.scalar(select(Staff).where(func.lower(Staff.login) == key))
    valid = verify_password(password, staff.password_hash if staff else _dummy_hash())
    if not staff or not staff.is_active or not valid:
        throttle.fail(key)
        log_activity(db, None, "login", f"Refused sign-in for “{key}”", refused=True, actor_name=key or "unknown", ip=ip)
        db.commit()
        raise AppError(401, "UNAUTHORIZED", "Login or password is wrong.")

    throttle.clear(key)
    actor = actor_for(db, staff, lang, ip)
    log_activity(db, actor, "login", "Signed in")
    db.commit()
    return LoginResponse(token=create_access_token(staff.id), **session_out(actor).model_dump())
