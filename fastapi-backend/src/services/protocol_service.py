from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from ..protocol_engines.protocol_generator import generate_complete_protocol
from ..protocol_engines.weekly_progression import calculate_weekly_progression
from ..protocol_engines.external_api_helper import (
    post_protocol_to_external_api,
    post_weekly_targets_to_external_api,
)
from ..repositories.protocol_patient_repo import ProtocolPatientRepository

logger = logging.getLogger(__name__)

# Long-name → short-name aliases the protocol engine uses internally.
_METABOLIC_ALIASES: dict[str, str] = {
    "triglycerides_mg_dl": "tg_mg_dl",
    "hdl_cholesterol_mg_dl": "hdl_mg_dl",
    "ldl_cholesterol_mg_dl": "ldl_mg_dl",
    "egfr_ml_min": "egfr",
}
_METABOLIC_DEFAULTS: dict[str, float] = {
    "tg_mg_dl": 150.0,
    "hdl_mg_dl": 40.0,
    "ldl_mg_dl": 100.0,
    "egfr": 90.0,
}


def validate_baseline_data(enhanced_baseline: dict) -> dict[str, Any]:
    results: dict[str, Any] = {"valid": True, "errors": [], "warnings": [], "suggestions": []}

    if "patient_profile" not in enhanced_baseline:
        results["errors"].append("Missing required section: patient_profile")
        results["valid"] = False
        return results

    pp = enhanced_baseline["patient_profile"]

    if "demographics" not in pp:
        results["errors"].append("Missing demographics section")
        results["valid"] = False
    else:
        for f in ("name", "age", "weight_kg"):
            if f not in pp["demographics"] or pp["demographics"][f] is None:
                results["errors"].append(f"Missing demographic field: {f}")
                results["valid"] = False

    if "metabolic_baseline" not in pp:
        results["errors"].append("Missing metabolic_baseline section")
        results["valid"] = False
    else:
        mb = pp["metabolic_baseline"]
        if "hba1c_pct" not in mb or mb["hba1c_pct"] is None:
            results["errors"].append("Missing metabolic field: hba1c_pct")
            results["valid"] = False
        elif not 4.0 <= float(mb["hba1c_pct"]) <= 15.0:
            results["warnings"].append(f"HbA1c {mb['hba1c_pct']}% is outside typical range (4-15%)")

        if "bodyfat_pct" not in mb:
            results["suggestions"].append("Body fat percentage not provided - will use estimated value")

    if "lifestyle_constraints" not in pp:
        results["warnings"].append("Missing lifestyle_constraints - using defaults")
    elif "cultural_food_preference" not in pp.get("lifestyle_constraints", {}):
        results["suggestions"].append("Cultural food preference not specified - using default options")

    return results


def normalize_metabolic_baseline(enhanced_baseline: dict) -> None:
    """Mutate metabolic_baseline in-place: sync aliases and fill safe defaults."""
    mb = enhanced_baseline.get("patient_profile", {}).get("metabolic_baseline", {})
    if not mb:
        return
    for long_key, short_key in _METABOLIC_ALIASES.items():
        if long_key in mb and short_key not in mb:
            mb[short_key] = mb[long_key]
        elif short_key in mb and long_key not in mb:
            mb[long_key] = mb[short_key]
    for k, v in _METABOLIC_DEFAULTS.items():
        if mb.get(k) is None:
            mb[k] = v


async def generate_and_store_protocol(
    repo: ProtocolPatientRepository,
    enhanced_baseline: dict,
    doctor_decisions: dict,
    program_config: dict,
    patient_id: str,
) -> dict[str, Any]:
    """Run the protocol engine, persist the result, and publish to external APIs."""
    normalize_metabolic_baseline(enhanced_baseline)

    patient_name: str = enhanced_baseline["patient_profile"]["demographics"]["name"]

    complete_protocol = generate_complete_protocol(enhanced_baseline, doctor_decisions, program_config)
    weekly_progression = calculate_weekly_progression(
        enhanced_baseline, doctor_decisions, program_config,
        complete_protocol.get("macroTargets", {}),
    )

    await repo.add_protocol(
        patient_name=patient_name,
        patient_id=patient_id,
        enhanced_baseline=enhanced_baseline,
        complete_protocol=complete_protocol,
        weekly_progression=weekly_progression,
        doctor_decisions=doctor_decisions,
        program_config=program_config,
    )

    try:
        protocol_posted = await post_protocol_to_external_api(patient_id, complete_protocol)
        weekly_targets_posted = await post_weekly_targets_to_external_api(patient_id, weekly_progression)
        if not protocol_posted or not weekly_targets_posted:
            logger.warning(
                "Protocol generated but external publish was incomplete: protocol=%s weekly_targets=%s",
                protocol_posted, weekly_targets_posted,
            )
    except Exception as e:
        logger.warning("Failed to post to external API: %s", e)

    return {
        "success": True,
        "protocol": complete_protocol,
        "weekly_progression": weekly_progression,
        "generated_at": datetime.now().isoformat(),
    }
