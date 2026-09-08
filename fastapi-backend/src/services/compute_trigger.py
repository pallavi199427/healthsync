# server/src/services/compute_trigger.py
from __future__ import annotations

import asyncio
import logging
import time
from typing import Iterable, Set, Dict, Any

logger = logging.getLogger(__name__)


# A protocol is more flexible than an ABC for type hinting here.
# It allows any object with a matching method signature.
class ComputeRunnerProto:
    async def run_for_days(self, user_id: str, days_yyyymmdd: list[int], now: int | None = None) -> Dict[str, int]:
        ...


async def trigger_compute(
    user_id: str,
    days: Iterable[int],
    mode: str,
    await_ms: int,
    runner: ComputeRunnerProto,
) -> Dict[str, Any]:
    """
    Kick off compute according to mode:
      - "none":           do nothing
      - "async":          fire-and-forget (background task)
      - "local_blocking": compute inline; if await_ms>0, we respect a timeout
    Returns metadata about what happened (useful for observability).
    """
    day_set = set(int(d) for d in days)
    if not day_set:
        return {"mode": mode, "started": False, "days": [], "duration_ms": 0}

    # Using sorted list for deterministic runs in compute engine
    day_list = sorted(list(day_set))
    t0 = time.perf_counter()

    if mode == "none":
        return {"mode": "none", "started": False, "days": day_list, "duration_ms": 0}

    if mode == "async":
        # Background task (lives within current event loop)
        async def _bg():
            try:
                await runner.run_for_days(user_id, day_list)
            except Exception:
                logger.exception("Background compute failed for user=%s days=%s", user_id, day_list)
        asyncio.create_task(_bg())
        return {"mode": "async", "started": True, "days": day_list, "duration_ms": int((time.perf_counter()-t0)*1000)}

    # local_blocking
    try:
        now = int(time.time())
        if await_ms and await_ms > 0:
            res = await asyncio.wait_for(runner.run_for_days(user_id, day_list, now), timeout=await_ms/1000.0)
        else:
            res = await runner.run_for_days(user_id, day_list, now)
    except asyncio.TimeoutError:
        return {"mode": "local_blocking", "started": True, "timed_out": True,
                "days": day_list, "duration_ms": await_ms}
    
    # Corrected: Added missing multiplication operator
    duration = int((time.perf_counter() - t0) * 1000)
    
    # Combine the result from the runner with the metadata
    response_data = {
        "mode": "local_blocking",
        "started": True,
        "days": day_list,
        "duration_ms": duration,
    }
    if res:
        response_data.update(res)

    return response_data
