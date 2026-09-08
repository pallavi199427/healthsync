from __future__ import annotations

import redis.asyncio as aioredis

from ..exceptions import RateLimitedError
from ..settings import settings

_redis_client: aioredis.Redis | None = None


def get_redis() -> aioredis.Redis:
    global _redis_client
    if _redis_client is None:
        _redis_client = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
        )
    return _redis_client


async def enforce_rate_limit(key: str, max_attempts: int, window_seconds: int) -> None:
    """
    Sliding-window-ish fixed-window counter: raises RateLimitedError once `key` has been
    hit `max_attempts` times within `window_seconds`. First hit in a window sets the TTL.
    """
    redis = get_redis()
    count = await redis.incr(key)
    if count == 1:
        await redis.expire(key, window_seconds)
    if count > max_attempts:
        raise RateLimitedError(
            "Too many attempts. Please try again later.",
            details={"retry_after_seconds": window_seconds},
        )
