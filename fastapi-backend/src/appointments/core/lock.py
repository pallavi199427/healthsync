from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator

import redis.asyncio as aioredis

from ..config import config
from ...exceptions import LockAcquisitionError

logger = logging.getLogger(__name__)

_redis_client: aioredis.Redis | None = None


def get_redis() -> aioredis.Redis:
    global _redis_client
    if _redis_client is None:
        _redis_client = aioredis.from_url(
            config.redis_url,
            encoding="utf-8",
            decode_responses=True,
        )
    return _redis_client


async def close_redis() -> None:
    global _redis_client
    if _redis_client:
        await _redis_client.aclose()
        _redis_client = None


@asynccontextmanager
async def booking_lock(calendar_id: str, date: str, start_time: str) -> AsyncGenerator[None, None]:
    """
    Distributed lock per calendar+date+slot — prevents double-booking race conditions.
    Scoped to a specific slot so concurrent bookings on different slots are allowed.
    TTL auto-releases the lock if the service crashes mid-request.
    """
    key = f"lock:booking:{calendar_id}:{date}:{start_time}"
    redis = get_redis()

    acquired = await redis.set(key, "1", nx=True, ex=config.booking_lock_ttl)
    if not acquired:
        raise LockAcquisitionError(
            "Another booking is being processed for this slot. "
            "Please try again in a moment.",
            details={"calendar_id": calendar_id, "date": date, "start_time": start_time},
        )

    logger.debug("Booking lock acquired: %s", key)
    try:
        yield
    finally:
        await redis.delete(key)
        logger.debug("Booking lock released: %s", key)
