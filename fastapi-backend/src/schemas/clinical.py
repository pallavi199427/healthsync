from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


ProblemStatus = Literal["suspected", "active", "resolved", "ruled_out"]
ProblemReviewStatus = Literal["pending", "accepted", "dismissed"]
ProblemSeverity = Literal["info", "warning", "urgent", "critical"]
ClinicalSource = Literal["report", "questionnaire", "cgm", "doctor", "system"]

AlertStatus = Literal["active", "acknowledged", "resolved", "dismissed"]
AlertSeverity = Literal["info", "warning", "urgent", "emergency"]


class ClinicalProblemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    problem_key: str
    problem_name: str
    status: ProblemStatus
    severity: ProblemSeverity
    source: ClinicalSource
    evidence_json: Dict[str, Any]
    review_status: ProblemReviewStatus
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ClinicalAlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    alert_type: str
    severity: AlertSeverity
    title: str
    message: str
    evidence_json: Dict[str, Any]
    evidence_fingerprint: str
    status: AlertStatus
    assigned_to: Optional[str] = None
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_reason: Optional[str] = None
    triggered_at: datetime
    acknowledged_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    updated_at: datetime


class ClinicalExtractionResponse(BaseModel):
    user_id: int
    problems_created: int
    problems_updated: int
    alerts_created: int
    alerts_updated: int
    problems: List[ClinicalProblemResponse]
    alerts: List[ClinicalAlertResponse]


class ProblemReviewRequest(BaseModel):
    action: Literal["accept", "dismiss", "resolve", "rule_out"]
    reviewed_by: Optional[str] = Field(None, min_length=1)
    review_reason: Optional[str] = Field(None, max_length=500)


class AlertReviewRequest(BaseModel):
    action: Literal["acknowledge", "resolve", "dismiss", "assign"]
    reviewed_by: Optional[str] = None
    assigned_to: Optional[str] = None
    review_reason: Optional[str] = Field(None, max_length=500)
