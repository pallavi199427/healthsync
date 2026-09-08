"""
Caching utilities for expensive computations.

Uses in-memory TTL cache to store computed metrics for a short period,
reducing database load and computation time for frequently accessed data.
"""
import hashlib
import json
import logging
from typing import Any, Callable, Optional
from functools import wraps
from cachetools import TTLCache
from datetime import datetime

logger = logging.getLogger(__name__)

# Global cache instances
# TTL = 300 seconds (5 minutes) - balance between freshness and performance
# maxsize = 1000 entries - reasonable memory usage (~50-100MB depending on data)
glucose_metrics_cache = TTLCache(maxsize=1000, ttl=300)
agp_cache = TTLCache(maxsize=1000, ttl=300)
progress_cache = TTLCache(maxsize=200, ttl=300)


def make_cache_key(*args, **kwargs) -> str:
    """
    Generate a stable cache key from function arguments.

    Args:
        *args: Positional arguments
        **kwargs: Keyword arguments

    Returns:
        str: SHA256 hash of the serialized arguments
    """
    # Sort kwargs for consistent key generation
    sorted_kwargs = sorted(kwargs.items())

    # Create a string representation
    key_data = {
        'args': args,
        'kwargs': sorted_kwargs
    }

    # Serialize to JSON and hash
    key_str = json.dumps(key_data, sort_keys=True, default=str)
    return hashlib.sha256(key_str.encode()).hexdigest()




def clear_user_cache(user_id: str):
    """
    Clear all cached data for a specific user.

    Call this when new data is uploaded for a user to ensure fresh calculations.

    Args:
        user_id: User ID to clear cache for
    """
    # Find and remove all entries with this user_id
    keys_to_remove = []

    for cache in [glucose_metrics_cache, agp_cache, progress_cache]:
        for key in list(cache.keys()):
            # Cache keys contain user_id, we can check if it's in the key
            if user_id in str(key):
                keys_to_remove.append((cache, key))

    for cache, key in keys_to_remove:
        try:
            del cache[key]
        except KeyError:
            pass

    if keys_to_remove:
        logger.debug(f"Cleared {len(keys_to_remove)} cache entries for user {user_id}")


def get_cache_stats() -> dict:
    """
    Get statistics about cache usage.

    Returns:
        dict: Cache statistics including size, hits, etc.
    """
    return {
        'glucose_metrics': {
            'size': len(glucose_metrics_cache),
            'maxsize': glucose_metrics_cache.maxsize,
            'ttl': glucose_metrics_cache.ttl,
        },
        'agp': {
            'size': len(agp_cache),
            'maxsize': agp_cache.maxsize,
            'ttl': agp_cache.ttl,
        },
        'timestamp': datetime.now().isoformat()
    }
