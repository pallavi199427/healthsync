from __future__ import annotations

import json
from pathlib import Path

from ..settings import settings as _base_settings


class AppointmentConfig:
    """
    Thin wrapper that reads appointment-specific config from the shared
    settings object. No separate env file — all vars live in the main .env.
    """

    @property
    def google_service_account_info(self) -> dict:
        if _base_settings.GOOGLE_SERVICE_ACCOUNT_JSON:
            return json.loads(_base_settings.GOOGLE_SERVICE_ACCOUNT_JSON)
        path = Path(_base_settings.GOOGLE_SERVICE_ACCOUNT_FILE)
        if path.exists():
            return json.loads(path.read_text())
        raise ValueError(
            "No Google credentials found. Set GOOGLE_SERVICE_ACCOUNT_JSON "
            "or provide a valid GOOGLE_SERVICE_ACCOUNT_FILE path."
        )

    @property
    def redis_url(self) -> str:
        return _base_settings.REDIS_URL

    @property
    def booking_lock_ttl(self) -> int:
        return _base_settings.BOOKING_LOCK_TTL_SECONDS

    @property
    def ist_timezone(self) -> str:
        return _base_settings.IST_TIMEZONE

    @property
    def environment(self) -> str:
        return _base_settings.ENVIRONMENT


config = AppointmentConfig()
