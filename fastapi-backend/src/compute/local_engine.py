from typing import List, Dict, Any
from ..repositories.base import BaseRepository
from ..repositories.health_repo import HealthRepository
from ..repositories.user_repo import UserRepository
from ..utils.time_utils import yyyymmdd_from_ts, resolve_user_tz
from datetime import datetime, timezone
from .glucose_metrics import compute_glucose_metrics
from .heart_metrics import compute_heart_metrics
import psycopg
from .general_metrics import compute_spo2_metrics, compute_bp_metrics
from .sleep_metrics import compute_sleep_metrics
from .ipis_metrics import compute_ipis_metrics
from .temperature_metrics import compute_temperature_metrics
from .hrv_metrics import compute_hrv_metrics
from ..nutrition_targets import get_nutrition_targets

class LocalEngine:
    def __init__(self, repo: BaseRepository):
        self.repo = repo
        self._health_repo = repo if isinstance(repo, HealthRepository) else HealthRepository(repo.conn)
        self._user_repo = repo if isinstance(repo, UserRepository) else UserRepository(repo.conn)

    async def run_for_days(self, user_id: str, days_yyyymmdd: List[int], now: int | None = None) -> Dict[str, int]:
        upserted = 0
        epoch_now = now or int(datetime.now(tz=timezone.utc).timestamp())
        now = datetime.fromtimestamp(epoch_now, tz=timezone.utc)

        # Resolve user timezone once per run — no public signature change
        tz_name = await resolve_user_tz(self._user_repo, user_id)

        for d in days_yyyymmdd:
            rows: list[dict] = []
            rows += await self._compute_activity(user_id, d, now)
            rows += await self._compute_nutrition(user_id, d, now)
            rows += await self._compute_stress(user_id, d, now)
            rows += await self._compute_heart(user_id, d, now, tz_name)
            rows += await self._compute_hrv_metrics(user_id, d, now, tz_name)
            rows += await self._compute_spo2_metrics(user_id, d, now, tz_name)
            rows += await self._compute_bp_metrics(user_id, d, now, tz_name)
            rows += await self._compute_temperature_metrics(user_id, d, now, tz_name)
            rows += await self._compute_sleep_metrics(user_id, d, now, tz_name)
            rows += await self._compute_glucose(user_id, d, now, tz_name)
            rows += await self._compute_ipis(user_id, d, now, tz_name)
            await self._health_repo.upsert_metrics(user_id, rows)
            upserted += len(rows)
        return {"upserted": upserted}

    async def _compute_sleep_metrics(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_sleep_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_glucose(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_glucose_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_ipis(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_ipis_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_bp_metrics(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_bp_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_spo2_metrics(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_spo2_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_temperature_metrics(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_temperature_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_hrv_metrics(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_hrv_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_heart(self, user_id: str, day: int, now: int, tz_name: str) -> list[dict]:
        return await compute_heart_metrics(self.repo, user_id, day, now, tz_name)

    async def _compute_activity(self, user_id: str, day: int, now: int) -> list[dict]:
        q = """
        WITH day AS (
          SELECT %s::int AS d
        )
        SELECT
          coalesce((SELECT SUM(steps) FROM steps_points WHERE user_id=%s AND to_char(end_ts,'YYYYMMDD')::int = d),0) AS steps,
          coalesce((SELECT SUM(meters) FROM distance_points WHERE user_id=%s AND to_char(end_ts,'YYYYMMDD')::int = d),0) AS meters,
          coalesce((SELECT SUM(kcal) FROM energy_points WHERE user_id=%s AND to_char(end_ts,'YYYYMMDD')::int = d),0) AS active_kcal
        FROM day;
        """
        async with self.repo.conn.cursor() as cur:
            await cur.execute(q, (day, user_id, user_id, user_id))
            r = await cur.fetchone()
        steps = float(r["steps"] or 0)
        meters = float(r["meters"] or 0)
        active = float(r["active_kcal"] or 0)

        # Get dynamic basal burn using 3-tier fallback system
        targets = await get_nutrition_targets(self._user_repo, user_id)
        basal = targets.basal_burn_kcal
        total = active + basal
        return [
            {"dateYYYYMMDD": day, "metric": "steps_total", "value": steps, "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "distance_total_m", "value": meters, "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "energy_expended_active_kcal", "value": active, "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "energy_expended_basal_kcal", "value": basal, "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "energy_expended_total_kcal", "value": total, "version": 1, "updatedAt": now},
        ]

    async def _compute_nutrition(self, user_id: str, day: int, now: int) -> list[dict]:
        q = """
        WITH meals_d AS (
          SELECT m.*
          FROM nutrition_meals m
          WHERE m.user_id = %s
            AND to_char(m.ts, 'YYYYMMDD')::int = %s

        )
        SELECT
          (SELECT COUNT(*) FROM meals_d) AS meal_count,
          (SELECT COUNT(*) FROM meals_d WHERE processed = false OR status = 'pending') AS pending,
          COALESCE(SUM(n.calories), 0) AS kcal,
          COALESCE(SUM(n.carbs_g), 0) AS carbs,
          COALESCE(SUM(n.protein_g), 0) AS protein,
          COALESCE(SUM(n.fat_g), 0) AS fat,
          COALESCE(SUM(n.fiber_g), 0) AS fiber,
          COALESCE(SUM(n.sugar_g), 0) AS sugar,
          COALESCE(SUM(n.sat_fat_g), 0) AS sat_fat,
          COALESCE(SUM(n.unsat_fat_g), 0) AS unsat_fat
        FROM nutrition_meal_nutrients n
        JOIN meals_d m ON m.meal_id = n.meal_id AND n.user_id = %s;
        """

        async with self.repo.conn.cursor(row_factory=psycopg.rows.dict_row) as cur:
            await cur.execute(q, (user_id, day, user_id))
            r = await cur.fetchone()

        return [
            {"dateYYYYMMDD": day, "metric": "meal_count", "value": float(r["meal_count"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "photo_pending_count", "value": float(r["pending"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "energy_intake_total_kcal", "value": float(r["kcal"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "carbs_total_g", "value": float(r["carbs"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "protein_total_g", "value": float(r["protein"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "fat_total_g", "value": float(r["fat"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "fiber_total_g", "value": float(r["fiber"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "sugar_total_g", "value": float(r["sugar"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "sat_fat_total_g", "value": float(r["sat_fat"] or 0), "version": 1, "updatedAt": now},
            {"dateYYYYMMDD": day, "metric": "unsat_fat_total_g", "value": float(r["unsat_fat"] or 0), "version": 1, "updatedAt": now},
        ]

    async def _compute_stress(self, user_id: str, day: int, now: int) -> list[dict]:
        q = """
        SELECT AVG(sdnn_ms) AS avg_sdnn
        FROM hrv_sdnn_points
        WHERE user_id=%s AND to_char(start_ts, 'YYYYMMDD')::int = %s
        """
        async with self.repo.conn.cursor() as cur:
            await cur.execute(q, (user_id, day))
            r = await cur.fetchone()
        avg_sdnn = float(r["avg_sdnn"] or 0.0)
        lo, hi = 20.0, 120.0
        if avg_sdnn <= 0:
            stress = 50.0
        else:
            clamped = max(lo, min(hi, avg_sdnn))
            stress = (1.0 - (clamped - lo) / (hi - lo)) * 100.0
        return [{"dateYYYYMMDD": day, "metric": "stress_index", "value": stress, "version": 1, "updatedAt": now}]
     
     
    