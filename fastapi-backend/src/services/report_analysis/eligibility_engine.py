from __future__ import annotations

from typing import Optional

from .config import CONFIG


def _flatten_input(raw_data: dict) -> dict:
    """Flatten nested input data into single-level dict."""

    def get_val(path: str, default: str = "N/A") -> any:
        parts = path.split(".")
        val = raw_data
        try:
            for p in parts:
                if isinstance(val, dict):
                    matched = next((k for k in val if k.strip().lower() == p.strip().lower()), None)
                    if matched is not None:
                        val = val[matched]
                    else:
                        return default
                else:
                    return default
            return val if val not in ("", None) else default
        except Exception:
            return default

    sex_from_profile = str(
        raw_data.get("userProfile", {}).get("content", {}).get("sex", "")
    ).strip().lower()

    if sex_from_profile.startswith("f"):
        sex_from_profile = "female"
    elif sex_from_profile.startswith("m"):
        sex_from_profile = "male"
    else:
        sex_from_profile = "unknown"

    return {
        "patient_name": get_val("patientInfo.name"),
        "user_id": raw_data.get("userProfile", {}).get("content", {}).get("id", "N/A"),
        "age_sex": get_val("patientInfo.age_sex"),
        "sex": sex_from_profile,
        "amylase": get_val("analysisInput.AMYLASE"),
        "lipase": get_val("analysisInput.LIPASE"),
        "creatinine": get_val("analysisInput.CREATININE - SERUM"),
        "bilirubin": get_val("analysisInput.BILIRUBIN - TOTAL"),
        "egfr": raw_data.get("analysisInput", {}).get("EST. GLOMERULAR FILTRATION RATE (eGFR)", "N/A"),
        "tsh": get_val("analysisInput.TSH - ULTRASENSITIVE"),
        "ft3": get_val("analysisInput.FREE TRIIODOTHYRONINE (FT3)"),
        "ft4": get_val("analysisInput.FREE THYROXINE (FT4)"),
        "bmi": get_val("analysisInput.BMI"),
        "alt": get_val("analysisInput.ALANINE TRANSAMINASE (SGPT)"),
        "ast": get_val("analysisInput.Aspartate Aminotransferase (SGOT)"),
        "ggt": get_val("analysisInput.GAMMA GLUTAMYL TRANSFERASE (GGT)"),
        "gallstone_history": raw_data.get("gallstone_history", "N/A"),
        "pancreatitis_history": raw_data.get("pancreatitis_history", "N/A"),
        "gastroparesis_diagnosed": raw_data.get("gastroparesis_diagnosed", "N/A"),
        "recent_surgery_within_1yr": raw_data.get("recent_surgery_within_1yr", "N/A"),
        "recent_hospitalization_within_3mo": raw_data.get("recent_hospitalization_within_3mo", "N/A"),
        "history_of_liver_cirrhosis": raw_data.get("liver_cirrhosis", "N/A"),
        "history_of_renal_disease": raw_data.get("renal_disease", "N/A"),
        "recent_mi": raw_data.get("recent_mi", "N/A"),
        "arrhythmias": raw_data.get("arrhythmias", "N/A"),
        "unstable_angina": raw_data.get("unstable_angina", "N/A"),
        "history_dka": raw_data.get("history_dka", "N/A"),
        "pregnant": raw_data.get("pregnant", "N/A"),
        "breastfeeding": raw_data.get("breastfeeding", "N/A"),
        "recent_sudden_weight_loss": raw_data.get("recent_sudden_weight_loss", "N/A"),
        "sarcopenia": raw_data.get("sarcopenia", "N/A"),
        "psychiatric_illness": raw_data.get("psychiatric_illness", "N/A"),
    }


