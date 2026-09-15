# routes/protocol.py
# Consolidated from the Flask Protocol Service (protocol service)
# Provides: protocol generation, scoring, current state, deficit recommendations, supplements

from __future__ import annotations

import json
import logging
import re
import traceback
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends

from ..constants import api_path
from ..exceptions import ExternalAPIError, HealthSyncError, NotFoundError, ValidationError, InternalServerError
from ..repositories.protocol_patient_repo import ProtocolPatientRepository
from ..routes.deps import get_protocol_repo, require_staff_actor
from ..services.protocol_service import (
    validate_baseline_data,
    generate_and_store_protocol,
)
from ..schemas.protocol import (
    ComputeNowRequest,
    ScoreRequest,
    GenerateCompleteProtocolRequest,
    PreviewProtocolParamsRequest,
    DeficitRecommendationsRequest,
    AnalyzeSupplementsRequest,
    ValidateBaselineRequest,
    SaveProtocolRequest,
    SaveWeeklyTargetsRequest,
)

# ──────────────────────────── Engine Imports ──────────────────────────────

from ..protocol_engines.macro_calculator import (
    calculate_protocol_macros,
    calculate_safe_deficit_range,
    get_recommended_deficit,
)
from ..protocol_engines.supplement_optimizer import analyze_supplement_needs
from ..protocol_engines.current_state import compute_now as _compute_now
from ..protocol_engines.scoring import compute_scores as _compute_scores
from ..protocol_engines.delegate import get_policy
from ..protocol_engines.external_api_helper import (
    fetch_patient_list,
    fetch_patient_reports,
    check_existing_protocol,
    post_protocol_to_external_api,
    post_weekly_targets_to_external_api,
    transform_reports_to_baseline,
    transform_baseline_to_form_data,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix=api_path("protocol"), tags=["protocol"])

_SAFE_IDENTIFIER_RE = re.compile(r"^[A-Za-z0-9_-]+$")


# ──────────────────────────── External API Routes ────────────────────────

@router.get("/external/patients")
async def get_external_patients(actor: str = Depends(require_staff_actor)):
    try:
        patients = await fetch_patient_list()
        if patients:
            return {"success": True, "patients": patients}
        raise NotFoundError("No patients found")
    except HealthSyncError:
        raise
    except Exception as e:
        logger.error("Error fetching external patients: %s", e)
        raise InternalServerError("Protocol generation failed") from e


@router.get("/external/health")
async def check_external_apis_health():
    import requests as req
    from ..protocol_engines.protocol_config import API_PORT_8000_BASE

    def _check(url: str) -> bool:
        try:
            return req.get(url, timeout=5).status_code == 200
        except Exception:
            return False

    p8_health = _check(f"{API_PORT_8000_BASE}/healthz")
    p8_patients = _check(f"{API_PORT_8000_BASE}/api/patients")

    return {
        "healthy": p8_health and p8_patients,
        "apis": {
            "port_8000_fastapi": {"url": API_PORT_8000_BASE, "healthy": p8_health},
            "port_8000_patients": {"url": f"{API_PORT_8000_BASE}/api/patients", "healthy": p8_patients},
        },
        "timestamp": datetime.now().isoformat(),
    }


@router.get("/external/patient/{patient_id}/reports")
async def get_patient_reports(patient_id: str, actor: str = Depends(require_staff_actor)):
    try:
        reports = await fetch_patient_reports(patient_id)
        if not reports:
            raise NotFoundError("Patient not found")
        enhanced_baseline = transform_reports_to_baseline(reports)
        form_data = transform_baseline_to_form_data(enhanced_baseline)
        return {
            "success": True,
            "patient_id": patient_id,
            "enhanced_baseline": enhanced_baseline,
            "form_data": form_data,
            "raw_reports": reports,
        }
    except HealthSyncError:
        raise
    except Exception as e:
        logger.error("Error fetching patient reports: %s", e)
        raise InternalServerError("Protocol generation failed") from e


