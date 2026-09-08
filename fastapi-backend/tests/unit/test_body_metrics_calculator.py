from __future__ import annotations

import pytest

from src.domain.body_metrics_calculator import (
    calculate_bmi,
    calculate_body_fat_percentage,
    calculate_vfa,
    compute_body_metrics,
)


def test_calculate_bmi():
    assert calculate_bmi(weight_kg=70, height_cm=175) == 22.86


def test_calculate_bmi_rejects_non_positive_values():
    with pytest.raises(ValueError, match="positive"):
        calculate_bmi(weight_kg=0, height_cm=175)


def test_calculate_body_fat_percentage_male():
    result = calculate_body_fat_percentage(
        gender="male",
        height_cm=175,
        neck_cm=38,
        waist_cm=85,
    )
    assert result == 16.94


def test_calculate_body_fat_percentage_female_requires_hip():
    assert calculate_body_fat_percentage(
        gender="female",
        height_cm=165,
        neck_cm=34,
        waist_cm=78,
    ) is None


def test_calculate_vfa_uses_goel_when_hip_available():
    vfa, risk, formula = calculate_vfa(
        age=55,
        gender="male",
        weight_kg=82,
        height_cm=170,
        waist_cm=95,
        hip_cm=100,
        neck_cm=40,
    )

    assert vfa == 151.7
    assert risk == "High Risk"
    assert formula == "Goel"


def test_calculate_vfa_uses_liu_when_hip_missing():
    vfa, risk, formula = calculate_vfa(
        age=55,
        gender="male",
        weight_kg=82,
        height_cm=170,
        waist_cm=95,
        neck_cm=40,
    )

    assert vfa == 0
    assert risk == "Low Risk"
    assert formula == "Liu"


def test_compute_body_metrics_returns_all_calculated_fields():
    result = compute_body_metrics(
        weight_kg=82,
        height_cm=170,
        neck_cm=40,
        waist_cm=95,
        hip_cm=100,
        gender="male",
        age=55,
    )

    assert result.bmi == 28.37
    assert result.body_fat_percentage == 23.63
    assert result.vfa_cm2 == 151.7
    assert result.vfa_risk_category == "High Risk"
    assert result.vfa_formula_used == "Goel"
