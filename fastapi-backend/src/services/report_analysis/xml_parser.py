from __future__ import annotations

import logging
import re
import defusedxml.ElementTree as ET
from datetime import datetime
from typing import Optional

from .config import CONFIG

logger = logging.getLogger(__name__)


def _extract_patient_info(root: ET.Element) -> dict:
    patient_info = {
        "name": "N/A",
        "gender": "N/A",
        "age": "N/A",
        "age_sex": "N/A",
        "mobile": "N/A",
        "email": "N/A",
        "order_no": "N/A",
        "report_date": datetime.now().strftime("%Y-%m-%d"),
    }
    try:
        lead = root.find(".//LEADDETAILS")
        if lead is not None:
            patient_text = lead.findtext("PATIENT", "N/A")
            if "(" in patient_text:
                name_part = patient_text.split("(")[0].strip()
                details_part = patient_text.split("(")[1].replace(")", "").strip()
                if "/" in details_part:
                    age_part, gender_part = details_part.split("/")
                    age_number = "".join(filter(str.isdigit, age_part))
                    gender = gender_part.strip().upper()
                    gender = "male" if gender == "M" else "female" if gender == "F" else "N/A"
                    patient_info.update(
                        {
                            "name": name_part,
                            "age": int(age_number) if age_number.isdigit() else "N/A",
                            "gender": gender,
                            "age_sex": details_part,
                        }
                    )
            patient_info.update(
                {
                    "mobile": lead.findtext("MOBILE", "N/A"),
                    "email": lead.findtext("EMAIL", "N/A"),
                    "order_no": lead.findtext("ORDERNO", "N/A").strip(),
                    "report_date": lead.findtext(
                        "RRT", datetime.now().strftime("%Y-%m-%d")
                    ).split("T")[0],
                }
            )
    except Exception as e:
        logger.warning(f"Could not parse some patient info - {e}")
    return patient_info


def _get_reference_range(test_name: str, patient_gender: Optional[str] = None):
    biomarker_config = CONFIG["biomarkers"].get(test_name)
    if biomarker_config and isinstance(biomarker_config, dict):
        if (
            biomarker_config.get("gender_specific")
            and patient_gender
            and patient_gender in ["male", "female"]
        ):
            return biomarker_config[patient_gender]["range"]
        return biomarker_config.get("range", "Normal")

    norm_name = (
        test_name.lower()
        .replace(" ", "")
        .replace("-", "")
        .replace("_", "")
        .replace("(", "")
        .replace(")", "")
    )
    for cfg_name, cfg in CONFIG["biomarkers"].items():
        cfg_norm = (
            cfg_name.lower()
            .replace(" ", "")
            .replace("-", "")
            .replace("_", "")
            .replace("(", "")
            .replace(")", "")
        )
        if norm_name == cfg_norm and isinstance(cfg, dict):
            if (
                cfg.get("gender_specific")
                and patient_gender
                and patient_gender in ["male", "female"]
            ):
                return cfg[patient_gender]["range"]
            return cfg.get("range", "Normal")
    return "Normal"


_TEST_CODE_MAP = {
    "HBA": "HbA1c",
    "FBS": "Fasting Blood Sugar (Glucose)",
    "ABAS": "Basophils - Absolute Count",
    "AEOS": "Eosinophils - Absolute Count",
    "ALYM": "Lymphocytes - Absolute Count",
    "AMON": "Monocytes - Absolute Count",
    "ANEU": "NEUTROPHILS - ABSOLUTE COUNT",
    "HB": "HEMOGLOBIN",
    "LEUC": "TOTAL LEUCOCYTES COUNT (WBC)",
    "PLT": "PLATELET COUNT",
    "RBC": "TOTAL RBC",
}


def _sanitize_xml(xml_string: str) -> str:
    # Some saved Thyrocare XML rows contain raw "<" / ">" inside NORMAL_VAL text,
    # e.g. "<NORMAL_VAL>< 5.7</NORMAL_VAL>", which is not valid XML.
    def _escape_normal_val(match: re.Match[str]) -> str:
        opening, inner, closing = match.groups()
        return f"{opening}{inner.replace('<', '&lt;').replace('>', '&gt;')}{closing}"

    return re.sub(r"(<NORMAL_VAL>)(.*?)(</NORMAL_VAL>)", _escape_normal_val, xml_string, flags=re.DOTALL)


def parse_thyrocare_xml(xml_string: str) -> tuple[dict, dict, dict] | tuple[None, None, None]:
    """
    Parse a Thyrocare XML report string.

    Returns (patient_info, full_test_results, analysis_input_data) or (None, None, None) on error.
    """
    try:
        root = ET.fromstring(_sanitize_xml(xml_string))
    except ET.ParseError as e:
        logger.error(f"Error parsing XML: {e}")
        return None, None, None

    patient_info = _extract_patient_info(root)
    patient_gender = patient_info.get("gender", "").lower()

    test_results: dict = {}

    for node in root.findall(".//TESTDETAIL"):
        description = node.findtext("Description", "").strip()
        test_code = node.findtext("TEST_CODE", "").strip()
        test_value_str = node.findtext("TEST_VALUE", "").strip()
        units = node.findtext("UNITS", "").strip()
        normal_val_from_xml = node.findtext("NORMAL_VAL", "").strip()

        if "ASPARTATE AMINOTRANSFERASE (SGOT" in description:
            description = "Aspartate Aminotransferase (SGOT)"

        key_name = description if description else _TEST_CODE_MAP.get(test_code)
        if not key_name:
            continue

        numeric_value = None
        if test_value_str:
            try:
                numeric_value = float(test_value_str)
            except ValueError:
                m = re.search(r"(\d+\.?\d*)", test_value_str)
                if m:
                    numeric_value = float(m.group(1))

        normal_val = _get_reference_range(key_name, patient_gender)
        if normal_val == "Normal" and normal_val_from_xml:
            normal_val = normal_val_from_xml

        indicator = "WHITE"
        if numeric_value is not None and isinstance(normal_val, list) and len(normal_val) == 2:
            low, high = normal_val
            if low is not None and high is not None:
                try:
                    if numeric_value > float(high):
                        indicator = "RED"
                    elif numeric_value < float(low):
                        indicator = "BLUE"
                except (ValueError, TypeError):
                    pass

        test_results[key_name] = {
            "value": numeric_value,
            "unit": units,
            "normal_range": normal_val,
            "indicator": indicator,
        }

    # Derived HOMA-IR
    glucose = test_results.get("Fasting Blood Sugar (Glucose)", {}).get("value")
    insulin = test_results.get("Insulin - Fasting", {}).get("value")
    if glucose is not None and insulin is not None and glucose > 0:
        homa_ir = (glucose * insulin) / 405
        test_results["HOMA-IR"] = {
            "value": round(homa_ir, 2),
            "unit": "Ratio",
            "normal_range": _get_reference_range("HOMA-IR") or "0.75-1.25",
            "indicator": "CALCULATED",
        }

    analysis_input_data = {k: v["value"] for k, v in test_results.items() if v["value"] is not None}

    return patient_info, test_results, analysis_input_data
