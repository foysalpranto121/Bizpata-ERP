"""
The FastAPI application: the Seed Lots & QC module of Bizpata ERP.

Run it with `uv run python -m app.cli serve` (see README.md). On start-up it migrates the database
to the newest schema and, in development and demo, loads the demo dataset into an empty database.
"""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app import __version__
from app.api.router import api_router
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.db.migrations import upgrade_to_head
from app.db.session import database
from app.seed.loader import seed_if_empty
from app.seed.rolling import roll_dates

logger = logging.getLogger("bizpata")

DESCRIPTION = """
The **Seed Lots & QC** module of Bizpata ERP: supplier lots, bulk bags, quality tests and recall
tracing (SRS FR-PUR-02, FR-PUR-05 to 07, FR-STK-01, 02, 06), plus the dashboard's QC panel.

* **Sign in** with `POST /api/auth/login`, or press **Authorize** above (demo logins: `tariqul`
  MD, `rubina` QC officer, `anwar` purchase, `officer` call centre; password `demo`).
* Send the token as `Authorization: Bearer <token>`. Permissions are named `module.action` and
  re-read on every request.
* Errors are always `{ "error": { "code", "message", "details" } }`; a 422 names each wrong field
  in `details.fields`.
* Any list answers CSV with `?format=csv` (needs `reports.export`; every export is logged).
* Officers never receive supplier names or codes, and see masked phone numbers unless they hold
  `masters.full_numbers`.
"""

TAGS = [
    {"name": "Auth", "description": "Sign-in and the current session (FR-PLT-01, 02)."},
    {"name": "Lots & bags", "description": "Lots with stock from the movement ledgers, sale status, bags in FIFO order."},
    {"name": "Quality tests", "description": "Germination, purity and moisture per lot; retest dates (FR-PUR-05, 06)."},
    {"name": "Recall", "description": "Every buyer of a lot or pack batch (FR-PUR-07)."},
    {"name": "QC dashboard", "description": "Figures for the ERP dashboard and the sync snapshot."},
    {"name": "System", "description": "Health checks."},
]


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if not request.url.path.startswith(("/docs", "/redoc")):
            response.headers.setdefault("X-Frame-Options", "DENY")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    database.configure()
    if settings.auto_migrate:
        upgrade_to_head()
    with database.session() as db:
        if settings.seed_on_startup and (report := seed_if_empty(db)):
            logger.info("Demo dataset loaded for %s.", report.loaded_for)
        if settings.demo_rolling_dates:
            roll_dates(db)
    logger.info(
        "%s %s ready (%s) on http://%s:%s, database %s",
        settings.app_name,
        __version__,
        settings.app_env,
        settings.api_host,
        settings.api_port,
        database.engine.url.render_as_string(hide_password=True),
    )
    yield
    database.engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)
    app = FastAPI(
        title=settings.app_name,
        summary="Seed Lots & QC module",
        description=DESCRIPTION,
        version=__version__,
        openapi_tags=TAGS,
        lifespan=lifespan,
        docs_url="/docs" if settings.docs_enabled else None,
        redoc_url="/redoc" if settings.docs_enabled else None,
        openapi_url="/openapi.json" if settings.docs_enabled else None,
        swagger_ui_parameters={"persistAuthorization": True, "displayRequestDuration": True},
    )
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept", "Accept-Language", "X-Request-ID"],
        expose_headers=["X-Request-ID", "X-Response-Time", "Content-Disposition"],
    )
    install_error_handlers(app)
    app.include_router(api_router)
    return app


app = create_app()
