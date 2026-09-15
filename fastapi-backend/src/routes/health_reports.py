from __future__ import annotations

import logging

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..compute.clinical_audit_engine import ClinicalAuditEngine
from ..exceptions import ValidationError, InternalServerError
from ..repositories import HealthRepository, NutritionRepository
from ..repositories import BodyMetricsRepository, DashboardRepository, QuestionnaireRepository
from ..schemas.health import XMLManualReportBody
from ..services.progress_service import ProgressService
from .deps import get_health_repo, get_nutrition_repo, require_staff_actor
from .deps import get_body_metrics_repo, get_dashboard_repo, get_questionnaire_repo

router = APIRouter(prefix=api_path("health"), tags=["health"])
logger = logging.getLogger(__name__)


@router.get("/users/{user_id}/progress")
async def get_user_progress(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    body_metrics_repo: BodyMetricsRepository = Depends(get_body_metrics_repo),
    questionnaire_repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    dashboard_repo: DashboardRepository = Depends(get_dashboard_repo),
    nutrition_repo: NutritionRepository = Depends(get_nutrition_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Fetch comprehensive progress data for a user.
    Computes real per-user metrics from CGM readings, body measurements, nutrition logs,
    and patient profile. Falls back to static demo data if the user has no records.
    """
    from ..utils.cache import progress_cache, make_cache_key

    cache_key = make_cache_key("progress", user_id)
    if cache_key in progress_cache:
        return progress_cache[cache_key]

    try:
        service = ProgressService(
            health_repo=health_repo,
            body_metrics_repo=body_metrics_repo,
            questionnaire_repo=questionnaire_repo,
            dashboard_repo=dashboard_repo,
            nutrition_repo=nutrition_repo,
        )
        result = await service.compute_progress(user_id=user_id)
        if result:
            progress_cache[cache_key] = result
            return result
    except Exception as e:
        logger.warning(f"Dynamic progress computation failed for user {user_id}: {e}")

    # No real data — return a structured empty response so the frontend
    # can show a proper "no data" message instead of mock data.
    try:
        from datetime import date, datetime
        uid_int = int(user_id) if str(user_id).isdigit() else None
        patient_info = None
        if uid_int:
            try:
                patient_info = await dashboard_repo.get_patient_info(uid_int)
            except Exception:
                logger.exception("Failed to fetch patient info for progress fallback (user_id=%s)", user_id)

        name = (patient_info or {}).get("display_name") or "Patient"
        created_at = (patient_info or {}).get("created_at")
        program_day = None
        if created_at:
            try:
                cd = created_at.date() if hasattr(created_at, "date") else datetime.fromisoformat(str(created_at)).date()
                program_day = (date.today() - cd).days + 1
            except Exception:
                logger.exception("Failed to compute program_day for progress fallback (user_id=%s)", user_id)

        return {
            "no_data": True,
            "user": {
                "name": name,
                "program_day": program_day,
                "phase": None,
                "phase_description": None,
            },
        }
    except Exception as e:
        raise InternalServerError("Failed to fetch user progress") from e


@router.post("/report/{user_id}/xml")
async def save_manual_xml_report(
    user_id: str,
    body: XMLManualReportBody,
    health_repo: HealthRepository = Depends(get_health_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Save XML report and run analysis pipeline synchronously.
    All DB operations complete before streaming starts.
    """
    from datetime import date as _date
    from fastapi.responses import StreamingResponse
    from ..services.report_analysis.pipeline import run_analysis_pipeline

    uid = int(user_id) if user_id.isdigit() else user_id
    try:
        report_date = _date.fromisoformat(body.report_date)
    except ValueError as e:
        raise ValidationError("report_date must be YYYY-MM-DD") from e

    result_id = await health_repo.save_raw_report_xml(uid, body.xml_data, report_date)
    analysis_result = await run_analysis_pipeline(body.xml_data, uid)
    await health_repo.update_report_json(result_id, analysis_result)

    async def stream_events():
        yield 'data: {"status": "saving_xml"}\n\n'
        yield 'data: {"status": "running_analysis"}\n\n'
        yield 'data: {"status": "saving_results"}\n\n'
        yield f'data: {{"status": "complete", "report_id": {result_id}, "report_date": "{body.report_date}"}}\n\n'

    return StreamingResponse(stream_events(), media_type="text/event-stream")


@router.get("/report/{user_id}")
async def get_user_reports(
    user_id: str,
    health_repo: HealthRepository = Depends(get_health_repo),
    actor: str = Depends(require_staff_actor),
):
    """Get report list for a user with analysis results."""
    try:
        uid = int(user_id) if user_id.isdigit() else user_id
        reports = await health_repo.get_report_list(uid)
        return {
            "user_id": uid,
            "reports": [
                {
                    "id": r["id"],
                    "report_date": r["report_date"],
                    "generated_at": r["generated_at"],
                }
                for r in reports
            ],
        }
    except Exception as e:
        raise InternalServerError("Failed to fetch user reports") from e


@router.get("/users/{user_id}/clinical-audit")
async def get_clinical_audit(
    user_id: str,
    repo: HealthRepository = Depends(get_health_repo),
    q_repo: QuestionnaireRepository = Depends(get_questionnaire_repo),
    actor: str = Depends(require_staff_actor),
):
    """
    Synthetically correlates multi-domain data (CGM, Nutrition, Activity)
    to provide a 360-degree clinical audit of patient progress.
    """
    engine = ClinicalAuditEngine(repo, q_repo)
    return await engine.get_clinical_audit(user_id)
