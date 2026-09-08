from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Optional

from .config import CONFIG

logger = logging.getLogger(__name__)


def classify_patient(
    report_values: dict,
    patient_info: Optional[dict] = None,
    user_profile: Optional[dict] = None,
) -> dict:
    """Classify patient phenotypes, pathways, and complications."""
    gender = (patient_info.get("gender", "") or "").lower() if patient_info else None

    is_long_term_diabetic = False
    if user_profile and "content" in user_profile:
        duration = user_profile["content"].get("diabeticDuration")
        if duration and duration not in ["<1 Year", "0"]:
            is_long_term_diabetic = True
            logger.debug(f"Long-term diabetic ({duration}): excluding Early_prediabetic phenotype")

    inflammatory_markers = {
        "High Sensitivity C-Reactive Protein (HS-CRP)",
        "Homocysteine",
        "Erythrocyte Sedimentation Rate (ESR)",
        "Lactate Dehydrogenase (LDH)",
    }

    neutrophil_value = report_values.get("NEUTROPHILS - ABSOLUTE COUNT")
    ignore_inflammatory = False
    if neutrophil_value is not None and neutrophil_value > 80:
        ignore_inflammatory = True
        logger.debug(f"High neutrophil count ({neutrophil_value}): ignoring inflammatory markers")

    def check_condition(marker_value, condition_rules):
        if marker_value is None:
            return False
        check_rules = {k: v for k, v in condition_rules.items() if k != "weight"}
        for rule_type, rule_value in check_rules.items():
            if rule_type == "greater_than":
                if not (marker_value > rule_value):
                    return False
            elif rule_type == "less_than":
                if not (marker_value < rule_value):
                    return False
            elif rule_type == "outside_range":
                if isinstance(rule_value, list) and len(rule_value) == 2:
                    low, high = rule_value
                    if not (marker_value < low or marker_value > high):
                        return False
        return True

    norm_report = {}
    for key, value in report_values.items():
        nk = key.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
        norm_report[nk] = value
        norm_report[key] = value

    def find_marker_value(marker_name):
        if ignore_inflammatory and marker_name in inflammatory_markers:
            return None
        nk = marker_name.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
        return norm_report.get(nk) or norm_report.get(marker_name)

    def calculate_match_percentage(cat_conditions, cat_type):
        matched = []
        if cat_type == "complications":
            max_score = 0
            achieved = 0
            for marker, conditions in cat_conditions.items():
                if marker in ["male", "female"]:
                    if marker != gender:
                        continue
                    for sub_marker, sub_cond in conditions.items():
                        w = sub_cond.get("weight", 1)
                        max_score += w
                        v = find_marker_value(sub_marker)
                        if v is not None and check_condition(v, sub_cond):
                            achieved += w
                            matched.append(sub_marker)
                    continue
                if ignore_inflammatory and marker in inflammatory_markers:
                    continue
                w = conditions.get("weight", 1)
                max_score += w
                v = find_marker_value(marker)
                if v is not None and check_condition(v, conditions):
                    achieved += w
                    matched.append(marker)
            if max_score == 0:
                return [], 0.0
            pct = (achieved / max_score * 100)
        else:
            available = []
            matched_markers = []
            for marker, conditions in cat_conditions.items():
                if marker in ["male", "female"]:
                    if marker != gender:
                        continue
                    for sub_marker, sub_cond in conditions.items():
                        v = find_marker_value(sub_marker)
                        if v is not None:
                            available.append(sub_marker)
                            if check_condition(v, sub_cond):
                                matched_markers.append(sub_marker)
                                matched.append(sub_marker)
                    continue
                if ignore_inflammatory and marker in inflammatory_markers:
                    continue
                v = find_marker_value(marker)
                if v is not None:
                    available.append(marker)
                    if check_condition(v, conditions):
                        matched_markers.append(marker)
                        matched.append(marker)
            if not available:
                return [], 0.0
            pct = (len(matched_markers) / len(available) * 100)
        return matched, round(pct, 2)

    phenotypes = {}
    for name, cond in CONFIG["phenotypes"].items():
        if name == "Early_prediabetic" and is_long_term_diabetic:
            continue
        if cond:
            matched_markers, pct = calculate_match_percentage(cond, "phenotypes")
            phenotypes[name] = {"match_percentage": pct, "matched_markers": matched_markers}

    pathways = {}
    for name, cond in CONFIG["pathways"].items():
        if cond:
            matched_markers, pct = calculate_match_percentage(cond, "pathways")
            pathways[name] = {"match_percentage": pct, "matched_markers": matched_markers}

    complications = {}
    for name, cond in CONFIG["complications"].items():
        if cond:
            matched_markers, pct = calculate_match_percentage(cond, "complications")
            complications[name] = {"match_percentage": pct, "matched_markers": matched_markers}

    return {
        "phenotypes": phenotypes,
        "pathways": pathways,
        "complications": complications,
    }


