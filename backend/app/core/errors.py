"""
Errors in the shape of SRS 6.1, which the web app's api/client.ts reads:

    { "error": { "code": "VALIDATION", "message": "...", "details": { "fields": { "note": "..." } } } }

Every failure leaves through one of these handlers, so a client never sees a stack trace or a
framework-specific error body.
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic.alias_generators import to_camel
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("bizpata.errors")


class AppError(Exception):
    """A broken business rule or a refused request, with the code the web app reacts to."""

    def __init__(self, status_code: int, code: str, message: str, details: Any = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


def not_found(what: str) -> AppError:
    return AppError(404, "NOT_FOUND", f"No such {what}.")


def forbidden(permission: str) -> AppError:
    return AppError(403, "FORBIDDEN", f"This needs the permission {permission}.")


def unauthorized(message: str = "Please log in.") -> AppError:
    return AppError(401, "UNAUTHORIZED", message)


def validation(fields: dict[str, str], message: str = "Some details are missing or wrong.") -> AppError:
    return AppError(422, "VALIDATION", message, {"fields": fields})


def check(fields: dict[str, str | bool | None]) -> None:
    """Raises one VALIDATION error naming every field whose value is a message (falsy means fine)."""
    problems = {name: str(message) for name, message in fields.items() if message}
    if problems:
        raise validation(problems)


def error_body(code: str, message: str, details: Any = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details}}


def _request_id(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, error: AppError) -> JSONResponse:
        return JSONResponse(error_body(error.code, error.message, error.details), status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for problem in error.errors():
            location = [str(part) for part in problem.get("loc", ()) if part not in ("body", "query", "path")]
            name = to_camel(location[-1]) if location else "request"
            fields.setdefault(name, problem.get("msg", "Invalid value."))
        body = error_body("VALIDATION", "Some details are missing or wrong.", {"fields": fields})
        return JSONResponse(body, status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, error: StarletteHTTPException) -> JSONResponse:
        codes = {401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED", 429: "TOO_MANY_REQUESTS"}
        code = codes.get(error.status_code, f"HTTP_{error.status_code}")
        message = "There is no such address." if error.status_code == 404 else str(error.detail)
        return JSONResponse(error_body(code, message), status_code=error.status_code, headers=error.headers)

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, error: Exception) -> JSONResponse:
        request_id = _request_id(request)
        logger.exception("Unhandled error on %s %s (request %s)", request.method, request.url.path, request_id)
        body = error_body("INTERNAL", "Something went wrong on the server. It has been logged.", {"requestId": request_id})
        return JSONResponse(body, status_code=500)
