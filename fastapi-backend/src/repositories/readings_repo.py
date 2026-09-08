"""Time-series readings repository - handles retrieval of sensor readings."""
from __future__ import annotations

from typing import Any, Dict, List, Optional
from .base import BaseRepository


class ReadingsRepository(BaseRepository):
    """Encapsulates time-series readings retrieval operations for all sensor types."""

    async def get_glucose_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get glucose (CGM) readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_glucose_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_heart_rate_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get heart rate readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_heart_rate_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_hrv_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get HRV readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_hrv_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_spo2_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get SpO2 readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_spo2_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_respiratory_rate_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get respiratory rate readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_respiratory_rate_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_blood_pressure_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get blood pressure readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_blood_pressure_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_steps_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get step count readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_steps_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_energy_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get energy burned readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_energy_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_distance_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get distance readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_distance_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_sleep_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get sleep readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_sleep_readings(user_id, start_date, end_date, limit, timezone_str)

    async def get_temperature_readings(self, user_id: str, start_date: Optional[str] = None, end_date: Optional[str] = None, limit: Optional[int] = None, timezone_str: Optional[str] = None) -> Dict[str, Any]:
        """Get temperature readings for a user."""
        from .health_repo import HealthRepository
        health_repo = HealthRepository(self.conn)
        return await health_repo.get_temperature_readings(user_id, start_date, end_date, limit, timezone_str)
