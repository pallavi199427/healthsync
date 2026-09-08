from src.services.report_analysis.analysis_engine import calculate_overall_risk, classify_patient
from src.services.report_analysis.config import CONFIG


def test_hba1c_eight_sets_moderate_risk_floor():
    report_values = {
        "HbA1c": 8.0,
        "Average Blood Glucose (ABG)": 110,
        "Total Cholesterol": 170,
        "HDL Cholesterol - Direct": 65,
        "LDL Cholesterol - Direct": 100,
        "Triglycerides": 90,
        "High Sensitivity C-Reactive Protein (HS-CRP)": 0.5,
        "Homocysteine": 10,
        "Uric Acid": 5.0,
    }
    classification = classify_patient(report_values, {"gender": "male"})

    risk = calculate_overall_risk(
        classification["complications"],
        None,
        CONFIG,
        "male",
        report_values,
    )

    assert risk >= 4.0


def test_critical_glucose_markers_set_high_risk_floor():
    report_values = {
        "HbA1c": 10.0,
        "FASTING BLOOD SUGAR(GLUCOSE)": 205,
    }
    classification = classify_patient(report_values, {"gender": "female"})

    risk = calculate_overall_risk(
        classification["complications"],
        None,
        CONFIG,
        "female",
        report_values,
    )

    assert risk >= 7.0