@router.get("/external/patient/{patient_id}/lifestyle-info")
async def get_patient_lifestyle_info(patient_id: str, actor: str = Depends(require_staff_actor)):
    import requests as req
    from ..protocol_engines.protocol_config import API_PORT_8000_BASE

    if not _SAFE_IDENTIFIER_RE.match(patient_id):
        raise ValidationError("Invalid patient_id")

    try:
        resp = req.get(f"{API_PORT_8000_BASE}{api_path(f'lifestyle-info/{patient_id}')}", timeout=10)
        if resp.status_code == 404:
            raise NotFoundError("No lifestyle information found")
        resp.raise_for_status()
        return resp.json()
    except HealthSyncError:
        raise
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.get("/external/patient/{patient_id}/body-metrics/latest")
async def get_patient_body_metrics(patient_id: str, actor: str = Depends(require_staff_actor)):
    import requests as req
    from ..protocol_engines.protocol_config import API_PORT_8000_BASE

    if not _SAFE_IDENTIFIER_RE.match(patient_id):
        raise ValidationError("Invalid patient_id")

    try:
        resp = req.get(f"{API_PORT_8000_BASE}{api_path(f'body-metrics/{patient_id}/latest')}", timeout=10)
        if resp.status_code == 404:
            raise NotFoundError("No body metrics found")
        resp.raise_for_status()
        return resp.json()
    except HealthSyncError:
        raise
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.get("/external/patient/{patient_id}/protocol/check")
async def check_patient_protocol(patient_id: str, actor: str = Depends(require_staff_actor)):
    try:
        result = check_existing_protocol(patient_id)
        return {"success": True, "patient_id": patient_id, **result}
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.get("/policy/{policy_name}")
async def get_policy_json(policy_name: str, actor: str = Depends(require_staff_actor)):
    if not _SAFE_IDENTIFIER_RE.match(policy_name):
        raise ValidationError("Invalid policy name")
    _data_dir = (Path(__file__).parent.parent / "protocol_engines" / "relationships" / "policies").resolve()
    policy_path = (_data_dir / f"{policy_name}.json").resolve()
    if not policy_path.is_relative_to(_data_dir) or not policy_path.exists():
        raise NotFoundError("Policy not found")
    return json.loads(policy_path.read_text(encoding="utf-8"))


# ──────────────────────────── Core Engine Routes ─────────────────────────

@router.post("/compute_now")
async def compute_now_endpoint(body: ComputeNowRequest, actor: str = Depends(require_staff_actor)):
    try:
        return _compute_now(
            cgm_samples=body.cgm_samples,
            meals=body.meals,
            activities=body.activities,
            labs=body.labs,
            body=body.body,
        )
    except Exception as e:
        logger.error("compute_now error: %s\n%s", e, traceback.format_exc())
        raise InternalServerError("Protocol generation failed") from e


@router.post("/score")
async def score_endpoint(body: ScoreRequest, actor: str = Depends(require_staff_actor)):
    try:
        scoring_policy = get_policy("scoring")
        return _compute_scores(
            now=body.now, interim=body.interim,
            final=body.final, prp=body.prp,
            scoring_policy=scoring_policy,
        )
    except Exception as e:
        logger.error("scoring error: %s\n%s", e, traceback.format_exc())
        raise InternalServerError("Protocol generation failed") from e


# ──────────────────────────── Protocol Generation ────────────────────────

@router.post("/protocol/generate_complete")
async def generate_complete_protocol_endpoint(
    body: GenerateCompleteProtocolRequest,
    repo: ProtocolPatientRepository = Depends(get_protocol_repo),
    actor: str = Depends(require_staff_actor),
):
    try:
        eb = body.enhanced_baseline
        patient_name = eb["patient_profile"]["demographics"]["name"]
        patient_id = body.patient_id or patient_name.lower().replace(" ", "_")

        if "patient_id" not in eb["patient_profile"]["demographics"]:
            eb["patient_profile"]["demographics"]["patient_id"] = patient_id

        return await generate_and_store_protocol(
            repo=repo,
            enhanced_baseline=eb,
            doctor_decisions=body.doctor_decisions,
            program_config=body.program_config,
            patient_id=patient_id,
        )
    except Exception as e:
        logger.error("Protocol generation error: %s\n%s", e, traceback.format_exc())
        raise InternalServerError("Protocol generation failed") from e