def process_questionnaire_responses(questionnaire_responses: dict, config: dict) -> dict:
    """Process questionnaire to current complications."""
    result = {}
    for comp_name, responses in questionnaire_responses.items():
        if comp_name in config["complication_questionnaires"]:
            yes_count = sum(1 for r in responses if r)
            total = len(config["complication_questionnaires"][comp_name]["questions"])
            threshold = config["complication_questionnaires"][comp_name]["threshold"]
            result[comp_name] = {
                "is_present": yes_count >= threshold,
                "confidence_score": round((yes_count / total * 100) if total > 0 else 0, 2),
                "yes_responses": yes_count,
                "total_questions": total,
            }
    return result


def calculate_overall_risk(
    complications: dict,
    current_complications: Optional[dict],
    config: dict,
    gender: str,
    report_values: Optional[dict] = None,
) -> float:
    """Calculate holistic risk score from biomarkers and questionnaire."""
    max_score = 0
    achieved = 0

    norm_report = {}
    if report_values:
        for key, value in report_values.items():
            nk = key.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
            norm_report[nk] = value
            norm_report[key] = value

    def has_marker(marker_name: str) -> bool:
        if not norm_report:
            return True
        nk = marker_name.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
        return nk in norm_report or marker_name in norm_report

    def marker_number(marker_name: str) -> Optional[float]:
        if not norm_report:
            return None
        nk = marker_name.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
        value = norm_report.get(nk, norm_report.get(marker_name))
        try:
            return float(value)
        except (TypeError, ValueError):
            return None

    def biomarker_floor() -> float:
        floor = 0.0
        hba1c = marker_number("HbA1c")
        if hba1c is not None:
            if hba1c >= 10:
                floor = max(floor, 7.0)
            elif hba1c >= 8:
                floor = max(floor, 4.0)

        for glucose_marker in ("Fasting Blood Sugar (Glucose)", "Average Blood Glucose (ABG)"):
            glucose = marker_number(glucose_marker)
            if glucose is None:
                continue
            if glucose >= 200:
                floor = max(floor, 7.0)
            elif glucose >= 140:
                floor = max(floor, 4.0)

        return floor

    for comp_name, comp_rules in config["complications"].items():
        for marker, conditions in comp_rules.items():
            if marker in ["male", "female"]:
                if marker == gender:
                    for sub_marker, gender_cond in conditions.items():
                        if not has_marker(sub_marker):
                            continue
                        max_score += gender_cond.get("weight", 1)
            elif isinstance(conditions, dict):
                if not has_marker(marker):
                    continue
                max_score += conditions.get("weight", 1)

        if comp_name in complications:
            for matched_marker in complications[comp_name].get("matched_markers", []):
                if matched_marker in comp_rules and isinstance(comp_rules[matched_marker], dict):
                    achieved += comp_rules[matched_marker].get("weight", 1)
                elif gender in comp_rules and matched_marker in comp_rules[gender]:
                    achieved += comp_rules[gender][matched_marker].get("weight", 1)

    if current_complications:
        for comp_name, q_config in config["complication_questionnaires"].items():
            w = q_config.get("questionnaire_weight")
            if w:
                max_score += w
                if comp_name in current_complications and current_complications[comp_name].get("is_present"):
                    achieved += w

    risk_raw = (achieved / max_score * 10) if max_score > 0 else 0
    return min(round(max(risk_raw, biomarker_floor()), 2), 10)


def find_best_match(results: dict) -> tuple[str, float]:
    """Find best match in results dict."""
    if not results:
        return "N/A", 0.0
    valid = {k: v for k, v in results.items() if isinstance(v, dict) and "match_percentage" in v}
    if not valid:
        return "N/A", 0.0
    best = max(valid, key=lambda k: valid[k]["match_percentage"])
    return best, valid[best]["match_percentage"]


