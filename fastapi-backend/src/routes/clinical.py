from __future__ import annotations

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..repositories import ClinicalRepository
from ..schemas.clinical import (
    AlertReviewRequest,
    ClinicalAlertResponse,
    ClinicalExtractionResponse,
    ClinicalProblemResponse,
    ProblemReviewRequest,
)
from ..services.clinical_signal_extractor import ClinicalSignalExtractor
from .deps import get_clinical_repo, require_staff_actor

router = APIRouter(prefix=api_path("clinical"), tags=["clinical"])


def get_clinical_service(
    repo: ClinicalRepository = Depends(get_clinical_repo),
) -> ClinicalSignalExtractor:
    return ClinicalSignalExtractor(repo)


@router.post("/users/{user_id}/extract", response_model=ClinicalExtractionResponse)
async def extract_clinical_signals(
    user_id: int,
    service: ClinicalSignalExtractor = Depends(get_clinical_service),
    actor: str = Depends(require_staff_actor),
):
    return await service.extract_for_user(user_id)


@router.get("/users/{user_id}/problems", response_model=list[ClinicalProblemResponse])
async def list_clinical_problems(
    user_id: int,
    service: ClinicalSignalExtractor = Depends(get_clinical_service),
    actor: str = Depends(require_staff_actor),
):
    return await service.list_problems(user_id)


@router.patch("/problems/{problem_id}", response_model=ClinicalProblemResponse)
async def review_clinical_problem(
    problem_id: int,
    body: ProblemReviewRequest,
    service: ClinicalSignalExtractor = Depends(get_clinical_service),
    actor: str = Depends(require_staff_actor),
):
    return await service.review_problem(problem_id, body, actor)


@router.get("/users/{user_id}/alerts", response_model=list[ClinicalAlertResponse])
async def list_clinical_alerts(
    user_id: int,
    service: ClinicalSignalExtractor = Depends(get_clinical_service),
    actor: str = Depends(require_staff_actor),
):
    return await service.list_alerts(user_id)


@router.patch("/alerts/{alert_id}", response_model=ClinicalAlertResponse)
async def review_clinical_alert(
    alert_id: int,
    body: AlertReviewRequest,
    service: ClinicalSignalExtractor = Depends(get_clinical_service),
    actor: str = Depends(require_staff_actor),
):
    return await service.review_alert(alert_id, body, actor)
