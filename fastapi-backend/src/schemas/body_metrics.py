from __future__ import annotations

from datetime import datetime
from typing import Optional, Literal

from pydantic import BaseModel, ConfigDict, Field


class BodyMetricCreate(BaseModel):
    """Request body for creating a new body metric entry."""
    model_config = ConfigDict(extra="forbid")

    measured_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    weight: Optional[float] = Field(None, gt=0, description="Weight in kg")
    height: Optional[float] = Field(None, gt=0, description="Height in cm")
    neck_circumference: Optional[float] = Field(None, gt=0, description="Neck circumference in cm")
    waist_circumference: Optional[float] = Field(None, gt=0, description="Waist circumference in cm")
    hip_circumference: Optional[float] = Field(None, gt=0, description="Hip circumference in cm")
    gender: Optional[Literal['male', 'female']] = Field(None, description="Gender for body fat calculation")
    age: Optional[int] = Field(None, gt=0, le=150, description="Age in years for VFA calculation")
    notes: Optional[str] = Field(None, max_length=1000)
    recorded_by: Optional[str] = Field(None, max_length=255)


class BodyMetricUpdate(BaseModel):
    """Request body for updating an existing body metric entry."""
    model_config = ConfigDict(extra="forbid")

    weight: Optional[float] = Field(None, gt=0, description="Weight in kg")
    height: Optional[float] = Field(None, gt=0, description="Height in cm")
    neck_circumference: Optional[float] = Field(None, gt=0, description="Neck circumference in cm")
    waist_circumference: Optional[float] = Field(None, gt=0, description="Waist circumference in cm")
    hip_circumference: Optional[float] = Field(None, gt=0, description="Hip circumference in cm")
    gender: Optional[Literal['male', 'female']] = Field(None, description="Gender for body fat calculation")
    age: Optional[int] = Field(None, gt=0, le=150, description="Age in years for VFA calculation")
    notes: Optional[str] = Field(None, max_length=1000)


class BodyMetricResponse(BaseModel):
    """Response model for body metric data."""
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: int
    user_id: int
    measured_date: str
    weight: Optional[float] = None
    height: Optional[float] = None
    neck_circumference: Optional[float] = None
    waist_circumference: Optional[float] = None
    hip_circumference: Optional[float] = None
    bmi: Optional[float] = Field(None, description="Auto-calculated BMI")
    body_fat_percentage: Optional[float] = Field(None, description="Auto-calculated body fat % using US Navy method")
    vfa_cm2: Optional[float] = Field(None, description="Auto-calculated Visceral Fat Area in cm²")
    vfa_risk_category: Optional[str] = Field(None, description="VFA risk category: Low Risk, Moderate Risk, High Risk")
    vfa_formula_used: Optional[str] = Field(None, description="Formula used: Goel or Liu")
    gender: Optional[str] = None
    age: Optional[int] = None
    notes: Optional[str] = None
    recorded_by: Optional[str] = None
    created_at: datetime
    updated_at: datetime
