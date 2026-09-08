from __future__ import annotations

from typing import Optional, Union

from pydantic import BaseModel, ConfigDict, Field


class FitnessBandBatteryBody(BaseModel):
    """
    Post a fitness band battery sample.
    """
    model_config = ConfigDict(extra="forbid")

    levelPercent: float = Field(..., ge=0.0, le=100.0)
    ts: int = Field(..., ge=0)


class DeviceUpsertBody(BaseModel):
    """
    Simplified unified device registration - supports all device types.
    """
    model_config = ConfigDict(extra="forbid")

    user_id: Optional[int] = Field(None, description="User ID (optional if X-User-Id header provided)")
    tag_id: str = Field(..., min_length=1, max_length=200, description="Device tag/serial number")
    device_type: str = Field(..., min_length=1, max_length=100, description="Device type (any string - CGM, FITNESS_BAND, BLE, etc.)")
    sst: Union[int, str] = Field(..., description="Session start time (unix seconds or ISO-8601 string)")
