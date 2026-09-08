"""
Repository for exclusion criteria and user eligibility operations.
Handles database operations for managing program eligibility rules and user status.
"""
from __future__ import annotations

from datetime import datetime
from typing import Dict, List, Any, Optional

from .base import BaseRepository


class ExclusionCriteriaRepository(BaseRepository):
    """Repository for exclusion criteria and user eligibility management."""

    # ── Exclusion Criteria ──────────────────────────────────────────────────────

    async def get_exclusion_criteria(
        self,
        category_key: Optional[str] = None,
        is_active: bool = True
    ) -> List[Dict[str, Any]]:
        """
        Get all exclusion criteria, optionally filtered by category.

        Args:
            category_key: Optional filter by category (e.g., 'absolute_exclusion')
            is_active: Only return active criteria

        Returns:
            List of exclusion criteria dicts with category info
        """
        query = """
            SELECT
                ec.id,
                ec.category_id,
                cc.category_key,
                cc.category_name,
                cc.display_order as category_order,
                ec.criteria_key,
                ec.criteria_name,
                ec.description,
                ec.severity,
                ec.display_order,
                ec.is_active,
                ec.created_at,
                ec.updated_at
            FROM exclusion_criteria ec
            JOIN exclusion_criteria_categories cc ON ec.category_id = cc.id
            WHERE 1=1
        """

        params = []

        if is_active:
            query += " AND ec.is_active = TRUE AND cc.is_active = TRUE"

        if category_key:
            query += " AND cc.category_key = %s"
            params.append(category_key)

        query += " ORDER BY cc.display_order, ec.display_order"

        async with self.conn.cursor() as cur:
            await cur.execute(query, params)
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def get_categories(
        self,
        is_active: bool = True
    ) -> List[Dict[str, Any]]:
        """
        Get all exclusion criteria categories.

        Args:
            is_active: Only return active categories

        Returns:
            List of category dicts
        """
        query = """
            SELECT
                id, category_key, category_name, description,
                display_order, is_active, created_at, updated_at
            FROM exclusion_criteria_categories
        """

        if is_active:
            query += " WHERE is_active = TRUE"

        query += " ORDER BY display_order"

        async with self.conn.cursor() as cur:
            await cur.execute(query)
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    # ── User Exclusion Status ──────────────────────────────────────────────────

    async def add_user_exclusion(
        self,
        user_id: int,
        exclusion_criteria_id: int,
        user_plan_id: Optional[int] = None,
        identified_from: str = "manual_entry",
        questionnaire_response_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Record an exclusion criteria as applying to a user.

        Args:
            user_id: The user ID
            exclusion_criteria_id: The exclusion criteria ID
            user_plan_id: Optional user plan ID
            identified_from: How it was identified ('questionnaire', 'medical_consultation', 'manual_entry')
            questionnaire_response_id: Optional reference to questionnaire response

        Returns:
            The created exclusion status dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO user_exclusion_status
                    (user_id, user_plan_id, exclusion_criteria_id, identified_from, questionnaire_response_id)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (user_id, user_plan_id, exclusion_criteria_id) DO UPDATE
                SET identified_from = EXCLUDED.identified_from,
                    questionnaire_response_id = EXCLUDED.questionnaire_response_id,
                    updated_at = NOW()
                RETURNING id, user_id, user_plan_id, exclusion_criteria_id, identified_from,
                          questionnaire_response_id, status, reviewed_by, reviewed_at,
                          review_notes, is_eligible, exception_reason, created_at, updated_at
                """,
                (user_id, user_plan_id, exclusion_criteria_id, identified_from, questionnaire_response_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_user_exclusions(
        self,
        user_id: int,
        user_plan_id: Optional[int] = None
    ) -> List[Dict[str, Any]]:
        """
        Get all exclusion criteria for a user.

        Args:
            user_id: The user ID
            user_plan_id: Optional filter by specific plan

        Returns:
            List of exclusion status with criteria details
        """
        query = """
            SELECT
                ues.id,
                ues.user_id,
                ues.user_plan_id,
                ues.exclusion_criteria_id,
                ec.criteria_key,
                ec.criteria_name,
                ec.severity,
                cc.category_key,
                cc.category_name,
                ues.identified_from,
                ues.status,
                ues.reviewed_by,
                ues.reviewed_at,
                ues.review_notes,
                ues.is_eligible,
                ues.exception_reason,
                ues.created_at,
                ues.updated_at
            FROM user_exclusion_status ues
            JOIN exclusion_criteria ec ON ues.exclusion_criteria_id = ec.id
            JOIN exclusion_criteria_categories cc ON ec.category_id = cc.id
            WHERE ues.user_id = %s
        """

        params = [user_id]

        if user_plan_id:
            query += " AND ues.user_plan_id = %s"
            params.append(user_plan_id)

        query += " ORDER BY cc.display_order, ec.display_order"

        async with self.conn.cursor() as cur:
            await cur.execute(query, params)
            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def review_exclusion(
        self,
        exclusion_status_id: int,
        user_id: int,
        reviewed_by: str,
        is_eligible: bool,
        review_notes: Optional[str] = None,
        exception_reason: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Review and make eligibility decision on an exclusion status.

        Args:
            exclusion_status_id: The user exclusion status ID
            user_id: The user ID (for verification)
            reviewed_by: Who is reviewing (name or ID)
            is_eligible: Whether user is eligible despite this exclusion
            review_notes: Optional review notes
            exception_reason: Reason if approving despite criteria

        Returns:
            The updated exclusion status dict
        """
        status = "approved_with_exception" if is_eligible else "rejected"

        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE user_exclusion_status
                SET status = %s,
                    reviewed_by = %s,
                    reviewed_at = NOW(),
                    review_notes = %s,
                    is_eligible = %s,
                    exception_reason = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s
                RETURNING id, user_id, user_plan_id, exclusion_criteria_id, identified_from,
                          questionnaire_response_id, status, reviewed_by, reviewed_at,
                          review_notes, is_eligible, exception_reason, created_at, updated_at
                """,
                (status, reviewed_by, review_notes, is_eligible, exception_reason, exclusion_status_id, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    # ── User Eligibility Summary ────────────────────────────────────────────────

    async def update_eligibility_summary(
        self,
        user_id: int,
        user_plan_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Update the user eligibility summary based on their exclusions.
        Recalculates based on current exclusion status.

        Args:
            user_id: The user ID
            user_plan_id: Optional specific plan ID

        Returns:
            The updated eligibility summary dict
        """
        async with self.conn.transaction():
            async with self.conn.cursor() as cur:
                # Get exclusion stats
                await cur.execute(
                    """
                    SELECT
                        COUNT(*) as total_exclusions,
                        COUNT(CASE WHEN ec.severity = 'critical' THEN 1 END) as critical_count,
                        COUNT(CASE WHEN ec.severity = 'high' THEN 1 END) as high_count,
                        COUNT(CASE WHEN ues.is_eligible = FALSE THEN 1 END) as rejected_count
                    FROM user_exclusion_status ues
                    JOIN exclusion_criteria ec ON ues.exclusion_criteria_id = ec.id
                    WHERE ues.user_id = %s
                    """,
                    (user_id,)
                )
                stats = await cur.fetchone()

                total_exclusions = stats['total_exclusions'] or 0
                critical = stats['critical_count'] or 0
                high = stats['high_count'] or 0
                rejected = stats['rejected_count'] or 0

                # Determine overall status
                if rejected > 0:
                    is_eligible = False
                    status = "ineligible"
                elif total_exclusions > 0:
                    is_eligible = None  # Pending decision
                    status = "pending"
                else:
                    is_eligible = True
                    status = "eligible"

                # Insert or update summary
                await cur.execute(
                    """
                    INSERT INTO user_eligibility_summary
                        (user_id, user_plan_id, is_eligible, eligibility_status,
                         total_exclusion_criteria_found, critical_exclusions, high_severity_exclusions)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (user_id) DO UPDATE
                    SET user_plan_id = EXCLUDED.user_plan_id,
                        is_eligible = EXCLUDED.is_eligible,
                        eligibility_status = EXCLUDED.eligibility_status,
                        total_exclusion_criteria_found = EXCLUDED.total_exclusion_criteria_found,
                        critical_exclusions = EXCLUDED.critical_exclusions,
                        high_severity_exclusions = EXCLUDED.high_severity_exclusions,
                        updated_at = NOW()
                    RETURNING id, user_id, user_plan_id, is_eligible, eligibility_status,
                              total_exclusion_criteria_found, critical_exclusions,
                              high_severity_exclusions, decided_by, decided_at, decision_notes,
                              created_at, updated_at
                    """,
                    (user_id, user_plan_id, is_eligible, status, total_exclusions, critical, high)
                )
                row = await cur.fetchone()
                return dict(row) if row else None

    async def get_eligibility_summary(
        self,
        user_id: int
    ) -> Optional[Dict[str, Any]]:
        """
        Get the eligibility summary for a user.

        Args:
            user_id: The user ID

        Returns:
            Eligibility summary dict or None if not found
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, user_plan_id, is_eligible, eligibility_status,
                    total_exclusion_criteria_found, critical_exclusions, high_severity_exclusions,
                    decided_by, decided_at, decision_notes, created_at, updated_at
                FROM user_eligibility_summary
                WHERE user_id = %s
                """,
                (user_id,)
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def set_eligibility_decision(
        self,
        user_id: int,
        is_eligible: bool,
        decided_by: str,
        decision_notes: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Set final eligibility decision for a user.

        Args:
            user_id: The user ID
            is_eligible: Final eligibility decision
            decided_by: Who made the decision
            decision_notes: Optional notes on decision

        Returns:
            The updated eligibility summary dict
        """
        status = "eligible" if is_eligible else "ineligible"

        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE user_eligibility_summary
                SET is_eligible = %s,
                    eligibility_status = %s,
                    decided_by = %s,
                    decided_at = NOW(),
                    decision_notes = %s,
                    updated_at = NOW()
                WHERE user_id = %s
                RETURNING id, user_id, user_plan_id, is_eligible, eligibility_status,
                          total_exclusion_criteria_found, critical_exclusions,
                          high_severity_exclusions, decided_by, decided_at, decision_notes,
                          created_at, updated_at
                """,
                (is_eligible, status, decided_by, decision_notes, user_id)
            )
            row = await cur.fetchone()
            return dict(row) if row else None
