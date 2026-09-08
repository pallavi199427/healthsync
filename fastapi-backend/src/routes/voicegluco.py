from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from ..constants import api_path
from ..repositories import DashboardRepository, HealthRepository, NutritionRepository
from ..schemas.voicegluco import VoiceGlucoChatRequest, VoiceGlucoChatResponse
from ..services.voicegluco_service import VoiceGlucoService
from .deps import get_dashboard_repo, get_health_repo, get_nutrition_repo, require_staff_actor

router = APIRouter(tags=["voicegluco"])

STATIC_DIR = Path(__file__).resolve().parent.parent / "voicegluco_static"


@router.get("/voicegluco", include_in_schema=False)
async def voicegluco_controller():
    return FileResponse(STATIC_DIR / "controller.html")


@router.get("/voicegluco/harness", include_in_schema=False)
async def voicegluco_harness():
    return FileResponse(STATIC_DIR / "harness.html")


@router.post(api_path("voicegluco/chat"), response_model=VoiceGlucoChatResponse)
async def voicegluco_chat(
    body: VoiceGlucoChatRequest,
    health_repo: HealthRepository = Depends(get_health_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    dashboard_repo: DashboardRepository = Depends(get_dashboard_repo),
    actor: str = Depends(require_staff_actor),
):
    service = VoiceGlucoService(
        health_repo=health_repo,
        nutrition_repo=nutrition_repo,
        dashboard_repo=dashboard_repo,
    )
    return await service.chat(body)
