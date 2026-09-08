from __future__ import annotations

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ComputeNowRequest(BaseModel):
    cgm_samples: List[Dict[str, Any]] = Field(..., min_length=1)
    meals: Optional[List[Dict[str, Any]]] = None
    activities: Optional[List[Dict[str, Any]]] = None
    labs: Dict[str, Any] = Field(default_factory=dict)
    body: Dict[str, Any] = Field(default_factory=dict)


class ScoreRequest(BaseModel):
    now: Dict[str, Any]
    interim: Dict[str, Any]
    final: Dict[str, Any]
    prp: Dict[str, Any]


class GenerateCompleteProtocolRequest(BaseModel):
    enhanced_baseline: Dict[str, Any]
    doctor_decisions: Dict[str, Any]
    program_config: Dict[str, Any]
    patient_id: Optional[str] = None


class PreviewProtocolParamsRequest(BaseModel):
    enhanced_baseline: Dict[str, Any]
    deficit_kcal: int = -600
    program_intensity: str = "intensive"


class DeficitRecommendationsRequest(BaseModel):
    patient_profile: Dict[str, Any]
    program_duration_weeks: int = 12


class AnalyzeSupplementsRequest(BaseModel):
    enhanced_baseline: Dict[str, Any]


class ValidateBaselineRequest(BaseModel):
    enhanced_baseline: Dict[str, Any]


class SaveProtocolRequest(BaseModel):
    protocol: Dict[str, Any]


class SaveWeeklyTargetsRequest(BaseModel):
    weekly_targets: Dict[str, Any]
