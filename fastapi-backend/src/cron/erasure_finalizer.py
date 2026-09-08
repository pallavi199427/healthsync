"""
DPDP Right to Erasure — finalization job.

Two-step erasure: DELETE /v1/users/{user_id} (see routes/data_erasure.py) sets
users.pending_erasure_at immediately and blocks further export/erasure requests for that
account, but does NOT delete any data yet — that's a grace period, giving a window to
undo an accidental or malicious erasure request before it's irreversible.

This module does the second, irreversible step: once the grace period has elapsed for an
account, permanently delete its S3-stored files (meal photos, lab reports) and then the
users row itself, which cascades across every other user-owned table via the foreign
keys already in place (see migrations/user_id_foreign_keys.sql for the 6 that needed
adding). Runs nightly via the same APScheduler instance as the phase evaluator; can also
be triggered manually for one user via finalize_erasure_for_user() (e.g. an admin
override to skip the wait, or a test/verification run).
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

ERASURE_GRACE_PERIOD_DAYS = 30


def _extract_s3_key(url: str | None) -> str | None:
    """build_s3_url() produces https://{bucket}.s3.{region}.amazonaws.com/{key} —
    extract the key back out so core.s3.delete_object() (which takes a key, not a URL)
    can be used. Returns None for anything that doesn't look like one of our S3 URLs
    (e.g. already-null, or a different storage scheme) so callers can skip it safely."""
    if not url:
        return None
    marker = ".amazonaws.com/"
    if marker not in url:
        return None
    return url.split(marker, 1)[1]


async def _delete_s3_files_for_user(conn, user_id: int) -> tuple[int, int]:
    from ..core.s3 import delete_object

    deleted, failed = 0, 0

    async with conn.cursor() as cur:
        await cur.execute("SELECT image_url FROM nutrition_meals WHERE user_id = %s AND image_url IS NOT NULL", (user_id,))
        meal_urls = [row["image_url"] for row in await cur.fetchall()]

        await cur.execute("SELECT report_url FROM lab_reports WHERE user_id = %s AND report_url IS NOT NULL", (user_id,))
        report_urls = [row["report_url"] for row in await cur.fetchall()]

    for url in meal_urls + report_urls:
        key = _extract_s3_key(url)
        if not key:
            continue
        try:
            delete_object(key)
            deleted += 1
        except Exception:
            logger.exception("Failed to delete S3 object for user=%s key=%s", user_id, key)
            failed += 1

    return deleted, failed


async def finalize_erasure_for_user(user_id: int) -> dict:
    """
    Permanently erases one user: deletes their S3 files, then deletes the users row
    (cascades to every other user-owned table). Does NOT check pending_erasure_at or the
    grace period itself — callers (the nightly job, or an explicit admin override) are
    responsible for deciding *when* this should run; this function just does the
    irreversible part once called. Safe to call on a user_id that doesn't exist (no-op).
    """
    from ..db import get_pool  # lazy import — see audit_log_repo.py for why (circular import)

    pool = get_pool()
    async with pool.connection() as conn:
        s3_deleted, s3_failed = await _delete_s3_files_for_user(conn, user_id)

        async with conn.cursor() as cur:
            await cur.execute("DELETE FROM users WHERE id = %s", (user_id,))
            deleted_user = cur.rowcount > 0

    logger.info(
        "Erasure finalized: user=%s deleted_user_row=%s s3_files_deleted=%d s3_files_failed=%d",
        user_id, deleted_user, s3_deleted, s3_failed,
    )
    return {"user_id": user_id, "deleted": deleted_user, "s3_files_deleted": s3_deleted, "s3_files_failed": s3_failed}


async def run_nightly_erasure_finalization() -> None:
    """Finalize erasure for every account whose grace period has elapsed. Called by the
    scheduler at 03:00 UTC (an hour after the phase evaluator, to avoid overlap)."""
    from datetime import datetime, timezone
    from ..db import get_pool
    from ..repositories.cron_run_history_repo import CronRunHistoryRepository

    pool = get_pool()
    started_at = datetime.now(timezone.utc)

    try:
        async with pool.connection() as conn:
            async with conn.cursor() as cur:
                await cur.execute(
                    """
                    SELECT id FROM users
                    WHERE pending_erasure_at IS NOT NULL
                    AND pending_erasure_at <= NOW() - (%s || ' days')::interval
                    """,
                    (ERASURE_GRACE_PERIOD_DAYS,),
                )
                user_ids = [row["id"] for row in await cur.fetchall()]

        success, failed = 0, 0
        if not user_ids:
            logger.info("Erasure finalizer: no accounts past grace period")
        else:
            logger.info("Erasure finalizer starting — %d account(s) past grace period", len(user_ids))
            for uid in user_ids:
                try:
                    await finalize_erasure_for_user(uid)
                    success += 1
                except Exception:
                    failed += 1
                    logger.exception("Erasure finalization failed for user=%s", uid)

        finished_at = datetime.now(timezone.utc)
        try:
            async with pool.connection() as conn:
                await CronRunHistoryRepository(conn).record_run(
                    "nightly_erasure_finalization", started_at, finished_at,
                    status="failed" if failed > 0 and success == 0 else "success",
                    details={"success": success, "failed": failed, "total": len(user_ids)},
                )
        except Exception:
            logger.exception("Failed to record cron run history for nightly_erasure_finalization")
    except Exception as exc:
        finished_at = datetime.now(timezone.utc)
        try:
            async with pool.connection() as conn:
                await CronRunHistoryRepository(conn).record_run(
                    "nightly_erasure_finalization", started_at, finished_at,
                    status="failed",
                    details={"error": str(exc)},
                )
        except Exception:
            logger.exception("Failed to record cron run history for nightly_erasure_finalization")
        raise
