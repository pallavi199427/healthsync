from __future__ import annotations

import asyncio
import socket
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable
from urllib.parse import urlparse

import httpx
import redis.asyncio as aioredis

from ..settings import settings

CheckResult = dict[str, Any]
CONNECT_TIMEOUT_SECONDS = 2
CHECK_TIMEOUT_SECONDS = 3


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _timed_check(check: Callable[[], Awaitable[CheckResult]]) -> CheckResult:
    started = time.perf_counter()
    try:
        result = await asyncio.wait_for(check(), timeout=CHECK_TIMEOUT_SECONDS)
    except asyncio.TimeoutError:
        result = {
            "status": "down",
            "message": f"check timed out after {CHECK_TIMEOUT_SECONDS}s",
        }
    except Exception as exc:
        result = {
            "status": "down",
            "message": str(exc) or exc.__class__.__name__,
        }
    result["latency_ms"] = round((time.perf_counter() - started) * 1000, 2)
    return result


def _configured(name: str, value: Any, missing_status: str = "degraded") -> CheckResult:
    if value:
        return {"status": "ok", "message": f"{name} configured"}
    return {"status": missing_status, "message": f"{name} not configured"}


async def check_database() -> CheckResult:
    database_url = settings.DATABASE_URL.replace("postgresql+psycopg://", "postgresql://", 1)
    parsed = urlparse(database_url)
    host = parsed.hostname
    port = parsed.port or 5432
    if not host:
        return {
            "status": "degraded",
            "message": "DATABASE_URL does not expose a TCP host for health probing",
        }
    if host == "localhost":
        host = "127.0.0.1"

    def _connect() -> None:
        with socket.create_connection((host, port), timeout=CONNECT_TIMEOUT_SECONDS):
            return None

    _connect()
    return {"status": "ok", "message": f"database TCP port reachable at {host}:{port}"}


async def check_redis() -> CheckResult:
    redis = aioredis.from_url(
        settings.REDIS_URL,
        encoding="utf-8",
        decode_responses=True,
        socket_connect_timeout=CONNECT_TIMEOUT_SECONDS,
        socket_timeout=CONNECT_TIMEOUT_SECONDS,
    )
    try:
        await redis.ping()
    finally:
        await redis.aclose()
    return {"status": "ok", "message": "redis reachable"}


async def check_cognito() -> CheckResult:
    """Live check: fetches Cognito's JWKS endpoint to confirm the pool/region are real and reachable —
    stronger than a config-presence check since a wrong pool id or region will fail here."""
    if not settings.COGNITO_USER_POOL_ID:
        return {"status": "degraded", "message": "Cognito not configured"}
    async with httpx.AsyncClient(timeout=CONNECT_TIMEOUT_SECONDS) as client:
        response = await client.get(settings.cognito_jwks_url)
        response.raise_for_status()
        keys = response.json().get("keys", [])
    return {"status": "ok", "message": f"Cognito JWKS reachable ({len(keys)} keys)"}


async def readiness_report() -> dict[str, Any]:
    checks = {
        "database": await _timed_check(check_database),
        "redis": await _timed_check(check_redis),
    }
    status = overall_status(checks, required=("database", "redis"))
    return {
        "status": status,
        "timestamp": _now_iso(),
        "checks": checks,
    }


async def deep_health_report() -> dict[str, Any]:
    checks = {
        "database": await _timed_check(check_database),
        "redis": await _timed_check(check_redis),
        "jwt_secret": _configured("JWT_SECRET", settings.JWT_SECRET, missing_status="down"),
        "cognito": await _timed_check(check_cognito),
        "s3": _check_s3_config(),
        "google_calendar": _check_google_calendar_config(),
        "openai": _configured("OPENAI_API_KEY", settings.OPENAI_API_KEY),
        "gemini": _configured("GOOGLE_API_KEY", settings.GOOGLE_API_KEY),
        "razorpay": _check_group_config(
            "Razorpay",
            {
                "RAZORPAY_KEY_ID": settings.RAZORPAY_KEY_ID,
                "RAZORPAY_KEY_SECRET": settings.RAZORPAY_KEY_SECRET,
                "RAZORPAY_WEBHOOK_SECRET": settings.RAZORPAY_WEBHOOK_SECRET,
            },
        ),
        # SMTP_SERVER/SMTP_PORT have non-empty class defaults (smtp.gmail.com,
        # 587), so they're never a useful "configured?" signal on their own —
        # SMTP_USER/SMTP_PASSWORD (both default "") are the real indicator.
        "smtp": _check_group_config(
            "SMTP",
            {
                "SMTP_USER": settings.SMTP_USER,
                "SMTP_PASSWORD": settings.SMTP_PASSWORD,
            },
        ),
        "revival_api": _check_group_config(
            "Revival API",
            {
                "REVIVAL_API_EMAIL": settings.REVIVAL_API_EMAIL,
                "REVIVAL_API_PASSWORD": settings.REVIVAL_API_PASSWORD,
            },
        ),
    }
    status = overall_status(checks, required=("database", "redis", "jwt_secret"))
    return {
        "status": status,
        "timestamp": _now_iso(),
        "checks": checks,
    }


def _check_s3_config() -> CheckResult:
    required = {
        "S3_BUCKET_NAME": settings.S3_BUCKET_NAME,
        "AWS_REGION": settings.AWS_REGION,
    }
    result = _check_group_config("S3", required)
    result["details"] = {
        "bucket": settings.S3_BUCKET_NAME or None,
        "region": settings.AWS_REGION or None,
    }
    return result


