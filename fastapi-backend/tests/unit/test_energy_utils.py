"""Tests for src.energy_utils — pure extraction functions."""
from __future__ import annotations

from src.energy_utils import extract_energy_parameters, attach_meal_parameters


def test_extract_energy_parameters_full_row():
    row = {
        "date_yyyymmdd": 20250301,
        "updated_at": 1709251200,
        "protein_total_g": 80.5,
        "carbs_total_g": 200.0,
        "fat_total_g": 60.0,
        "energy_intake_total_kcal": 2000.0,
        "energy_expended_total_kcal": 2200.0,
        "energy_expended_active_kcal": 500.0,
        "energy_expended_basal_kcal": 1700.0,
        "steps_total": 8500,
        "hrv": 45.2,
    }
    result = extract_energy_parameters(row)
    assert result["date"] == 20250301
    assert result["protein"] == 80.5
    assert result["carbs"] == 200.0
    assert result["fats"] == 60.0
    assert result["intake_total"] == 2000.0
    assert result["burn_total"] == 2200.0
    assert result["burn_active"] == 500.0
    assert result["burn_basal"] == 1700.0
    assert result["steps_total"] == 8500
    assert result["hrv_avg"] == 45.2


def test_extract_energy_parameters_missing_fields():
    """Missing fields should default to 0 or None."""
    row = {}
    result = extract_energy_parameters(row)
    assert result["protein"] == 0
    assert result["carbs"] == 0
    assert result["fats"] == 0
    assert result["burn_active"] == 0
    assert result["burn_basal"] == 0
    assert result["steps_total"] == 0
    assert result["hrv_avg"] is None
    assert result["intake_total"] is None
    assert result["date"] is None


def test_extract_energy_parameters_none_values():
    """Explicit None values should be treated as 0 for numeric fields."""
    row = {
        "protein_total_g": None,
        "carbs_total_g": None,
        "fat_total_g": None,
        "energy_expended_active_kcal": None,
        "energy_expended_basal_kcal": None,
        "steps_total": None,
        "hrv": None,
    }
    result = extract_energy_parameters(row)
    assert result["protein"] == 0
    assert result["carbs"] == 0
    assert result["fats"] == 0
    assert result["burn_active"] == 0
    assert result["burn_basal"] == 0
    assert result["steps_total"] == 0
    assert result["hrv_avg"] is None


def test_attach_meal_parameters(capsys):
    params = {"date": 20250301}
    meals = [
        {"meal_id": "m1", "ts": "2025-03-01T08:00:00Z", "calories": 400, "protein_g": 20, "carbs_g": 50, "fat_g": 15},
        {"meal_id": "m2", "ts": "2025-03-01T12:30:00Z", "calories": None, "protein_g": None, "carbs_g": None, "fat_g": None},
    ]
    result = attach_meal_parameters(params, meals)
    assert len(result["meals"]) == 2
    assert result["meals"][0]["calories"] == 400
    assert result["meals"][0]["protein"] == 20
    assert result["meals"][1]["calories"] == 0  # None → 0
    assert result["meals"][1]["protein"] == 0


def test_attach_meal_parameters_empty_meals(capsys):
    params = {"date": 20250301}
    result = attach_meal_parameters(params, [])
    assert result["meals"] == []
