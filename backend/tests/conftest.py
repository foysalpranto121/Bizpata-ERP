"""
Test set-up: a real SQLite file built by the Alembic migrations and loaded with the demo dataset,
with the calendar frozen on the dataset's own day so every number in the tests is known.

The seeded file is built once; each test gets a fresh copy, so writes never leak between tests.
"""

import os
import shutil
import sqlite3
import tempfile
from collections.abc import Iterator
from datetime import date
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="bizpata-tests-"))
_LIVE_DB = _TMP / "live.db"
_TEMPLATE_DB = _TMP / "template.db"

# Before anything imports the settings: these override backend/.env.
os.environ.update(
    {
        "APP_ENV": "test",
        "DATABASE_URL": f"sqlite:///{_LIVE_DB.as_posix()}",
        "AUTO_MIGRATE": "false",
        "SEED_ON_STARTUP": "false",
        "DEMO_ROLLING_DATES": "false",
        "JWT_SECRET": "test-secret-that-is-long-enough-for-hs256-0123456789",
        "LOG_LEVEL": "WARNING",
        "LOGIN_MAX_ATTEMPTS": "5",
        "LOGIN_LOCKOUT_SECONDS": "300",
    }
)

import pytest
from fastapi.testclient import TestClient

from app.core import clock
from app.core.config import get_settings
from app.db.migrations import upgrade_to_head
from app.db.session import build_engine, database
from app.main import create_app
from app.seed.loader import load_dataset, seed_database
from app.services.auth import throttle

DATASET = load_dataset()
#: The day the dataset was exported on; the database is seeded and the clock frozen on it.
TODAY = date.fromisoformat(DATASET["anchorDate"])


def _build_template() -> None:
    url = f"sqlite:///{_TEMPLATE_DB.as_posix()}"
    upgrade_to_head(url)
    engine = build_engine(url)
    from sqlalchemy.orm import Session

    with Session(engine) as db:
        seed_database(db, today=TODAY)
    engine.dispose()
    # Fold the WAL into the main file so a plain copy carries everything.
    with sqlite3.connect(_TEMPLATE_DB) as connection:
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        connection.execute("PRAGMA journal_mode=DELETE")


def _fresh_copy() -> None:
    database.configure()  # drops connections to the previous copy
    database.engine.dispose()
    for suffix in ("", "-wal", "-shm"):
        Path(f"{_LIVE_DB}{suffix}").unlink(missing_ok=True)
    shutil.copyfile(_TEMPLATE_DB, _LIVE_DB)


@pytest.fixture(scope="session", autouse=True)
def _session_setup() -> Iterator[None]:
    get_settings.cache_clear()
    _build_template()
    with clock.freeze(TODAY):
        yield
    database.engine.dispose()
    shutil.rmtree(_TMP, ignore_errors=True)


@pytest.fixture
def client() -> Iterator[TestClient]:
    _fresh_copy()
    throttle._failures.clear()
    with TestClient(create_app()) as test_client:
        yield test_client


class Api:
    """A logged-in caller: `api.get("/api/...")` with the bearer token already set."""

    def __init__(self, client: TestClient, login: str, lang: str = "en") -> None:
        response = client.post("/api/auth/login", json={"login": login, "password": "demo"})
        assert response.status_code == 200, response.text
        self.client = client
        self.token = response.json()["token"]
        self.session = response.json()  # flat: staff, permissions, token
        self.headers = {"Authorization": f"Bearer {self.token}", "Accept-Language": lang}

    def get(self, path: str, **params: object):
        return self.client.get(path, params=params, headers=self.headers)

    def post(self, path: str, body: object):
        return self.client.post(path, json=body, headers=self.headers)


@pytest.fixture
def login(client: TestClient):
    """`login("tariqul")` → an Api for that demo user (password "demo")."""
    return lambda name, lang="en": Api(client, name, lang)
