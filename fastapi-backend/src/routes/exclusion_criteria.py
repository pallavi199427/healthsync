"""
Program Eligibility & Exclusion Criteria API Routes

Endpoints for managing program eligibility rules and tracking user exclusion status.
Includes criteria definitions, user eligibility checks, and decision tracking.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query

from ..constants import api_path
from ..exceptions import ExternalAPIError, InternalServerError, ValidationError
from ..repositories import ExclusionCriteriaRepository, AuditLogRepository
from ..schemas.exclusion_criteria import (
    AddUserExclusionRequest,
    EligibilityCheckResponse,
    ExclusionCriteriaListResponse,
    ReviewExclusionRequest,
    SetEligibilityDecisionRequest,
    UserEligibilitySummaryResponse,
    UserExclusionsListResponse,
)
from .deps import get_exclusion_criteria_repo, require_staff_actor, get_audit_log_repo

router = APIRouter(prefix=api_path("eligibility"), tags=["eligibility"])


@router.get("/criteria", response_model=ExclusionCriteriaListResponse)
async def get_exclusion_criteria(
    category: Optional[str] = Query(None, description="Filter by category key (e.g., 'absolute_exclusion')"),
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
) -> ExclusionCriteriaListResponse:
    try:
        criteria = await repo.get_exclusion_criteria(category_key=category)
        categories = await repo.get_categories()

        criteria_by_category = {}
        for cat in categories:
            criteria_by_category[cat['category_key']] = {
                'category': cat,
                'criteria': [c for c in criteria if c['category_key'] == cat['category_key']]
            }

        return ExclusionCriteriaListResponse(
            categories=list(criteria_by_category.values()),
            total_count=len(criteria)
        )

    except (InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to fetch exclusion criteria",
            details={"reason": str(error)},
        ) from error


@router.get("/user/{user_id}", response_model=UserExclusionsListResponse)
async def get_user_exclusions(
    user_id: int,
    user_plan_id: Optional[int] = Query(None),
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
) -> UserExclusionsListResponse:
    try:
        exclusions = await repo.get_user_exclusions(user_id, user_plan_id)

        critical_count = sum(1 for e in exclusions if e['severity'] == 'critical')
        high_count = sum(1 for e in exclusions if e['severity'] == 'high')

        return UserExclusionsListResponse(
            user_id=user_id,
            total_exclusions=len(exclusions),
            critical_exclusions=critical_count,
            high_exclusions=high_count,
            exclusions=exclusions
        )

    except (InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to fetch user exclusions",
            details={"user_id": user_id, "reason": str(error)},
        ) from error


@router.post("/user/{user_id}/add-exclusion")
async def add_user_exclusion(
    user_id: int,
    request: AddUserExclusionRequest,
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
) -> dict:
    try:
        result = await repo.add_user_exclusion(
            user_id=user_id,
            exclusion_criteria_id=request.exclusion_criteria_id,
            user_plan_id=request.user_plan_id,
            identified_from=request.identified_from,
            questionnaire_response_id=request.questionnaire_response_id
        )

        if not result:
            raise ValidationError(
                "Failed to add exclusion criteria",
                details={"user_id": user_id, "criteria_id": request.exclusion_criteria_id},
            )

        await repo.update_eligibility_summary(user_id, request.user_plan_id)
        await audit_repo.record(
            actor=actor, action="eligibility.exclusion_added",
            resource_type="user", resource_id=user_id,
            metadata={"criteria_id": request.exclusion_criteria_id, "exclusion_id": result["id"]},
        )

        return {
            "success": True,
            "exclusion_id": result['id'],
            "user_id": user_id,
            "criteria_id": request.exclusion_criteria_id,
            "status": result['status']
        }

    except (ValidationError, InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to add exclusion criteria",
            details={"user_id": user_id, "reason": str(error)},
        ) from error


@router.post("/user-exclusion/{exclusion_status_id}/review")
async def review_exclusion(
    user_id: int,
    exclusion_status_id: int,
    request: ReviewExclusionRequest,
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
) -> dict:
    try:
        result = await repo.review_exclusion(
            exclusion_status_id=exclusion_status_id,
            user_id=user_id,
            reviewed_by=actor,
            is_eligible=request.is_eligible,
            review_notes=request.review_notes,
            exception_reason=request.exception_reason
        )

        if not result:
            raise ValidationError(
                "Exclusion status not found",
                details={"exclusion_status_id": exclusion_status_id, "user_id": user_id},
            )

        await repo.update_eligibility_summary(user_id, result['user_plan_id'])
        await audit_repo.record(
            actor=actor, action="eligibility.exclusion_reviewed",
            resource_type="user", resource_id=user_id,
            metadata={"exclusion_status_id": exclusion_status_id, "is_eligible": result["is_eligible"]},
        )

        return {
            "success": True,
            "exclusion_id": exclusion_status_id,
            "status": result['status'],
            "is_eligible": result['is_eligible'],
            "reviewed_by": result['reviewed_by'],
            "reviewed_at": result['reviewed_at']
        }

    except (ValidationError, InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to review exclusion criteria",
            details={"exclusion_status_id": exclusion_status_id, "reason": str(error)},
        ) from error


@router.get("/user/{user_id}/summary", response_model=UserEligibilitySummaryResponse)
async def get_eligibility_summary(
    user_id: int,
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
) -> UserEligibilitySummaryResponse:
    try:
        summary = await repo.get_eligibility_summary(user_id)

        if not summary:
            summary = await repo.update_eligibility_summary(user_id)

        return summary

    except (InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to fetch eligibility summary",
            details={"user_id": user_id, "reason": str(error)},
        ) from error


@router.post("/user/{user_id}/set-decision")
async def set_eligibility_decision(
    user_id: int,
    request: SetEligibilityDecisionRequest,
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
    audit_repo: AuditLogRepository = Depends(get_audit_log_repo),
) -> dict:
    try:
        result = await repo.set_eligibility_decision(
            user_id=user_id,
            is_eligible=request.is_eligible,
            decided_by=actor,
            decision_notes=request.decision_notes
        )

        if not result:
            raise ValidationError(
                "Failed to set eligibility decision",
                details={"user_id": user_id},
            )

        await audit_repo.record(
            actor=actor, action="eligibility.decision_set",
            resource_type="user", resource_id=user_id,
            metadata={"is_eligible": result["is_eligible"], "eligibility_status": result["eligibility_status"]},
        )

        return {
            "success": True,
            "user_id": user_id,
            "is_eligible": result['is_eligible'],
            "eligibility_status": result['eligibility_status'],
            "decided_by": result['decided_by'],
            "decided_at": result['decided_at']
        }

    except (ValidationError, InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to set eligibility decision",
            details={"user_id": user_id, "reason": str(error)},
        ) from error


@router.get("/user/{user_id}/check", response_model=EligibilityCheckResponse)
async def check_eligibility(
    user_id: int,
    user_plan_id: Optional[int] = Query(None),
    repo: ExclusionCriteriaRepository = Depends(get_exclusion_criteria_repo),
    actor: str = Depends(require_staff_actor),
) -> EligibilityCheckResponse:
    try:
        exclusions = await repo.get_user_exclusions(user_id, user_plan_id)
        summary = await repo.get_eligibility_summary(user_id)

        if not summary:
            summary = await repo.update_eligibility_summary(user_id, user_plan_id)

        critical_count = sum(1 for e in exclusions if e['severity'] == 'critical')
        high_count = sum(1 for e in exclusions if e['severity'] == 'high')

        return EligibilityCheckResponse(
            user_id=user_id,
            is_eligible=summary['is_eligible'] or False,
            eligibility_status=summary['eligibility_status'],
            total_exclusions=len(exclusions),
            critical_exclusions=critical_count,
            high_exclusions=high_count,
            exclusion_details=exclusions
        )

    except (InternalServerError, ExternalAPIError):
        raise
    except Exception as error:
        raise ExternalAPIError(
            "Failed to check eligibility",
            details={"user_id": user_id, "reason": str(error)},
        ) from error
