"""
Repository for body metrics operations.
Handles database operations for tracking body measurements including weight, height,
circumferences, BMI, and body fat percentage.
"""
from __future__ import annotations

from typing import Dict, List, Any, Optional

from .base import BaseRepository


class BodyMetricsRepository(BaseRepository):
    """Repository for body metrics data operations."""

    @staticmethod
    def _serialize_date(row_dict: Dict[str, Any]) -> Dict[str, Any]:
        """Convert date objects to ISO strings for JSON serialization."""
        if row_dict and row_dict.get('measured_date'):
            row_dict['measured_date'] = row_dict['measured_date'].isoformat()
        return row_dict

    async def create_body_metric(
        self,
        user_id: int,
        measured_date: str,
        weight: Optional[float] = None,
        height: Optional[float] = None,
        neck_circumference: Optional[float] = None,
        waist_circumference: Optional[float] = None,
        hip_circumference: Optional[float] = None,
        bmi: Optional[float] = None,
        body_fat_percentage: Optional[float] = None,
        vfa_cm2: Optional[float] = None,
        vfa_risk_category: Optional[str] = None,
        vfa_formula_used: Optional[str] = None,
        gender: Optional[str] = None,
        age: Optional[int] = None,
        notes: Optional[str] = None,
        recorded_by: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Create a new body metric entry.

        Args:
            user_id: The user ID
            measured_date: Date of measurement (YYYY-MM-DD)
            weight: Weight in kg (optional)
            height: Height in cm (optional)
            neck_circumference: Neck circumference in cm (optional)
            waist_circumference: Waist circumference in cm (optional)
            hip_circumference: Hip circumference in cm (optional for males, required for females)
            gender: 'male' or 'female' (optional)
            age: Age in years (optional, needed for VFA calculation)
            notes: Additional notes (optional)
            recorded_by: Who recorded this measurement (optional)

        Returns:
            The created body metric dict
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO body_metrics
                    (user_id, measured_date, weight, height, neck_circumference,
                     waist_circumference, hip_circumference, bmi, body_fat_percentage,
                     vfa_cm2, vfa_risk_category, vfa_formula_used,
                     gender, age, notes, recorded_by, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())
                RETURNING id, user_id, measured_date, weight, height, neck_circumference,
                          waist_circumference, hip_circumference, bmi, body_fat_percentage,
                          vfa_cm2, vfa_risk_category, vfa_formula_used,
                          gender, age, notes, recorded_by, created_at, updated_at
                """,
                (
                    user_id,
                    measured_date,
                    weight,
                    height,
                    neck_circumference,
                    waist_circumference,
                    hip_circumference,
                    bmi,
                    body_fat_percentage,
                    vfa_cm2,
                    vfa_risk_category,
                    vfa_formula_used,
                    gender,
                    age,
                    notes,
                    recorded_by
                )
            )
            row = await cur.fetchone()
            if row:
                return self._serialize_date(dict(row))
            return None

    async def get_body_metrics(
        self,
        user_id: int,
        limit: int = 50
    ) -> List[Dict[str, Any]]:
        """
        Get body metrics history for a user.

        Args:
            user_id: The user ID
            limit: Maximum number of records to return (default 50)

        Returns:
            List of body metric dicts ordered by measured_date DESC
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, measured_date, weight, height, neck_circumference,
                    waist_circumference, hip_circumference, bmi, body_fat_percentage,
                    vfa_cm2, vfa_risk_category, vfa_formula_used,
                    gender, age, notes, recorded_by, created_at, updated_at
                FROM body_metrics
                WHERE user_id = %s
                ORDER BY measured_date DESC
                LIMIT %s
                """,
                (user_id, limit)
            )
            rows = await cur.fetchall()
            # Convert date objects to strings for JSON serialization
            result = []
            for row in rows:
                row_dict = dict(row)
                if row_dict.get('measured_date'):
                    row_dict['measured_date'] = row_dict['measured_date'].isoformat()
                result.append(row_dict)
            return result

    async def get_body_metric_by_id(
        self,
        metric_id: int,
        user_id: int
    ) -> Optional[Dict[str, Any]]:
        """
        Get a specific body metric by ID.

        Args:
            metric_id: The metric record ID
            user_id: The user ID (for verification)

        Returns:
            Body metric dict or None if not found
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, measured_date, weight, height, neck_circumference,
                    waist_circumference, hip_circumference, bmi, body_fat_percentage,
                    vfa_cm2, vfa_risk_category, vfa_formula_used,
                    gender, age, notes, recorded_by, created_at, updated_at
                FROM body_metrics
                WHERE id = %s AND user_id = %s
                """,
                (metric_id, user_id)
            )
            row = await cur.fetchone()
            if row:
                return self._serialize_date(dict(row))
            return None

    async def update_body_metric(
        self,
        metric_id: int,
        user_id: int,
        weight: Optional[float] = None,
        height: Optional[float] = None,
        neck_circumference: Optional[float] = None,
        waist_circumference: Optional[float] = None,
        hip_circumference: Optional[float] = None,
        bmi: Optional[float] = None,
        body_fat_percentage: Optional[float] = None,
        vfa_cm2: Optional[float] = None,
        vfa_risk_category: Optional[str] = None,
        vfa_formula_used: Optional[str] = None,
        gender: Optional[str] = None,
        age: Optional[int] = None,
        notes: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Update an existing body metric entry.

        Args:
            metric_id: The metric record ID
            user_id: The user ID (for verification)
            weight: Updated weight in kg (optional)
            height: Updated height in cm (optional)
            neck_circumference: Updated neck circumference in cm (optional)
            waist_circumference: Updated waist circumference in cm (optional)
            hip_circumference: Updated hip circumference in cm (optional)
            gender: Updated gender (optional)
            age: Updated age in years (optional)
            notes: Updated notes (optional)

        Returns:
            The updated body metric dict or None if not found
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE body_metrics
                SET weight = %s,
                    height = %s,
                    neck_circumference = %s,
                    waist_circumference = %s,
                    hip_circumference = %s,
                    bmi = %s,
                    body_fat_percentage = %s,
                    vfa_cm2 = %s,
                    vfa_risk_category = %s,
                    vfa_formula_used = %s,
                    gender = %s,
                    age = %s,
                    notes = %s,
                    updated_at = NOW()
                WHERE id = %s AND user_id = %s
                RETURNING id, user_id, measured_date, weight, height, neck_circumference,
                          waist_circumference, hip_circumference, bmi, body_fat_percentage,
                          vfa_cm2, vfa_risk_category, vfa_formula_used,
                          gender, age, notes, recorded_by, created_at, updated_at
                """,
                (
                    weight,
                    height,
                    neck_circumference,
                    waist_circumference,
                    hip_circumference,
                    bmi,
                    body_fat_percentage,
                    vfa_cm2,
                    vfa_risk_category,
                    vfa_formula_used,
                    gender,
                    age,
                    notes,
                    metric_id,
                    user_id
                )
            )
            row = await cur.fetchone()
            if row:
                return self._serialize_date(dict(row))
            return None

    async def delete_body_metric(
        self,
        metric_id: int,
        user_id: int
    ) -> bool:
        """
        Delete a body metric entry.

        Args:
            metric_id: The metric record ID
            user_id: The user ID (for verification)

        Returns:
            True if deleted, False otherwise
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                DELETE FROM body_metrics
                WHERE id = %s AND user_id = %s
                """,
                (metric_id, user_id)
            )
            return cur.rowcount > 0

    async def get_latest_body_metric(
        self,
        user_id: int
    ) -> Optional[Dict[str, Any]]:
        """
        Get the most recent body metric for a user.

        Args:
            user_id: The user ID

        Returns:
            Latest body metric dict or None if no metrics found
        """
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT
                    id, user_id, measured_date, weight, height, neck_circumference,
                    waist_circumference, hip_circumference, bmi, body_fat_percentage,
                    vfa_cm2, vfa_risk_category, vfa_formula_used,
                    gender, age, notes, recorded_by, created_at, updated_at
                FROM body_metrics
                WHERE user_id = %s
                ORDER BY measured_date DESC
                LIMIT 1
                """,
                (user_id,)
            )
            row = await cur.fetchone()
            if row:
                return self._serialize_date(dict(row))
            return None