def _check_google_calendar_config() -> CheckResult:
    try:
        info = settings.google_service_account_info
    except Exception as exc:
        return {"status": "degraded", "message": str(exc)}
    message = (
        "Google service account JSON configured"
        if settings.GOOGLE_SERVICE_ACCOUNT_JSON
        else "Google service account file available"
    )
    return {
        "status": "ok",
        "message": message,
        "details": {"service_account_email": info.get("client_email")},
    }


def _check_group_config(name: str, values: dict[str, Any]) -> CheckResult:
    missing = [key for key, value in values.items() if not value]
    if not missing:
        return {"status": "ok", "message": f"{name} configured"}
    return {
        "status": "degraded",
        "message": f"{name} missing: {', '.join(missing)}",
    }


def check_pool_stats(pool: Any) -> CheckResult:
    """Reads live DB connection-pool usage stats. `pool` is app.state.pool."""
    try:
        stats = pool.get_stats()
    except Exception as exc:
        return {"status": "down", "message": str(exc) or exc.__class__.__name__}
    return {"status": "ok", "message": "pool stats available", "details": stats}


def check_scheduler(scheduler: Any) -> CheckResult:
    """Reads the background job scheduler's liveness. `scheduler` is app.state.scheduler."""
    if scheduler is None or not scheduler.running:
        return {"status": "down", "message": "scheduler is not running"}
    jobs = [
        {
            "id": job.id,
            "next_run_time": job.next_run_time.isoformat() if job.next_run_time else None,
        }
        for job in scheduler.get_jobs()
    ]
    return {"status": "ok", "message": "scheduler running", "details": {"jobs": jobs}}


def check_cron_job(latest_run: dict | None, max_age_hours: int = 30) -> CheckResult:
    """Evaluates a cron job's health from its most recent recorded run (see
    CronRunHistoryRepository.get_latest). max_age_hours=30 gives the 02:00/03:00 UTC
    daily jobs a 6-hour grace window past their expected 24h cadence before flagging staleness."""
    if latest_run is None:
        return {"status": "degraded", "message": "job has never run"}
    if latest_run["status"] != "success":
        return {
            "status": "down",
            "message": f"last run failed at {latest_run['started_at'].isoformat()}",
            "details": latest_run.get("details") or {},
        }
    age = datetime.now(timezone.utc) - latest_run["finished_at"]
    if age > timedelta(hours=max_age_hours):
        return {
            "status": "degraded",
            "message": f"last successful run was {age.days}d {age.seconds // 3600}h ago (expected within {max_age_hours}h)",
            "details": latest_run.get("details") or {},
        }
    return {
        "status": "ok",
        "message": f"last run succeeded at {latest_run['finished_at'].isoformat()}",
        "details": latest_run.get("details") or {},
    }


def _read_env_file(path: Path) -> dict[str, str]:
    """Minimal .env parser for read-only presence checks — does not use python-dotenv's
    process-wide load_dotenv() since we must not mutate this process's os.environ with
    another service's variables. Returns {} if the file doesn't exist."""
    if not path.exists():
        return {}
    values: dict[str, str] = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip()
    return values


def check_food_worker_config() -> CheckResult:
    """food_worker (fastapi-backend/food_worker) is a separate service with its own .env —
    not part of fastapi-backend's Settings. This is presence-only, matching the existing
    OpenAI/Gemini/Razorpay checks above, since food_worker's keys aren't wired into this
    process's config (see Phase 2 for making them admin-editable)."""
    env_path = Path(__file__).resolve().parents[2] / "food_worker" / ".env"
    values = _read_env_file(env_path)
    missing = [k for k in ("OPENAI_API_KEY", "GEMINI_API_KEY") if not values.get(k)]
    if not env_path.exists():
        return {"status": "degraded", "message": "food_worker/.env not found"}
    if missing:
        return {"status": "degraded", "message": f"food_worker missing: {', '.join(missing)}"}
    return {"status": "ok", "message": "food_worker OpenAI/Gemini keys configured"}


def check_turn_config() -> CheckResult:
    """TURN server credentials are Vite build-time env vars in frontend/.env, not part of
    fastapi-backend's Settings — presence-only check (see Phase 2 for making this a
    runtime-fetched, admin-editable value instead of a baked-in build value)."""
    env_path = Path(__file__).resolve().parents[3] / "frontend" / ".env"
    values = _read_env_file(env_path)
    details = {
        "server_url": values.get("VITE_TURN_SERVER_URL") or None,
        "username_set": bool(values.get("VITE_TURN_USERNAME")),
        "credential_set": bool(values.get("VITE_TURN_CREDENTIAL")),
    }
    missing = [k for k in ("VITE_TURN_SERVER_URL", "VITE_TURN_USERNAME", "VITE_TURN_CREDENTIAL") if not values.get(k)]
    if not env_path.exists():
        return {"status": "degraded", "message": "frontend/.env not found", "details": details}
    if missing:
        return {
            "status": "degraded",
            "message": f"TURN config missing: {', '.join(missing)} (falls back to public relay)",
            "details": details,
        }
    return {"status": "ok", "message": "TURN server configured", "details": details}


def overall_status(checks: dict[str, CheckResult], required: tuple[str, ...]) -> str:
    if any(checks[name]["status"] != "ok" for name in required):
        return "down"
    if any(check["status"] != "ok" for check in checks.values()):
        return "degraded"
    return "ok"
