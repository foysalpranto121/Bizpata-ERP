"""Liveness and readiness, for the dev proxy, monitoring and the module-health screen."""

from typing import Any

from fastapi import APIRouter
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError

from app import __version__
from app.api.deps import DbSession
from app.core.clock import today, utcnow
from app.core.config import get_settings
from app.models import AppMeta

router = APIRouter(tags=["System"])


@router.get("/health", summary="Liveness: the process answers")
def liveness() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/api/health", summary="Readiness: the database answers and is migrated")
def readiness(db: DbSession) -> dict[str, Any]:
    settings = get_settings()
    database: dict[str, Any] = {"dialect": db.get_bind().dialect.name}
    try:
        db.execute(text("SELECT 1"))
        database["ok"] = True
        database["revision"] = db.scalar(text("SELECT version_num FROM alembic_version"))
        meta = {row.key: row.value for row in db.scalars(select(AppMeta))}
        database["dataset"] = {key: meta[key] for key in ("dataset_version", "seeded_at", "data_anchor_date") if key in meta}
    except SQLAlchemyError as error:
        database["ok"] = False
        database["error"] = error.__class__.__name__
    return {
        "status": "ok" if database["ok"] else "degraded",
        "service": settings.app_name,
        "module": "Seed Lots & QC",
        "version": __version__,
        "environment": settings.app_env,
        "time": utcnow().isoformat(),
        "today": today().isoformat(),
        "timezone": settings.timezone,
        "database": database,
    }
