"""
One ASGI middleware for every HTTP answer: a request ID (kept from the caller when sent), the time
taken, security headers, and one access-log line. Written as plain ASGI rather than Starlette's
BaseHTTPMiddleware, so responses pass straight through without being buffered.
"""

import logging
import time
import uuid

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

access_logger = logging.getLogger("bizpata.access")

#: The API docs load in a frame-free page of their own; everything else may never be framed.
_FRAMEABLE = ("/docs", "/redoc")


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path: str = scope["path"]
        request_id = Headers(scope=scope).get("x-request-id") or uuid.uuid4().hex[:16]
        # Read by the error handler as request.state.request_id.
        scope.setdefault("state", {})["request_id"] = request_id
        started = time.perf_counter()
        status = 500

        async def send_with_headers(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
                headers["X-Response-Time"] = f"{(time.perf_counter() - started) * 1000:.1f}ms"
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("Referrer-Policy", "no-referrer")
                if not path.startswith(_FRAMEABLE):
                    headers.setdefault("X-Frame-Options", "DENY")
                if path.startswith("/api/"):
                    headers.setdefault("Cache-Control", "no-store")
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        finally:
            if path != "/health":
                elapsed_ms = (time.perf_counter() - started) * 1000
                access_logger.info("%s %s -> %s in %.1fms [%s]", scope["method"], path, status, elapsed_ms, request_id)
