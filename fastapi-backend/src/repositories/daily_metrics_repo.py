"""Daily metrics repository - handles aggregated daily health metrics and sensor sessions."""
from __future__ import annotations

from datetime import date
from typing import Any, Dict, List, Optional
from .base import BaseRepository


class DailyMetricsRepository(BaseRepository):
    """Encapsulates daily metrics aggregation and sensor session operations."""

    async def get_metrics_for_days(
        self,
        user_id: str,
        days: Optional[List[int]] = None,
        since_unix: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        """Get daily aggregated metrics for specific dates."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_metrics_for_days(user_id, days, since_unix)

    async def get_daily_metrics_for_range(
        self,
        user_id: str,
        start_ymd: int,
        end_ymd: int,
    ) -> List[Dict[str, Any]]:
        """Get daily metrics for a date range (YYYYMMDD format)."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_daily_metrics_for_range(user_id, start_ymd, end_ymd)

    async def get_cgm_active_dates(self, user_id: str) -> List[date]:
        """Get list of dates with CGM data available."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_cgm_active_dates(user_id)

    async def get_cgm_sensor_sessions(self, user_id: str) -> List[Dict[str, Any]]:
        """Get CGM sensor session info for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_cgm_sensor_sessions(user_id)

    async def save_raw_report_xml(self, user_id: int, xml_data: str, report_date: date) -> int:
        """Save raw XML report data."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.save_raw_report_xml(user_id, xml_data, report_date)

    async def get_report_list(self, user_id: int) -> List[Dict[str, Any]]:
        """Get list of reports for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_report_list(user_id)

    async def update_report_json(self, report_id: int, report_json: Dict[str, Any]) -> None:
        """Update report JSON data."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.update_report_json(report_id, report_json)
