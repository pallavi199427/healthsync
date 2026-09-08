from __future__ import annotations

from datetime import datetime
from typing import Optional, Literal

from pydantic import BaseModel, ConfigDict, Field


class LifestyleInfoCreate(BaseModel):
    """Request body for creating/updating lifestyle information."""
    model_config = ConfigDict(extra="forbid")

    wake_time: Optional[str] = Field(None, pattern=r"^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$", description="Wake time in HH:MM format")
    sleep_time: Optional[str] = Field(None, pattern=r"^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$", description="Sleep time in HH:MM format")
    work_start_time: Optional[str] = Field(None, pattern=r"^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$", description="Work start time in HH:MM format")
    work_end_time: Optional[str] = Field(None, pattern=r"^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$", description="Work end time in HH:MM format")
    diet_preferences: Optional[list[str]] = Field(None, description="Diet preferences: vegetarian, non_vegetarian, eggitarian, vegan")
    allergies_intolerances: Optional[str] = Field(None, max_length=500, description="Food allergies or intolerances")
    activity_level: Optional[Literal['sedentary', 'light', 'moderate', 'active']] = Field(None, description="Physical activity level")
    recorded_by: Optional[str] = Field(None, max_length=255)


class LifestyleInfoResponse(BaseModel):
    """Response model for lifestyle information."""
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: int
    user_id: int
    wake_time: Optional[str] = None
    sleep_time: Optional[str] = None
    work_start_time: Optional[str] = None
    work_end_time: Optional[str] = None
    diet_preferences: Optional[list[str]] = None
    allergies_intolerances: Optional[str] = None
    activity_level: Optional[str] = None
    recorded_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime
