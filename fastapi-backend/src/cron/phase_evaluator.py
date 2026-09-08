"""
Nightly Phase Evaluator — Cron Job
====================================
Scheduled at 02:00 UTC daily via APScheduler.
Hooked into FastAPI lifespan in app.py.

Error isolation: one patient failing never crashes the entire run.
"""
from __future__ import annotations

import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from ..repositories.phase_repo import PhaseRepository
from ..services.phase_engine_service import PhaseEngineService
from .erasure_finalizer import run_nightly_erasure_finalization

logger = logging.getLogger(__name__)


async def run_nightly_phase_evaluation() -> None:
    """Evaluate all enrolled patients. Called by scheduler at 02:00 UTC."""
    from datetime import datetime, timezone
    from ..db import get_pool  # lazy import to avoid circular dependency
    from ..repositories.cron_run_history_repo import CronRunHistoryRepository

    pool = get_pool()
    engine = PhaseEngineService()
    started_at = datetime.now(timezone.utc)

    try:
        async with pool.connection() as conn:
            user_ids = await PhaseRepository.get_all_active_patients(conn)

        logger.info("Phase evaluator starting — %d patients to evaluate", len(user_ids))

        success, failed = 0, 0
        for uid in user_ids:
            try:
                # Each patient gets its own connection+transaction so failures are isolated
                async with pool.connection() as conn:
                    async with conn.transaction():
                        result = await engine.evaluate_patient(conn, uid)
                if result:
                    logger.debug(
                        "user=%s phase=%s status=%s score=%s",
                        uid, result.get("phase"), result.get("status"), result.get("score"),
                    )
                success += 1
            except Exception:
                failed += 1
                logger.exception("Phase eval failed for user=%s", uid)

        logger.info(
            "Phase evaluator complete — success=%d failed=%d total=%d",
            success, failed, len(user_ids),
        )

        finished_at = datetime.now(timezone.utc)
        try:
            async with pool.connection() as conn:
                await CronRunHistoryRepository(conn).record_run(
                    "nightly_phase_evaluation", started_at, finished_at,
                    status="failed" if failed > 0 and success == 0 else "success",
                    details={"success": success, "failed": failed, "total": len(user_ids)},
                )
        except Exception:
            logger.exception("Failed to record cron run history for nightly_phase_evaluation")
    except Exception as exc:
        finished_at = datetime.now(timezone.utc)
        try:
            async with pool.connection() as conn:
                await CronRunHistoryRepository(conn).record_run(
                    "nightly_phase_evaluation", started_at, finished_at,
                    status="failed",
                    details={"error": str(exc)},
                )
        except Exception:
            logger.exception("Failed to record cron run history for nightly_phase_evaluation")
        raise


def create_phase_scheduler() -> AsyncIOScheduler:
    """
    Build and return the APScheduler instance.
    Call scheduler.start() in the FastAPI lifespan.
    """
    scheduler = AsyncIOScheduler(timezone="UTC")
    scheduler.add_job(
        run_nightly_phase_evaluation,
        trigger="cron",
        hour=2,
        minute=0,
        id="nightly_phase_evaluation",
        replace_existing=True,
        misfire_grace_time=3600,   # if server was down, run within 1hr of missed window
    )
    scheduler.add_job(
        run_nightly_erasure_finalization,
        trigger="cron",
        hour=3,
        minute=0,
        id="nightly_erasure_finalization",
        replace_existing=True,
        misfire_grace_time=3600,
    )
    return scheduler