def _check_exclusion_criteria(patient_data: dict, thresholds: dict, backend_answers: Optional[dict] = None) -> dict:
    """Check exclusion criteria against patient data and thresholds."""
    exclusions = []
    details = []

    def log_exclusion(label: str, value: any, reason: str):
        exclusions.append(f"{label}: {value} → {reason}")
        details.append(f"🔴 {label} = {value} → {reason}")

    def log_normal(label: str, value: any = None, is_questionnaire: bool = False, q_count: Optional[tuple] = None):
        if is_questionnaire and q_count:
            details.append(f"✅ {label} (Answered {q_count[0]}/{q_count[1]} questions) = {value}")
        elif is_questionnaire:
            details.append(f"✅ {label} = {value}")
        else:
            details.append(f"✅ {label} = {value} → Normal")

    def log_missing(label: str, q_count: Optional[tuple] = None):
        if q_count:
            details.append(f"⚪ {label} (Answered {q_count[0]}/{q_count[1]} questions) = N/A → Missing")
        else:
            details.append(f"⚪ {label} = N/A → Missing")

    informational_flags = {"gastroparesis_symptoms", "cvd_symptoms"}
    exclusion_flags = {"pregnancy_related"}

    is_female = str(patient_data.get("sex", "")).strip().lower() == "female"

    flags_and_labels = {
        "gastroparesis_diagnosed": "Gastroparesis Diagnosed (Input)",
        "recent_surgery_within_1yr": "Recent Surgery (within 1 year)",
        "recent_hospitalization_within_3mo": "Recent Hospitalization (within 3 months)",
        "recent_mi": "Recent MI",
        "arrhythmias": "Arrhythmias",
        "unstable_angina": "Unstable Angina",
        "history_dka": "History of DKA",
        "recent_sudden_weight_loss": "Recent Sudden Weight Loss",
        "sarcopenia": "Sarcopenia (Input)",
        "psychiatric_illness": "Psychiatric Illness",
        "gallstone_history": "Gallstone History",
        "pancreatitis_history": "Pancreatitis History",
        "history_of_liver_cirrhosis": "History of Liver Cirrhosis",
        "history_of_renal_disease": "History of Renal Disease",
        "gastroparesis_symptoms": "Gastroparesis Symptoms (Questionnaire)",
        "cvd_symptoms": "CVD Symptoms (Questionnaire)",
        "pregnant": "Pregnant",
        "breastfeeding": "Breastfeeding",
    }

    for key, label in flags_and_labels.items():
        value = patient_data.get(key, "N/A")
        normalized = str(value).strip().lower()

        if key in ["pregnant", "breastfeeding"]:
            if not is_female:
                details.append(f"⚪ {label} = N/A (Male Patient)")
                continue

        if key in informational_flags:
            log_normal(label, value, is_questionnaire=True)
            continue

        if key in exclusion_flags:
            if normalized in ("yes", "true", "present", "1"):
                log_exclusion(label, value, "Reported (Questionnaire)")
            elif normalized in ("no", "false", "absent", "0"):
                log_normal(label, value)
            else:
                log_missing(label)
            continue

        if isinstance(value, bool):
            if value:
                log_exclusion(label, "Yes", "Reported")
            else:
                log_normal(label, "No")
        elif isinstance(value, str):
            if normalized in ("present", "true", "yes", "1"):
                log_exclusion(label, value, "Reported")
            elif normalized in ("absent", "false", "no", "0"):
                log_normal(label, value)
            elif normalized in ("n/a", ""):
                log_missing(label)
            else:
                details.append(f"⚪ {label} = {value} → Unclear value")
        else:
            log_missing(label)

    norm_patient = {k.strip().lower(): v for k, v in patient_data.items()}

    for biomarker, limits in thresholds.items():
        label = biomarker.upper()
        value = norm_patient.get(biomarker.lower(), "N/A")

        min_val = limits.get("min")
        max_val = limits.get("max")
        rule = limits.get("exclude_if", "outside").strip().lower()

        if value in ("N/A", None, ""):
            log_missing(label)
            continue

        try:
            val = float(str(value).strip())
            is_excluded = False
            reason = ""

            if rule == "outside":
                if (min_val is not None and val < min_val) or (max_val is not None and val > max_val):
                    is_excluded = True
                    reason = f"Outside {min_val if min_val is not None else '-inf'}–{max_val if max_val is not None else 'inf'} range"
            elif rule == ">":
                if max_val is not None and val > max_val:
                    is_excluded = True
                    reason = f"> {max_val}"
            elif rule == "<=":
                if min_val is not None and val <= min_val:
                    is_excluded = True
                    reason = f"≤ {min_val}"
            elif rule == "less than":
                if min_val is not None and val < min_val:
                    is_excluded = True
                    reason = f"< {min_val}"

            if is_excluded:
                log_exclusion(label, val, reason)
            else:
                log_normal(label, val)

        except (ValueError, TypeError):
            details.append(f"⚪ {label} = {value} → Invalid numeric value")

    questionnaire_labels = informational_flags | exclusion_flags
    questionnaire_labels = {flags_and_labels[k] for k in questionnaire_labels if k in flags_and_labels}

    q_findings = [f for f in details if any(lbl in f for lbl in questionnaire_labels)]
    non_q_findings = [f for f in details if all(lbl not in f for lbl in questionnaire_labels)]

    details = non_q_findings + q_findings

    return {
        "can_proceed": len(exclusions) == 0,
        "exclusion_reasons": exclusions,
        "picked_up_findings": details,
    }


def check_eligibility(
    analysis_output: dict,
    user_profile: Optional[dict] = None,
) -> dict:
    """
    Check eligibility based on analysis output and user profile.
    Does NOT make API calls — uses pre-fetched data only.
    """
    flat_data = _flatten_input(analysis_output)
    thresholds = CONFIG["eligibility_biomarker_thresholds"]

    result_body = _check_exclusion_criteria(flat_data, thresholds)

    result_body["picked_up_findings"] = sorted(set(result_body["picked_up_findings"]))

    findings = result_body["picked_up_findings"]
    result_body["picked_up_findings"] = (
        sorted([f for f in findings if f.startswith("✅")])
        + sorted([f for f in findings if f.startswith("🔴")])
        + sorted([f for f in findings if f.startswith("⚪")])
    )

    return {
        "user_id": flat_data.get("user_id", "N/A"),
        "patient_name": flat_data.get("patient_name", "N/A"),
        "age_sex": flat_data.get("age_sex", "N/A"),
        **result_body,
    }
