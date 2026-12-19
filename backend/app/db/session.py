"""
The database engine and sessions.

SQLite is the demo database; the code uses only portable SQLAlchemy, so DATABASE_URL can point
at PostgreSQL without changes. For SQLite every connection switches on foreign keys (off by
default in SQLite), WAL journaling (readers never block the writer) and a busy timeout.
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def _sqlite_pragmas(dbapi_connection: Any, _: Any) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA busy_timeout=5000")
    cursor.close()


def sqlite_file(url: str) -> Path | None:
    """The database file of a file-based SQLite URL, else None (in-memory or another database)."""
    prefix = "sqlite:///"
    if not url.startswith(prefix) or url.endswith(":memory:"):
        return None
    return Path(url[len(prefix) :])


def build_engine(url: str, echo: bool = False) -> Engine:
    if url.startswith("sqlite"):
        if path := sqlite_file(url):
            path.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(url, echo=echo, connect_args={"check_same_thread": False})
        event.listen(engine, "connect", _sqlite_pragmas)
        return engine
    return create_engine(url, echo=echo, pool_pre_ping=True)


class Database:
    """Holds the engine and session factory; tests point it at a throw-away database."""

    def __init__(self) -> None:
        self._engine: Engine | None = None
        self._sessions: sessionmaker[Session] | None = None

    def configure(self, url: str | None = None, echo: bool | None = None) -> None:
        settings = get_settings()
        if self._engine is not None:
            self._engine.dispose()
        self._engine = build_engine(url or settings.database_url, settings.database_echo if echo is None else echo)
        self._sessions = sessionmaker(bind=self._engine, expire_on_commit=False, autoflush=False)

    @property
    def engine(self) -> Engine:
        if self._engine is None:
            self.configure()
        assert self._engine is not None
        return self._engine

    def session(self) -> Session:
        if self._sessions is None:
            self.configure()
        assert self._sessions is not None
        return self._sessions()


database = Database()


def get_db() -> Iterator[Session]:
    """FastAPI dependency: one session per request, rolled back if the request fails."""
    session = database.session()
    try:
        yield session
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
