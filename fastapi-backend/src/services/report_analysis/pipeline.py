from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

from .analysis_engine import process_report
from .eligibility_engine import check_eligibility
from .local_api_adapter import adapt_medications, adapt_questionnaire_responses, adapt_user_profile
from .local_api_client import make_report_analysis_api_client
from .xml_parser import parse_thyrocare_xml

logger = logging.getLogger(__name__)


async def _safe_fetch(label: str, fetcher) -> Any:
    try:
        return await fetcher
    except Exception as exc:
        logger.warning("[Pipeline] Failed to fetch %s from local API: %s", label, exc)
        return None


async def run_analysis_pipeline(
    xml_string: str,
    user_id: int,
    height: Optional[float] = None,
    weight: Optional[float] = None,
    waist: Optional[float] = None,
) -> dict[str, Any]:
    """
    Run complete analysis pipeline:
    1. Parse XML
    2. Run analysis engine using only XML and optional anthropometrics
    3. Check eligibility
    4. Return combined result

    Synchronous execution (waits for all steps).
    """
    logger.info(f"[Pipeline] Starting analysis for user_id={user_id}")

    logger.info("[Pipeline] Parsing XML...")
    patient_info, full_test_results, analysis_input_data = parse_thyrocare_xml(xml_string)
    if patient_info is None:
        logger.error("[Pipeline] Failed to parse XML")
        return {"error": "Failed to parse XML report"}

    logger.info("[Pipeline] Fetching local enrichment data...")
    async with make_report_analysis_api_client(use_inprocess=True) as client:
        profile_payload, questionnaire_payload, medications_payload = await asyncio.gather(
            _safe_fetch("profile", client.get_user_profile(user_id)),
            _safe_fetch("questionnaire", client.get_questionnaire_responses(user_id)),
            _safe_fetch("medications", client.get_medications(user_id, active_only=True)),
        )

    user_profile = adapt_user_profile(profile_payload, user_id)
    medications = adapt_medications(medications_payload)
    questionnaire_data = adapt_questionnaire_responses(questionnaire_payload)

    profile_content = (user_profile or {}).get("content", {})
    if height is None:
        height = profile_content.get("height")
    if weight is None:
        weight = profile_content.get("weight")

    logger.info("[Pipeline] Running analysis engine...")
    output = process_report(
        xml_string=xml_string,
        patient_info=patient_info,
        full_test_results=full_test_results,
        analysis_input_data=analysis_input_data,
        height=height,
        weight=weight,
        waist=waist,
        questionnaire_responses=questionnaire_data,
        user_profile=user_profile,
        medications=medications,
        user_id=user_id,
    )

    logger.info("[Pipeline] Checking eligibility...")
    eligibility_result = check_eligibility(output, user_profile)

    logger.info(f"[Pipeline] Analysis complete for user_id={user_id}")

    patient_name = output.get("patientInfo", {}).get("name", "")
    return {
        "analysis": output,
        "eligibility": eligibility_result,
        "name": patient_name,
        "patient_name": patient_name,
    }