def evaluate_conditions(report_values: dict, config: dict, patient_info: Optional[dict] = None) -> dict:
    """Evaluate conditions based on indicators."""
    gender = (patient_info.get("gender", "") or "").lower() if patient_info else None
    result = {}

    norm_report = {
        k.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", ""): v
        for k, v in report_values.items()
    }
    norm_report.update(report_values)

    def find_marker_value(marker_name):
        nk = marker_name.lower().replace(" ", "").replace("-", "").replace("_", "").replace("(", "").replace(")", "")
        return norm_report.get(nk) or norm_report.get(marker_name)

    def check_condition(marker_value, condition_rules):
        if marker_value is None:
            return False
        for rule_type, rule_value in condition_rules.items():
            if rule_type == "greater_than":
                if not (marker_value > rule_value):
                    return False
            elif rule_type == "less_than":
                if not (marker_value < rule_value):
                    return False
        return True

    for cond_name, details in config["conditions"].items():
        indicators = details["indicators"]
        threshold = details.get("threshold", 4)
        matched = []
        for marker, rules in indicators.items():
            v = find_marker_value(marker)
            if v is not None and check_condition(v, rules):
                matched.append(marker)
        count = len(matched)
        total = len(indicators)
        pct = (count / total * 100) if total > 0 else 0
        result[cond_name] = {
            "is_detected": count >= threshold,
            "match_percentage": round(pct, 2),
            "matched_indicators": matched,
            "total_indicators": total,
            "threshold": threshold,
        }

    for cond_name, res in result.items():
        if res["is_detected"]:
            sug = config["condition_suggestions"].get(cond_name, {})
            res["description"] = sug.get("description", "No description available.")
            res["suggestion"] = sug.get("suggestion", "Consult a healthcare provider.")

    return result


def analyze_medication_effects(medications: list, full_test_results: dict, patient_info: dict) -> tuple[dict, dict]:
    """Analyze medication effects and potential marker reductions."""
    result = {"identified_medications": [], "marker_effects": {}, "recommendations": []}
    reductions = {}

    if not medications:
        return result, None

    now = datetime.now()

    for med in medications:
        if med.get("medicationType") != "Medication":
            continue

        brand = med.get("medicationName", "Unknown").strip()
        generic = CONFIG["brand_to_generic"].get(brand, brand)
        dosage = med.get("dosage", "Unknown")
        start_date_str = med.get("startDate")
        duration_months = 0

        if start_date_str:
            try:
                start_dt = datetime.fromisoformat(start_date_str.split("T")[0])
                duration_months = (now - start_dt).days // 30
            except (ValueError, TypeError):
                pass

        result["identified_medications"].append(
            {
                "brand_name": brand,
                "generic_name": generic,
                "dosage": dosage,
                "duration_months": duration_months,
            }
        )

        if generic in CONFIG["medication_effects"]:
            med_cfg = CONFIG["medication_effects"][generic]

            for marker, effect in med_cfg.get("effects", {}).items():
                if marker not in full_test_results:
                    continue
                current_val = full_test_results[marker].get("value")
                if current_val is None:
                    continue

                effect_data = {"medication": f"{generic} ({brand})", "current_value": current_val}
                is_low = full_test_results[marker]["indicator"] == "BLUE"

                if "reduction_percent" in effect:
                    if (1 - effect["reduction_percent"] / 100) > 0:
                        est_without = current_val / (1 - effect["reduction_percent"] / 100)
                        var = est_without * 0.10
                        est_min = round(est_without - var, 2)
                        est_max = round(est_without + var, 2)

                        effect_data.update(
                            {
                                "estimated_value_without_med": f"Approx. {est_min}-{est_max}",
                                "interpretation": f"This medication may be reducing your {marker} levels by about {effect['reduction_percent']}%.",
                            }
                        )

                        reductions[marker] = reductions.get(marker, 0) + effect["reduction_percent"]

                elif "deficiency_risk" in effect and duration_months >= effect.get("after_months", 0):
                    interp = (
                        f"This deficiency in {marker} may be caused by long-term use ({duration_months} months) of this medication."
                        if is_low
                        else f"Long-term use ({duration_months} months) of this medication may cause a deficiency in {marker} in the future."
                    )
                    effect_data.update(
                        {
                            "deficiency_risk_percent": effect["deficiency_risk"],
                            "interpretation": interp,
                        }
                    )
                else:
                    continue

                if marker not in result["marker_effects"]:
                    result["marker_effects"][marker] = []
                result["marker_effects"][marker].append(effect_data)

            if "masking" in med_cfg:
                for mask in med_cfg["masking"]:
                    result["recommendations"].append(
                        {
                            "medication": f"{generic} ({brand})",
                            "issue": "Potential Masking Effect",
                            "action": mask,
                        }
                    )

    return result, reductions if reductions else None


