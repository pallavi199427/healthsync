from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


# ── Exclusion Criteria Models ──────────────────────────────────────────────

class ExclusionCriteriaResponse(BaseModel):
    """Response model for a single exclusion criteria"""
    id: int
    criteria_key: str
    criteria_name: str
    description: Optional[str] = None
    severity: str = Field(..., description="critical, high, or moderate")
    category_key: str
    category_name: str
    display_order: int
    is_active: bool


class ExclusionCategoryResponse(BaseModel):
    """Response model for exclusion criteria category"""
    id: int
    category_key: str
    category_name: str
    description: Optional[str] = None
    display_order: int
    is_active: bool


class ExclusionCriteriaListResponse(BaseModel):
    """Response model for list of exclusion criteria grouped by category"""
    categories: List[Dict[str, Any]]
    total_count: int


# ── User Exclusion Status Models ───────────────────────────────────────────

class UserExclusionStatusResponse(BaseModel):
    """Response model for user exclusion status"""
    id: int
    user_id: int
    user_plan_id: Optional[int] = None
    exclusion_criteria_id: int
    criteria_key: str
    criteria_name: str
    severity: str
    category_key: str
    category_name: str
    identified_from: str = Field(..., description="questionnaire, medical_consultation, or manual_entry")
    status: str = Field(..., description="identified, reviewed, approved_with_exception, or rejected")
    reviewed_by: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None
    is_eligible: Optional[bool] = None
    exception_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class AddUserExclusionRequest(BaseModel):
    """Request model to add exclusion criteria to a user"""
    exclusion_criteria_id: int
    user_plan_id: Optional[int] = None
    identified_from: str = Field(default="manual_entry", description="questionnaire, medical_consultation, or manual_entry")
    questionnaire_response_id: Optional[int] = None


class ReviewExclusionRequest(BaseModel):
    """Request model to review and make decision on exclusion criteria"""
    reviewed_by: Optional[str] = Field(None, description="Deprecated; authenticated staff actor is recorded instead")
    is_eligible: bool = Field(..., description="Whether user is eligible despite this exclusion")
    review_notes: Optional[str] = None
    exception_reason: Optional[str] = None


class UserExclusionsListResponse(BaseModel):
    """Response model for list of user exclusions"""
    user_id: int
    total_exclusions: int
    critical_exclusions: int
    high_exclusions: int
    exclusions: List[UserExclusionStatusResponse]


# ── User Eligibility Summary Models ────────────────────────────────────────

class UserEligibilitySummaryResponse(BaseModel):
    """Response model for user eligibility summary"""
    id: int
    user_id: int
    user_plan_id: Optional[int] = None
    is_eligible: Optional[bool] = None
    eligibility_status: str = Field(..., description="pending, eligible, ineligible, or approved_with_exception")
    total_exclusion_criteria_found: int
    critical_exclusions: int
    high_severity_exclusions: int
    decided_by: Optional[str] = None
    decided_at: Optional[datetime] = None
    decision_notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class SetEligibilityDecisionRequest(BaseModel):
    """Request model to set final eligibility decision"""
    is_eligible: bool
    decision_notes: Optional[str] = None


class EligibilityCheckResponse(BaseModel):
    """Response model for eligibility check result"""
    user_id: int
    is_eligible: bool
    eligibility_status: str
    total_exclusions: int
    critical_exclusions: int
    high_exclusions: int
    exclusion_details: List[UserExclusionStatusResponse]
