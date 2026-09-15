from __future__ import annotations

import re
from datetime import date, datetime, timezone
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, root_validator

# =============================================================================
# Shared constants / helpers
# =============================================================================

ALLOWED_STREAMS: set[str] = {
    "bloodGlucose.cgm",
    "heartRate",
    "hrv.sdnn",
    "respiratoryRate",
    "basalEnergyBurned",
    "spo2",
    "bloodPressure.systolic",
    "bloodPressure.diastolic",
    "steps",
    "activeEnergyBurned",
    "distance.walkRun",
    "dietaryEnergyConsumed",
    "carbohydrates",
    "bodyTemperature",
}
SLEEP_PREFIX = "sleep.segment."

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _is_supported_type(t: str) -> bool:
    return t in ALLOWED_STREAMS or t.startswith(SLEEP_PREFIX)


# =============================================================================
# Health raw upload
# =============================================================================

class UploadSample(BaseModel):
    """
    A single raw health sample (server persists raw only; no compute here).

    type:
      One of ALLOWED_STREAMS or "sleep.segment.<stage>"
    start/end:
      Unix seconds (UTC). If end is omitted, start is used.
    value/unit:
      Numeric value + optional info unit (no conversion on ingest).
    source/device_id/sensorSerial:
      Free-form provenance for debugging/joins (not required).
    """
    model_config = ConfigDict(extra="forbid")

    type: str = Field(..., min_length=1)
    start: datetime
    end: Optional[datetime] = None
    value: Optional[float] = None
    unit: Optional[str] = Field(None, max_length=32)
    source: Optional[str] = Field(None, max_length=200)
    device_id: Optional[str] = Field(None, max_length=200)
    sensorSerial: Optional[str] = Field(None, max_length=200)

    @root_validator(pre=True)
    def normalize_to_utc(cls, values):
        for key in ["start", "end"]:
            dt = values.get(key)
            if isinstance(dt, datetime):
                if dt.tzinfo is None:
                    values[key] = dt.replace(tzinfo=timezone.utc)
                else:
                    values[key] = dt.astimezone(timezone.utc)
        return values

    @field_validator("type")
    @classmethod
    def _validate_type(cls, v: str) -> str:
        if not _is_supported_type(v):
            raise ValueError(f"unsupported_type: {v}")
        return v

    @field_validator("end")
    @classmethod
    def _validate_time_range(cls, v: Optional[int], info):
        start = info.data.get("start")
        if v is not None and start is not None and v < start:
            raise ValueError("end must be >= start")
        return v


class UploadBody(BaseModel):
    """Body for POST /v1/health/samples/upload."""
    model_config = ConfigDict(extra="forbid")

    device_ts: Optional[int] = Field(None, ge=0)
    samples: list[UploadSample] = Field(..., min_length=1)


# =============================================================================
# Daily metrics upsert (compute → server)
# =============================================================================

class MetricUpsertItem(BaseModel):
    """
    A computed daily metric row for a specific date.

    dateYYYYMMDD: int (e.g., 20250816)
    metric: canonical key (e.g., 'tir_in', 'energy_in.kcal', 'stress_index')
    value: numeric value
    version: pipeline version >= 1
    updatedAt: unix seconds when computed
    """
    model_config = ConfigDict(extra="forbid")

    dateYYYYMMDD: int = Field(..., ge=19000101)
    metric: str = Field(..., min_length=1, max_length=200)
    value: float
    version: int = Field(..., ge=1)
    updatedAt: int = Field(..., ge=0)


class MetricsUpsertBody(BaseModel):
    """Body for POST /v1/health/metrics/daily."""
    model_config = ConfigDict(extra="forbid")

    rows: list[MetricUpsertItem] = Field(default_factory=list)

class XMLManualReportBody(BaseModel):
    """Body for manual XML lab report upload."""
    xml_data: str
    report_date: str = Field(default_factory=lambda: date.today().isoformat())
