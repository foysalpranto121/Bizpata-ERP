"""
Application settings, read from environment variables and backend/.env (see .env.example).

Every value has a safe development default, so `uv run python -m app.cli serve` works on a fresh
checkout. Production refuses to start with a weak JWT secret or with demo seeding switched on.
"""

from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_SQLITE = f"sqlite:///{(BACKEND_DIR / 'data' / 'bizpata.db').as_posix()}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ---------------------------------------------------------------- service
    app_name: str = "Bizpata ERP API"
    app_env: Literal["development", "demo", "test", "production"] = "development"
    api_host: str = "127.0.0.1"
    api_port: int = Field(default=8100, ge=1, le=65535)
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    docs_enabled: bool = True

    # ---------------------------------------------------------------- database
    database_url: str = DEFAULT_SQLITE
    database_echo: bool = False
    #: Open a fresh connection per request instead of pooling (serverless hosts, behind a pooler such as Neon's).
    database_null_pool: bool = False
    #: Run `alembic upgrade head` when the API starts (development and demo).
    auto_migrate: bool = True

    # ---------------------------------------------------------------- security (FR-PLT-01)
    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    jwt_issuer: str = "bizpata-erp"
    access_token_hours: int = Field(default=12, ge=1, le=72)
    login_max_attempts: int = Field(default=5, ge=1)
    login_lockout_seconds: int = Field(default=300, ge=10)
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://[::1]:5173",
    ]

    # ---------------------------------------------------------------- business rules
    #: All calendar days are Asia/Dhaka (SRS).
    timezone: str = "Asia/Dhaka"
    #: A retest due within this many days (or overdue) is flagged (FR-PUR-06).
    retest_warning_days: int = Field(default=7, ge=0, le=60)
    #: Germination below this shows in red and counts as a QC alert.
    low_germination_pct: float = Field(default=80.0, ge=0, le=100)

    # ---------------------------------------------------------------- demo data
    #: Load the demo dataset into an empty database when the API starts.
    seed_on_startup: bool = True
    #: Password given to every seeded demo login (the web app's demo buttons send "demo").
    seed_demo_password: str = "demo"
    #: Slide every date forward on start-up so the demo data stays as fresh as the day it was seeded.
    demo_rolling_dates: bool = False

    @field_validator("database_url")
    @classmethod
    def _normalise_database_url(cls, value: str) -> str:
        """
        sqlite:///./data/x.db means backend/data/x.db, whatever folder the command runs in; and the
        postgres:// URLs hosting providers hand out use the psycopg 3 driver.
        """
        sqlite = "sqlite:///"
        if value.startswith(sqlite) and not value.endswith(":memory:"):
            path = Path(value[len(sqlite) :])
            if not path.is_absolute():
                return f"{sqlite}{(BACKEND_DIR / path).resolve().as_posix()}"
        for scheme in ("postgres://", "postgresql://"):
            if value.startswith(scheme):
                return "postgresql+psycopg://" + value[len(scheme) :]
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        return value

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.app_env == "production":
            if len(self.jwt_secret) < 32:
                raise ValueError("JWT_SECRET must be a random string of at least 32 characters in production.")
            if self.seed_on_startup or self.demo_rolling_dates:
                raise ValueError("SEED_ON_STARTUP and DEMO_ROLLING_DATES must be false in production.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
