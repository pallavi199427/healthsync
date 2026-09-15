"""
Account erasure — DPDP Right to Erasure.

Two-step, soft-delete-with-grace-period design (not immediate hard delete): requesting
erasure flags the account with a timestamp rather than deleting anything immediately.
Permanent deletion happens later, once ERASURE_GRACE_PERIOD_DAYS has elapsed, via
cron/erasure_finalizer.py's nightly job (or the finalize-now endpoint below, for an admin
override — e.g. an urgent legal request, or clearing test data).

Deliberately staff-only (require_program_admin, the highest-privilege role) — this is a
destructive, eventually-irreversible action and matches how account creation/deletion
decisions are made everywhere else in this staff-operated app today, unlike the data
export endpoint which also supports self-service. Real patient authentication now
exists (see get_actor in deps.py, used by data_export.py/bootstrap.py) — a future
mobile app's "delete my account" button could reuse that pattern (get_actor +
patient-vs-target-id check) here, but wiring up self-service erasure is a deliberate
product decision (is a lighter confirmation flow appropriate for something
irreversible?), not just a mechanical auth swap, so it's left for whoever adds that
feature rather than done speculatively now.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from psycopg import AsyncConnection

from ..constants import api_path
from ..cron.erasure_finalizer import finalize_erasure_for_user, ERASURE_GRACE_PERIOD_DAYS
from ..db import get_db
from ..exceptions import ConflictError, NotFoundError
from ..repositories import AuditLogRepository
from .deps import require_program_admin, format_staff_actor, get_audit_log_repo

router = APIRouter(prefix=api_path("users"), tags=["data-erasure"])


@router.delete("/{user_id}")
async def request_erasure(
    user_id: int,
    conn: AsyncConnection = Depends(get_db),
    token_data: dict = Depends(require_program_admin),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Flags an account for erasure. Does not delete anything yet — see module
    docstring for the grace-period design."""
    actor = format_staff_actor(token_data)

    async with conn.cursor() as cur:
        await cur.execute("SELECT pending_erasure_at FROM users WHERE id = %s", (user_id,))
        row = await cur.fetchone()

        if row is None:
            raise NotFoundError("User not found")
        if row["pending_erasure_at"] is not None:
            raise ConflictError(
                "Account is already pending erasure",
                details={"pending_erasure_at": row["pending_erasure_at"].isoformat()},
            )

        now = datetime.now(timezone.utc)
        await cur.execute(
            "UPDATE users SET pending_erasure_at = %s, erasure_requested_by = %s WHERE id = %s",
            (now, actor, user_id),
        )

    await audit_repo.record(
        actor=actor, action="erasure.requested", resource_type="user", resource_id=user_id,
    )

    return {
        "user_id": user_id,
        "pendingErasureAt": now.isoformat(),
        "gracePeriodDays": ERASURE_GRACE_PERIOD_DAYS,
        "message": (
            f"Account flagged for erasure. Data will be permanently deleted after "
            f"{ERASURE_GRACE_PERIOD_DAYS} days unless the request is cancelled."
        ),
    }


@router.post("/{user_id}/cancel-erasure")
async def cancel_erasure(
    user_id: int,
    conn: AsyncConnection = Depends(get_db),
    token_data: dict = Depends(require_program_admin),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """Cancels a pending erasure request within the grace period."""
    actor = format_staff_actor(token_data)

    async with conn.cursor() as cur:
        await cur.execute("SELECT pending_erasure_at FROM users WHERE id = %s", (user_id,))
        row = await cur.fetchone()

        if row is None:
            raise NotFoundError("User not found")
        if row["pending_erasure_at"] is None:
            raise ConflictError("Account is not pending erasure")

        await cur.execute(
            "UPDATE users SET pending_erasure_at = NULL, erasure_requested_by = NULL WHERE id = %s",
            (user_id,),
        )

    await audit_repo.record(
        actor=actor, action="erasure.cancelled", resource_type="user", resource_id=user_id,
    )

    return {"user_id": user_id, "message": "Erasure request cancelled."}


@router.post("/{user_id}/finalize-erasure")
async def finalize_erasure_now(
    user_id: int,
    conn: AsyncConnection = Depends(get_db),
    token_data: dict = Depends(require_program_admin),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
):
    """
    Admin override: permanently erases an account immediately, without waiting for the
    grace period. Requires the account to already be flagged via DELETE /{user_id} first
    — this is a deliberate two-step confirmation (flag, then finalize), not a shortcut
    around the grace period being requested at all.
    """
    actor = format_staff_actor(token_data)

    async with conn.cursor() as cur:
        await cur.execute("SELECT pending_erasure_at FROM users WHERE id = %s", (user_id,))
        row = await cur.fetchone()

        if row is None:
            raise NotFoundError("User not found")
        if row["pending_erasure_at"] is None:
            raise ConflictError(
                "Account must be flagged for erasure first (DELETE /users/{user_id}) "
                "before it can be finalized"
            )

    await audit_repo.record(
        actor=actor, action="erasure.finalized_early", resource_type="user", resource_id=user_id,
    )

    result = await finalize_erasure_for_user(user_id)
    return result