@router.post("/protocol/preview_params")
async def preview_protocol_params(body: PreviewProtocolParamsRequest, actor: str = Depends(require_staff_actor)):
    try:
        macro_preview = calculate_protocol_macros(body.enhanced_baseline, body.deficit_kcal, body.program_intensity)
        safe_range = calculate_safe_deficit_range(body.enhanced_baseline["patient_profile"])
        recommended = get_recommended_deficit(body.enhanced_baseline["patient_profile"], 12)["recommended_deficit"]
        return {
            "success": True,
            "preview": {
                "tdee_kcal": macro_preview["tdee"],
                "adjusted_intake_kcal": macro_preview["total_calories"],
                "deficit_kcal": macro_preview["deficit_kcal"],
                "safe_range": {"min": safe_range[0], "max": safe_range[1]},
                "recommended_deficit": recommended,
            },
            "validation": macro_preview["validation"],
        }
    except ValueError as e:
        raise ValidationError("Invalid protocol request") from e
    except Exception as e:
        raise InternalServerError("Preview calculation failed") from e


@router.post("/protocol/calculate_deficit_recommendations")
async def calculate_deficit_recommendations(body: DeficitRecommendationsRequest, actor: str = Depends(require_staff_actor)):
    try:
        min_d, max_d = calculate_safe_deficit_range(body.patient_profile)
        recs = get_recommended_deficit(body.patient_profile, body.program_duration_weeks)
        return {
            "safe_range": {"min_deficit": min_d, "max_deficit": max_d},
            "recommended": recs,
            "calculated_at": datetime.now().isoformat(),
        }
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.post("/protocol/analyze_supplements")
async def analyze_supplements_endpoint(body: AnalyzeSupplementsRequest, actor: str = Depends(require_staff_actor)):
    try:
        recs = analyze_supplement_needs(body.enhanced_baseline)
        return {"supplement_recommendations": recs, "analyzed_at": datetime.now().isoformat()}
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.post("/protocol/validate_baseline")
async def validate_enhanced_baseline(body: ValidateBaselineRequest, actor: str = Depends(require_staff_actor)):
    return validate_baseline_data(body.enhanced_baseline)


# ──────────────────────────── Patient Management ─────────────────────────

@router.get("/protocol/patient_protocols/{patient_name}")
async def get_patient_protocols(
    patient_name: str,
    repo: ProtocolPatientRepository = Depends(get_protocol_repo),
    actor: str = Depends(require_staff_actor),
):
    pd = await repo.get_patient(patient_name)
    if not pd:
        raise NotFoundError("Patient not found")
    protocols = pd.get("protocols", [])
    return {
        "patient_name": patient_name,
        "protocols": protocols,
        "progress_updates": [],
        "protocol_count": len(protocols),
        "last_update": protocols[-1]["generated_at"] if protocols else None,
    }


@router.get("/protocol/statistics")
async def get_protocol_statistics(
    repo: ProtocolPatientRepository = Depends(get_protocol_repo),
    actor: str = Depends(require_staff_actor),
):
    total = await repo.count_patients()
    with_proto = await repo.count_patients_with_protocols()
    all_patients = await repo.get_all_patients()
    total_gen = sum(p["protocol_count"] for p in all_patients)
    return {
        "total_patients": total,
        "patients_with_protocols": with_proto,
        "total_protocols_generated": total_gen,
        "protocol_generation_rate": f"{with_proto}/{total}" if total > 0 else "0/0",
        "server_status": "operational",
        "last_updated": datetime.now().isoformat(),
    }


@router.get("/list_patients")
async def list_protocol_patients(
    repo: ProtocolPatientRepository = Depends(get_protocol_repo),
    actor: str = Depends(require_staff_actor),
):
    return await repo.get_all_patients()


# ──────────────────────────── Protocol Save/Publish ──────────────────────

@router.post("/patients/{patient_id}/protocol/save")
async def save_patient_protocol(patient_id: str, body: SaveProtocolRequest, actor: str = Depends(require_staff_actor)):
    try:
        success = await post_protocol_to_external_api(patient_id, body.protocol)
        if not success:
            raise ExternalAPIError("Failed to publish protocol to external API")
        return {"success": True, "message": "Protocol published successfully"}
    except HealthSyncError:
        raise
    except ExternalAPIError:
        raise
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e


@router.post("/patient/{patient_id}/weekly-targets/save")
async def save_patient_weekly_targets_protocol(patient_id: str, body: SaveWeeklyTargetsRequest, actor: str = Depends(require_staff_actor)):
    try:
        success = await post_weekly_targets_to_external_api(patient_id, body.weekly_targets)
        if not success:
            raise ExternalAPIError("Failed to publish weekly targets to external API")
        return {"success": True, "message": "Weekly targets published successfully"}
    except HealthSyncError:
        raise
    except ExternalAPIError:
        raise
    except Exception as e:
        raise InternalServerError("Protocol generation failed") from e