def process_report(
    xml_string: str,
    patient_info: dict,
    full_test_results: dict,
    analysis_input_data: dict,
    height: Optional[float] = None,
    weight: Optional[float] = None,
    waist: Optional[float] = None,
    questionnaire_responses: Optional[dict] = None,
    user_profile: Optional[dict] = None,
    medications: Optional[list] = None,
    user_id: Optional[int] = None,
) -> dict:
    """Process parsed XML and generate comprehensive analysis."""
    if height is not None and weight is not None and height > 0:
        height_m = height / 100
        bmi = weight / (height_m**2)
        analysis_input_data["BMI"] = round(bmi, 2)
    else:
        logger.warning("BMI calculation skipped: Missing height or weight data.")

    if height is not None and waist is not None and height > 0:
        whr = waist / height
        analysis_input_data["Waist to height ratio"] = round(whr, 2)
    else:
        logger.warning("Waist-to-height ratio skipped: Missing height or waist data.")

    logger.debug("Running classification...")
    classification = classify_patient(analysis_input_data, patient_info, user_profile)

    logger.debug("Evaluating conditions...")
    conditions = evaluate_conditions(analysis_input_data, CONFIG, patient_info)

    current_complications = None
    if questionnaire_responses:
        logger.debug("Processing questionnaire responses...")
        current_complications = process_questionnaire_responses(questionnaire_responses, CONFIG)

    logger.debug("Calculating overall risk score...")
    overall_risk = calculate_overall_risk(
        classification["complications"],
        current_complications,
        CONFIG,
        patient_info.get("gender", "").lower(),
        analysis_input_data,
    )
    logger.info(f"Overall Risk Score: {overall_risk}/10")

    best_pheno_name, best_pheno_score = find_best_match(classification.get("phenotypes", {}))
    best_path_name, best_path_score = find_best_match(classification.get("pathways", {}))
    best_comp_name, best_comp_score = find_best_match(classification.get("complications", {}))

    classification["overallRiskScore"] = overall_risk
    classification["bestMatches"] = {
        "phenotype": {"name": best_pheno_name, "value": best_pheno_score},
        "pathway": {"name": best_path_name, "value": best_path_score},
        "complication": {"name": best_comp_name, "value": best_comp_score},
    }

    analytic_drivers = {group: {"markers": []} for group in CONFIG["marker_groups"].keys()}
    analytic_drivers["Other"] = {"markers": []}

    for marker, result in full_test_results.items():
        val = result.get("value")
        normal_range = result.get("normal_range")
        indicator = result.get("indicator", "WHITE")

        status = "high" if indicator == "RED" else "low" if indicator == "BLUE" else "normal"
        range_display = (
            normal_range
            if normal_range != "Normal"
            else "Within Normal Limits"
        )
        if isinstance(normal_range, list) and len(normal_range) == 2:
            range_display = f"{normal_range[0]}-{normal_range[1]}"

        marker_data = {
            "marker": marker,
            "value": val if val is not None else "N/A",
            "unit": result.get("unit", ""),
            "normal_range": range_display,
            "status": status,
            "indicator": indicator,
        }

        cat = next((g for g, m in CONFIG["marker_groups"].items() if marker in m), "Other")
        analytic_drivers[cat]["markers"].append(marker_data)

    analytic_drivers = {k: v for k, v in analytic_drivers.items() if v["markers"] or k == "Other"}

    abnormal_markers = []
    for marker, result in full_test_results.items():
        if result.get("indicator") in ["RED", "BLUE"]:
            status = "high" if result["indicator"] == "RED" else "low"
            abnormal_markers.append(
                {
                    "marker": marker,
                    "value": result.get("value") if result.get("value") is not None else "N/A",
                    "unit": result.get("unit", ""),
                    "status": status,
                    "category": next((g for g, m in CONFIG["marker_groups"].items() if marker in m), "Other"),
                }
            )

    abnormal_summary = {}
    for cat in list(CONFIG["marker_groups"].keys()) + ["Other"]:
        markers_in_cat = [m for m in abnormal_markers if m["category"] == cat]
        if markers_in_cat:
            marker_names = ", ".join([m["marker"] for m in markers_in_cat])
            desc = f"{cat} Markers: {marker_names} are abnormal"
            sug = CONFIG["marker_suggestions"].get(cat, {}).get("high", "")
            if not sug:
                sug = CONFIG["marker_suggestions"].get(cat, {}).get("low", "")
            if not sug:
                sug = "Consult a healthcare provider for abnormal markers in this category."
            abnormal_summary[cat] = {
                "description": desc,
                "markers": markers_in_cat,
                "suggestion": sug,
            }

    enhanced_complications = {}
    if current_complications and questionnaire_responses:
        for comp_name, comp_data in current_complications.items():
            if comp_name in CONFIG["complication_questionnaires"]:
                questions = CONFIG["complication_questionnaires"][comp_name]["questions"]
                responses = questionnaire_responses.get(comp_name, [])
                q_responses = []
                for question, response in zip(questions, responses):
                    if response:
                        q_responses.append({"question": question, "answer": "Yes"})
                enhanced_complications[comp_name] = {
                    "is_present": comp_data["is_present"],
                    "confidence_score": comp_data["confidence_score"],
                    "yes_responses": comp_data["yes_responses"],
                    "total_questions": comp_data["total_questions"],
                    "contributing_questions": q_responses,
                }

    marker_insights = []
    if abnormal_markers:
        marker_insights.append(
            {
                "insight": "Abnormal Markers",
                "description": "Markers outside normal range indicating potential health concerns.",
                "markers": abnormal_markers,
                "suggestion": "Review lifestyle factors for targeted interventions.",
            }
        )

    medication_analysis = {"note": "No medications fetched."}
    adjusted_phenotypes = None

    if medications:
        medication_analysis, marker_reductions = analyze_medication_effects(medications, full_test_results, patient_info)
        if marker_reductions:
            adjusted_phenotypes = {}
            for name, result in classification["phenotypes"].items():
                orig_pct = result["match_percentage"]
                matched = result["matched_markers"]
                adjustment = 0
                cond = CONFIG["phenotypes"][name]
                for marker, _ in cond.items():
                    if marker in ["male", "female"]:
                        if marker != patient_info.get("gender", "").lower():
                            continue
                        for sub_marker, _ in cond[marker].items():
                            if sub_marker in marker_reductions:
                                adjustment += (marker_reductions[sub_marker] / 100.0) * orig_pct
                    elif marker in marker_reductions:
                        adjustment += (marker_reductions[marker] / 100.0) * orig_pct
                adjusted_pct = orig_pct + adjustment
                adjusted_phenotypes[name] = {
                    "match_percentage": min(100.0, round(adjusted_pct, 2)),
                    "matched_markers": matched,
                }

    logger.debug("Medication analysis complete.")

    output = {
        "patientInfo": patient_info,
        "reportDate": patient_info.get("report_date", datetime.now().strftime("%Y-%m-%d")),
        "rawData": full_test_results,
        "analysisInput": analysis_input_data,
        "anthropometricMeasures": {
            "height": height,
            "weight": weight,
            "waist": waist,
            "bmi": analysis_input_data.get("BMI"),
            "waistToHeightRatio": analysis_input_data.get("Waist to height ratio"),
        },
        "analysisResults": classification,
        "currentComplications": enhanced_complications if enhanced_complications else current_complications,
        "analyticDrivers": analytic_drivers,
        "abnormalMarkersSummary": abnormal_summary,
        "conditionsSummary": conditions,
        "userProfile": user_profile if user_profile and "error" not in user_profile else {},
        "medications": {
            "current_medications": medications if medications else [],
            "medication_analysis": medication_analysis,
        },
    }

    if adjusted_phenotypes:
        output["adjusted_phenotype_results"] = adjusted_phenotypes

    logger.debug("Analysis complete.")
    return output
