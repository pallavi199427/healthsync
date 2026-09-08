"""
Journey milestones repository - database access layer for user journey progress.
"""
from typing import Optional, List
from psycopg import AsyncConnection
import json


class JourneyRepository:
    """Handle all journey milestone database operations."""

    @staticmethod
    async def get_user_journey(conn: AsyncConnection, user_id: int) -> List[dict]:
        """Get all milestones for a user, ordered by sort_order."""
        async with conn.cursor() as cur:
            await cur.execute("""
                SELECT
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
                FROM journey_milestones
                WHERE user_id = %s
                ORDER BY sort_order ASC
            """, (user_id,))
            return await cur.fetchall() or []

    @staticmethod
    async def get_journey_for_users(conn: AsyncConnection, user_ids: List[int]) -> dict[int, List[dict]]:
        """
        Batch version of get_user_journey — fetches milestones for many users in ONE
        query instead of one query per user. Returns {user_id: [milestone, ...]}, with
        every requested user_id present as a key (empty list if they have no milestones).
        """
        if not user_ids:
            return {}

        async with conn.cursor() as cur:
            await cur.execute("""
                SELECT
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
                FROM journey_milestones
                WHERE user_id = ANY(%s)
                ORDER BY user_id, sort_order ASC
            """, (user_ids,))
            rows = await cur.fetchall() or []

        result: dict[int, List[dict]] = {uid: [] for uid in user_ids}
        for row in rows:
            result[row["user_id"]].append(row)
        return result

    @staticmethod
    async def get_milestone_by_key(
        conn: AsyncConnection, user_id: int, milestone_key: str
    ) -> Optional[dict]:
        """Get a specific milestone by key for a user."""
        async with conn.cursor() as cur:
            await cur.execute("""
                SELECT
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
                FROM journey_milestones
                WHERE user_id = %s AND milestone_key = %s
            """, (user_id, milestone_key))
            return await cur.fetchone()

    @staticmethod
    async def update_milestone_status(
        conn: AsyncConnection,
        user_id: int,
        milestone_key: str,
        status: str,
        meta: Optional[dict] = None,
        updated_by: str = "system",
        audit_reason: Optional[str] = None,
    ) -> Optional[dict]:
        """
        Update a milestone's status and optionally its metadata.
        Returns the updated milestone.
        """
        update_fields = [
            "status = %s",
            "updated_by = %s",
            "audit_reason = %s",
            "updated_at = NOW()",
        ]
        params = [status, updated_by, audit_reason]

        if meta is not None:
            update_fields.append("meta = %s::jsonb")
            params.append(json.dumps(meta))

        if status in ("IN_PROGRESS", "ACTION_REQUIRED"):
            update_fields.append("action_taken_at = NOW()")

        if status == "COMPLETED":
            update_fields.append("completed_at = NOW()")

        params.extend([user_id, milestone_key])

        async with conn.cursor() as cur:
            await cur.execute(f"""
                UPDATE journey_milestones
                SET {', '.join(update_fields)}
                WHERE user_id = %s AND milestone_key = %s
                RETURNING
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
            """, params)
            return await cur.fetchone()

    @staticmethod
    async def unlock_milestone(
        conn: AsyncConnection,
        user_id: int,
        milestone_key: str,
        updated_by: str = "system",
        audit_reason: Optional[str] = None,
    ) -> Optional[dict]:
        """
        Unlock a milestone by changing status from LOCKED to ACTION_REQUIRED.
        Returns the updated milestone.
        """
        async with conn.cursor() as cur:
            await cur.execute("""
                UPDATE journey_milestones
                SET status = 'ACTION_REQUIRED',
                    unlocked_at = NOW(),
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE user_id = %s AND milestone_key = %s AND status = 'LOCKED'
                RETURNING
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
            """, (updated_by, audit_reason, user_id, milestone_key))
            return await cur.fetchone()

    @staticmethod
    async def complete_milestone(
        conn: AsyncConnection,
        user_id: int,
        milestone_key: str,
        updated_by: str = "system",
        audit_reason: Optional[str] = None,
    ) -> Optional[dict]:
        """
        Mark a milestone as COMPLETED.
        Returns the updated milestone.
        """
        async with conn.cursor() as cur:
            await cur.execute("""
                UPDATE journey_milestones
                SET status = 'COMPLETED',
                    completed_at = NOW(),
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE user_id = %s AND milestone_key = %s
                RETURNING
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
            """, (updated_by, audit_reason, user_id, milestone_key))
            return await cur.fetchone()

    @staticmethod
    async def get_current_milestone(
        conn: AsyncConnection, user_id: int
    ) -> Optional[dict]:
        """
        Get the first non-completed milestone (current/active milestone).
        Milestones ordered by sort_order.
        """
        async with conn.cursor() as cur:
            await cur.execute("""
                SELECT
                    id, user_id, user_plan_id, milestone_key, title, description,
                    kind, sort_order, phase, status, meta, unlocked_at, action_taken_at,
                    completed_at, updated_by, audit_reason, created_at, updated_at
                FROM journey_milestones
                WHERE user_id = %s AND status != 'COMPLETED'
                ORDER BY sort_order ASC
                LIMIT 1
            """, (user_id,))
            return await cur.fetchone()

    @staticmethod
    async def merge_milestone_meta(
        conn: AsyncConnection,
        user_id: int,
        milestone_key: str,
        partial_meta: dict,
        updated_by: str = "system",
        audit_reason: Optional[str] = None,
    ) -> None:
        """Deep-merge partial_meta into the existing meta JSONB without overwriting other keys."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE journey_milestones
                SET meta = meta || %s::jsonb,
                    updated_by = %s,
                    audit_reason = %s,
                    updated_at = NOW()
                WHERE user_id = %s AND milestone_key = %s
                """,
                (json.dumps(partial_meta), updated_by, audit_reason, user_id, milestone_key),
            )

    @staticmethod
    async def get_active_plan_id(conn: AsyncConnection, user_id: int) -> Optional[int]:
        """Return the id of the user's currently active user_plan, or None."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id FROM user_plans
                WHERE user_id = %s AND status = 'active'
                ORDER BY started_at DESC
                LIMIT 1
                """,
                (user_id,),
            )
            row = await cur.fetchone()
            return row["id"] if row else None

    @staticmethod
    async def get_active_plan_meta(conn: AsyncConnection, user_id: int) -> Optional[dict]:
        """Return plan name/price/features/expiry for the user's active plan."""
        async with conn.cursor() as cur:
            await cur.execute(
                """
                SELECT p.name, p.price_inr, p.features, up.id AS user_plan_id,
                       up.status, up.expires_at
                FROM user_plans up
                JOIN plans p ON p.id = up.plan_id
                WHERE up.user_id = %s AND up.status = 'active'
                ORDER BY up.started_at DESC
                LIMIT 1
                """,
                (user_id,),
            )
            return await cur.fetchone()

    @staticmethod
    async def get_milestone_progress(conn: AsyncConnection, user_id: int) -> dict:
        """
        Get summary of user's journey progress: completed count, total count, percentage.
        """
        async with conn.cursor() as cur:
            await cur.execute("""
                SELECT
                    COUNT(*) as total,
                    COUNT(CASE WHEN status = 'COMPLETED' THEN 1 END) as completed
                FROM journey_milestones
                WHERE user_id = %s
            """, (user_id,))
            result = await cur.fetchone() or {"total": 0, "completed": 0}

        total = result.get("total", 0)
        completed = result.get("completed", 0)
        percentage = (completed / total * 100) if total > 0 else 0

        return {
            "total": total,
            "completed": completed,
            "percentage": round(percentage, 2),
        }
