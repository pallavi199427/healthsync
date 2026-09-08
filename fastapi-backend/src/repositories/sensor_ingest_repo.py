"""Sensor data ingest repository - handles raw data ingestion from wearables."""
from __future__ import annotations

from typing import Any, Dict, List, Set
from .base import BaseRepository


class SensorIngestRepository(BaseRepository):
    """Encapsulates raw sensor data ingestion operations."""

    async def ingest_raw(self, user_id: str, samples: List[Dict[str, Any]], now: int) -> Set[int]:
        """Ingest raw sensor samples from wearable devices."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.ingest_raw(user_id, samples, now)

    async def upsert_metrics(self, user_id: str, rows: List[Dict[str, Any]]) -> None:
        """Upsert daily metrics computed from sensor data."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.upsert_metrics(user_id, rows)
