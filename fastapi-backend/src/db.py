# server/src/db.py
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import Request
from psycopg.rows import dict_row
from psycopg import AsyncConnection
from psycopg_pool import AsyncConnectionPool

from .settings import settings, apply_db_overrides
from .cron.phase_evaluator import create_phase_scheduler

_pool: AsyncConnectionPool | None = None

async def _configure_connection(conn: AsyncConnection) -> None:
    await conn.set_autocommit(True)
    await conn.execute("SET TIME ZONE 'UTC'")
    await conn.set_autocommit(False)


def get_pool() -> AsyncConnectionPool:
    """
    Lazily initialize the global AsyncConnectionPool.
    For Lambda, this will persist across warm invocations.
    """
    global _pool
    if _pool is None:
        _pool = AsyncConnectionPool(
            conninfo=settings.DATABASE_URL,
            min_size=settings.PGPOOL_MIN_SIZE,
            max_size=settings.PGPOOL_MAX_SIZE,
            max_idle=settings.PGPOOL_MAX_IDLE,
            timeout=settings.PGPOOL_TIMEOUT,
            kwargs={"row_factory": dict_row},
            open=False,                      # open explicitly in lifespan
            configure=_configure_connection, # called for each new physical conn
        )
    return _pool

@asynccontextmanager
async def lifespan(app):
    """
    FastAPI lifespan: open the pool on startup, close on shutdown.
    """
    pool = get_pool()
    await pool.open()
    app.state.pool = pool

    # Overlay any technical_admin-configured settings on top of the .env
    # defaults, now that the pool is open. If this table doesn't exist yet
    # (migration not applied) or the query fails for any reason, fall back to
    # .env-only config rather than blocking startup over an optional feature.
    try:
        async with pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute("SELECT key, value FROM app_settings")
                rows = await cur.fetchall()
                apply_db_overrides(dict(rows))
    except Exception:
        logging.getLogger(__name__).warning(
            "Could not load app_settings overrides at startup — using .env defaults only",
            exc_info=True,
        )

    # Same overlay idea as app_settings above, but for the encrypted Google
    # Calendar credential (src/repositories/google_credentials_repo.py):
    # a technical_admin's saved credential becomes the effective
    # GOOGLE_SERVICE_ACCOUNT_JSON on every fresh worker boot, with no
    # restart-time .env edit needed. Missing table/migration/key falls back
    # to .env, same fail-soft posture as the block above.
    try:
        from .crypto import decrypt

        async with pool.connection() as conn:
            async with conn.cursor(row_factory=dict_row) as cur:
                await cur.execute(
                    "SELECT ciphertext FROM google_credentials WHERE id = 'google_calendar'"
                )
                row = await cur.fetchone()
        if row:
            settings.GOOGLE_SERVICE_ACCOUNT_JSON = decrypt(row["ciphertext"])
    except Exception:
        logging.getLogger(__name__).warning(
            "Could not load Google credential override at startup — using .env defaults only",
            exc_info=True,
        )

    scheduler = create_phase_scheduler()
    scheduler.start()
    app.state.scheduler = scheduler

    try:
        yield
    finally:
        scheduler.shutdown(wait=False)
        await pool.close()

# ----- FastAPI dependency: transaction-scoped connection per request -----

async def get_db(request: Request) -> AsyncGenerator[AsyncConnection, None]:
    """
    Yields a pooled AsyncConnection wrapped in a transaction:
      - BEGIN … (implicit)
      - your route/repo work
      - COMMIT (or ROLLBACK on exception)
    Reads are safe; COMMIT on a read-only tx is a no-op.
    """
    pool: AsyncConnectionPool = request.app.state.pool
    async with pool.connection() as conn:
        async with conn.transaction():
            yield conn

# Optional: simple health ping
async def ping(pool: AsyncConnectionPool | None = None) -> bool:
    pool = pool or get_pool()
    async with pool.connection() as conn:
        await conn.execute("SELECT 1")
    return True
