"""
Repository for lifestyle information operations.
Handles database operations for storing and retrieving patient lifestyle data.
"""
from __future__ import annotations

from typing import Dict, List, Any, Optional
from datetime import time

from .base import BaseRepository


class LifestyleInfoRepository(BaseRepository):
    """Repository for lifestyle information data operations."""

    @staticmethod
    def _serialize_time(row_dict: Dict[str, Any]) -> Dict[str, Any]:
        """Convert time objects to HH:MM string format for JSON serialization."""
        if row_dict:
            time_fields = ['wake_time', 'sleep_time', 'work_start_time', 'work_end_time']
            for field in time_fields:
                if row_dict.get(field) and isinstance(row_dict[field], time):
                    row_dict[field] = row_dict[field].strftime('%H:%M')
        return row_dict

    async def upsert_lifestyle_info(
        self,
        user_id: int,
        wake_time: Optional[str] = None,
        sleep_time: Optional[str] = None,
        work_start_time: Optional[str] = None,
        work_end_time: Optional[str] = None,
        diet_preferences: Optional[List[str]] = None,
        allergies_intolerances: Optional[str] = None,
        activity_level: Optional[str] = None,
        recorded_by: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Create or update lifestyle information for a user.

        Args:
            user_id: The user ID
            wake_time: Wake time in HH:MM format
            sleep_time: Sleep time in HH:MM format
            work_start_time: Work start time in HH:MM format
            work_end_time: Work end time in HH:MM format
            diet_preferences: List of diet preferences
            allergies_intolerances: Allergies or food intolerances
            activity_level: Physical activity level
            recorded_by: Who recorded this information

        Returns:
            The created/updated lifestyle info record or None if failed
        """
        query = """
            INSERT INTO lifestyle_info (
                user_id, wake_time, sleep_time, work_start_time, work_end_time,
                diet_preferences, allergies_intolerances, activity_level, recorded_by,
                created_at, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT (user_id) DO UPDATE SET
                wake_time = EXCLUDED.wake_time,
                sleep_time = EXCLUDED.sleep_time,
                work_start_time = EXCLUDED.work_start_time,
                work_end_time = EXCLUDED.work_end_time,
                diet_preferences = EXCLUDED.diet_preferences,
                allergies_intolerances = EXCLUDED.allergies_intolerances,
                activity_level = EXCLUDED.activity_level,
                recorded_by = EXCLUDED.recorded_by,
                updated_at = CURRENT_TIMESTAMP
            RETURNING *
        """

        async with self.conn.cursor() as cur:
            await cur.execute(query, (
                user_id,
                wake_time,
                sleep_time,
                work_start_time,
                work_end_time,
                diet_preferences,
                allergies_intolerances,
                activity_level,
                recorded_by
            ))
            row = await cur.fetchone()

            if row:
                result = dict(row)
                return self._serialize_time(result)

            return None

    async def get_lifestyle_info(self, user_id: int) -> Optional[Dict[str, Any]]:
        """
        Get lifestyle information for a user.

        Args:
            user_id: The user ID

        Returns:
            Lifestyle info record or None if not found
        """
        query = "SELECT * FROM lifestyle_info WHERE user_id = %s"

        async with self.conn.cursor() as cur:
            await cur.execute(query, (user_id,))
            row = await cur.fetchone()

            if row:
                result = dict(row)
                return self._serialize_time(result)

            return None

    async def delete_lifestyle_info(self, user_id: int) -> bool:
        """
        Delete lifestyle information for a user.

        Args:
            user_id: The user ID

        Returns:
            True if deleted, False if not found
        """
        query = "DELETE FROM lifestyle_info WHERE user_id = %s"

        async with self.conn.cursor() as cur:
            await cur.execute(query, (user_id,))
            return cur.rowcount > 0
