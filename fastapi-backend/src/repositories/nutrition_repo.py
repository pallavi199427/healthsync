from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set

import psycopg.rows

from .base import BaseRepository

# Maps the nutrient key clients send → the DB column name.
_NUTRIENT_COLUMN_MAP: dict[str, str] = {
    "energy.kcal": "calories",
    "carbs_g":     "carbs_g",
    "fiber_g":     "fiber_g",
    "sugar_g":     "sugar_g",
    "protein_g":   "protein_g",
    "fat_g":       "fat_g",
    "sat_fat_g":   "sat_fat_g",
    "unsat_fat_g": "unsat_fat_g",
}
_ALLOWED_NUTRIENT_COLUMNS = frozenset(_NUTRIENT_COLUMN_MAP.values()) | {
    "user_id", "meal_id", "updated_at", "food_items"
}


def _unix_to_yyyymmdd(ts: int) -> int:
    from datetime import timezone
    dt = datetime.fromtimestamp(ts, tz=timezone.utc)
    return dt.year * 10000 + dt.month * 100 + dt.day


class NutritionRepository(BaseRepository):

    async def upsert_meals(self, user_id: str, items: List[Dict[str, Any]], now: int) -> Set[int]:
        touched: Set[int] = set()
        async with self.conn.cursor() as cur:
            for it in items:
                meal_id = it["meal_id"]
                ts = it["ts"]
                tag = it.get("tag")
                image_url = it.get("imageUrl")
                note = it.get("note")

                await cur.execute(
                    """
                    INSERT INTO nutrition_meals
                      (user_id, meal_id, ts, tag, image_url, note, updated_at, created_at)
                    VALUES
                      (%s, %s, %s, %s, %s, %s, now(), now())
                    ON CONFLICT (user_id, meal_id) DO UPDATE SET
                      ts        = EXCLUDED.ts,
                      tag       = EXCLUDED.tag,
                      image_url = EXCLUDED.image_url,
                      note      = EXCLUDED.note,
                      updated_at= now()
                    """,
                    (user_id, meal_id, ts, tag, image_url, note),
                )

                if image_url:
                    await self.link_food_log_to_meal(user_id=user_id, meal_id=meal_id, s3_url=image_url)

                if isinstance(ts, datetime):
                    unix_ts = int(ts.timestamp())
                else:
                    unix_ts = ts
                touched.add(_unix_to_yyyymmdd(unix_ts))
        return touched

    async def upsert_meal_nutrients(self, user_id: str, meal_id: str, rows: List[Dict[str, Any]], now: int) -> None:
        async with self.conn.cursor() as cur:
            for r in rows:
                await cur.execute(
                    """
                    INSERT INTO nutrition_meal_nutrients
                      (user_id, meal_id, nutrient, unit, value, updated_at)
                    VALUES
                      (%s, %s, %s, %s, %s, %s)
                    ON CONFLICT (user_id, meal_id, nutrient) DO UPDATE SET
                      unit      = EXCLUDED.unit,
                      value     = EXCLUDED.value,
                      updated_at= now()
                    """,
                    (user_id, meal_id, r["nutrient"], r.get("unit"), r["value"]),
                )

    async def get_meal_nutrients(self, user_id: str, limit: int = 100) -> list:
        sql = """
            SELECT *,
                   to_char(updated_at, 'YYYYMMDD')::int AS date_yyyymmdd
            FROM nutrition_meal_nutrients
            WHERE user_id = %s
            ORDER BY updated_at DESC
            LIMIT %s
        """
        async with self.conn.cursor() as cur:
            await cur.execute(sql, (user_id, limit))
            return await cur.fetchall()

    async def insert_food_log(
        self,
        user_id: str,
        original_filename: str,
        s3_key: str,
        s3_url: str,
        file_size: Optional[int] = None,
        content_type: Optional[str] = None,
    ) -> int:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                INSERT INTO food_log
                  (user_id, original_filename, s3_key, s3_url, file_size_bytes, content_type, upload_status, created_at, updated_at)
                VALUES
                  (%s, %s, %s, %s, %s, %s, 'uploaded', now(), now())
                RETURNING id
                """,
                (user_id, original_filename, s3_key, s3_url, file_size, content_type),
            )
            result = await cur.fetchone()
            return result["id"] if result else None

    async def link_food_log_to_meal(self, user_id: str, meal_id: str, s3_url: str) -> None:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                UPDATE food_log
                SET meal_id = %s,
                    upload_status = 'linked',
                    updated_at = now()
                WHERE user_id = %s
                  AND s3_url = %s
                  AND meal_id IS NULL
                """,
                (meal_id, user_id, s3_url),
            )

    async def get_orphaned_food_logs(self, user_id: str, hours_old: int = 24) -> List[Dict[str, Any]]:
        async with self.conn.cursor() as cur:
            await cur.execute(
                """
                SELECT id, user_id, original_filename, s3_key, s3_url,
                       file_size_bytes, content_type, created_at
                FROM food_log
                WHERE user_id = %s
                  AND meal_id IS NULL
                  AND upload_status = 'uploaded'
                  AND created_at < now() - interval '%s hours'
                ORDER BY created_at DESC
                """,
                (user_id, hours_old),
            )
            rows = await cur.fetchall()
            return [
                {
                    "id": row["id"],
                    "user_id": row["user_id"],
                    "originalFilename": row["original_filename"],
                    "s3Key": row["s3_key"],
                    "s3Url": row["s3_url"],
                    "fileSizeBytes": row["file_size_bytes"],
                    "contentType": row["content_type"],
                    "createdAt": row["created_at"],
                }
                for row in rows
            ]

    async def get_meals_for_days(self, user_id: str, days: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        """Fetch meals grouped by date_yyyymmdd (absorbed from meal_repo.py)."""
        sql = """
        SELECT
            nm.user_id, nm.meal_id, nm.ts,
            nm.updated_at AS meal_updated_at, nm.image_url, nm.tag, nm.note,
            nmn.calories, nmn.carbs_g, nmn.fiber_g, nmn.sugar_g,
            nmn.protein_g, nmn.fat_g, nmn.sat_fat_g, nmn.unsat_fat_g,
            nmn.recommendations, nmn.calorie_range, nmn.food_items, nmn.service,
            to_char(nm.ts, 'YYYYMMDD')::int AS date_yyyymmdd
        FROM nutrition_meals nm
        LEFT JOIN nutrition_meal_nutrients nmn
          ON nmn.user_id = nm.user_id AND nmn.meal_id = nm.meal_id
        WHERE nm.user_id = %s
          AND to_char(nm.ts, 'YYYYMMDD')::int = ANY(%s::int[])
        ORDER BY nm.ts ASC
        """

        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(sql, (user_id, days))
            rows = await cur.fetchall()

        grouped: Dict[int, List[Dict[str, Any]]] = {day: [] for day in days}

        for row in rows:
            day = row["date_yyyymmdd"]
            row["is_processed"] = row["calories"] is not None

            existing_meal = next((m for m in grouped[day] if m["meal_id"] == row["meal_id"]), None)
            if existing_meal:
                for key in [
                    "calories", "carbs_g", "fiber_g", "sugar_g", "protein_g",
                    "fat_g", "sat_fat_g", "unsat_fat_g", "recommendations",
                    "calorie_range", "food_items", "service", "is_processed",
                ]:
                    if row[key] is not None:
                        existing_meal[key] = row[key]
            else:
                grouped[day].append(row)

        return grouped

    async def upsert_nutrients(
        self,
        meal_id: str,
        user_id: str,
        items: list,
        food_items: list | None = None,
    ) -> None:
        """
        Upsert flat-schema nutrient row for a meal.
        `items` is a list of MealNutrientItem (or dicts with .nutrient / .value).
        `food_items` is an optional list of FoodItemDetail models.
        """
        now = datetime.now(timezone.utc)
        nutrient_data = {item.nutrient: item.value for item in items}

        insert_columns = ["user_id", "meal_id", "updated_at"]
        insert_values: list = [user_id, meal_id, now]
        update_set_clauses = []

        for input_key, col in _NUTRIENT_COLUMN_MAP.items():
            # Safety guard — col is always in the map so this never raises in practice,
            # but kept to make the whitelist explicit.
            if col not in _ALLOWED_NUTRIENT_COLUMNS:
                raise ValueError(f"Disallowed column: {col}")
            insert_columns.append(col)
            insert_values.append(nutrient_data.get(input_key))
            update_set_clauses.append(f"{col} = EXCLUDED.{col}")

        if food_items:
            insert_columns.append("food_items")
            insert_values.append(json.dumps([item.model_dump() for item in food_items]))
            update_set_clauses.append("food_items = EXCLUDED.food_items")

        query = (
            f"INSERT INTO nutrition_meal_nutrients ({', '.join(insert_columns)}) "
            f"VALUES ({', '.join(['%s'] * len(insert_columns))}) "
            f"ON CONFLICT (user_id, meal_id) DO UPDATE SET "
            f"updated_at = EXCLUDED.updated_at, {', '.join(update_set_clauses)}"
        )
        async with self.conn.cursor() as cur:
            await cur.execute(query, insert_values)

    async def get_meal_timestamp(self, user_id: str, meal_id: str) -> datetime | None:
        """Return the ts of a meal, or None if it doesn't exist."""
        async with self.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(
                "SELECT ts FROM nutrition_meals WHERE user_id=%s AND meal_id=%s",
                (user_id, meal_id),
            )
            row = await cur.fetchone()
        return row["ts"] if row else None
