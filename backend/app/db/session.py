"""
The database engine and sessions.

SQLite is the local demo database; the code uses only portable SQLAlchemy, so DATABASE_URL can
point at PostgreSQL without changes. For SQLite every connection switches on foreign keys (off by
default in SQLite), WAL journaling (readers never block the writer) and a busy timeout.
"""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, NullPool, create_engine, event, make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def _sqlite_pragmas(dbapi_connection: Any, _: Any) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA busy_timeout=5000")
    cursor.close()


def is_sqlite(url: str) -> bool:
    return make_url(url).get_backend_name() == "sqlite"


def sqlite_file(url: str) -> Path | None:
    """The database file of a file-based SQLite URL, else None (in-memory or another database)."""
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite" or parsed.database in (None, "", ":memory:"):
        return None
    return Path(parsed.database)


def remove_sqlite_file(path: Path) -> None:
    """Deletes a SQLite database together with its WAL and shared-memory files."""
    for suffix in ("", "-wal", "-shm"):
        Path(f"{path}{suffix}").unlink(missing_ok=True)


def build_engine(url: str, echo: bool = False, null_pool: bool = False) -> Engine:
    if is_sqlite(url):
        if path := sqlite_file(url):
            path.parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(url, echo=echo, connect_args={"check_same_thread": False})
        event.listen(engine, "connect", _sqlite_pragmas)
        return engine
    if null_pool:
        return create_engine(url, echo=echo, poolclass=NullPool)
    return create_engine(url, echo=echo, pool_pre_ping=True)


class Database:
    """Holds the engine and session factory, built from the settings on first use."""

    def __init__(self) -> None:
        self._engine: Engine | None = None
        self._sessions: sessionmaker[Session] | None = None

    def configure(self) -> None:
        """(Re)builds the engine from the settings; tests call it to switch to a fresh database file."""
        settings = get_settings()
        if self._engine is not None:
            self._engine.dispose()
        self._engine = build_engine(settings.database_url, settings.database_echo, settings.database_null_pool)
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
