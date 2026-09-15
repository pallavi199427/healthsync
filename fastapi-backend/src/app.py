# server/src/app.py
from __future__ import annotations

import logging
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

# Load environment variables from .env file
env_path = Path(__file__).parent.parent / ".env"
load_dotenv(dotenv_path=env_path)

# noqa: E402 — .settings reads env vars at import time, so it must be imported
# only after load_dotenv() has populated them above.
from .settings import settings  # noqa: E402
from .logging_config import configure_logging  # noqa: E402

configure_logging(settings.ENVIRONMENT)

# noqa: E402 — these must be imported only after configure_logging() has run
# above, so that any import-time logging in .db/.exceptions/.middleware/.routes
# uses the configured logging setup.
from .db import lifespan  # noqa: E402
from .exceptions import HealthSyncError  # noqa: E402
from .middleware import CorrelationIDMiddleware  # noqa: E402
from .routes.api import api_router  # noqa: E402

_logger = logging.getLogger(__name__)


def create_app() -> FastAPI:
    app = FastAPI(lifespan=lifespan)

    # ── Global exception handlers ─────────────────────────────────────
    def _request_id(request: Request) -> str:
        return getattr(request.state, "request_id", "unknown")

    @app.exception_handler(HealthSyncError)
    async def _healthsync_error_handler(request: Request, exc: HealthSyncError):
        headers = {}
        if exc.status_code == 503:
            headers["Retry-After"] = "2"
        return JSONResponse(
            status_code=exc.status_code,
            headers=headers,
            content={
                "error": exc.error_code,
                "message": exc.message,
                "details": exc.details,
                "request_id": _request_id(request),
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error_handler(request: Request, exc: StarletteHTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": "http_error",
                "message": str(exc.detail),
                "details": {},
                "request_id": _request_id(request),
            },
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error_handler(request: Request, exc: RequestValidationError):
        safe_errors = []
        for err in exc.errors():
            safe_errors.append({
                "type": err.get("type"),
                "loc": err.get("loc"),
                "msg": err.get("msg"),
                "input": str(err.get("input")) if err.get("input") is not None else None,
            })
        return JSONResponse(
            status_code=422,
            content={
                "error": "validation_error",
                "message": "Request validation failed",
                "details": {"errors": safe_errors},
                "request_id": _request_id(request),
            },
        )

    @app.exception_handler(Exception)
    async def _unhandled_error_handler(request: Request, exc: Exception):
        rid = _request_id(request)
        _logger.exception(
            "Unhandled error on %s %s request_id=%s", request.method, request.url.path, rid,
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": "internal_error",
                "message": "An unexpected error occurred",
                "details": {},
                "request_id": rid,
            },
        )

    # Correlation ID must be first so request_id is available to error handlers
    app.add_middleware(CorrelationIDMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ALLOW_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Health check
    @app.get("/healthz")
    async def healthz():
        return {"ok": True}

    # Routers
    app.include_router(api_router)

    return app


# Uvicorn entrypoint: uvicorn src.app:app --reload
app = create_app()
