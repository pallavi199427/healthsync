from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class ComputedBodyMetrics:
    bmi: Optional[float]
    body_fat_percentage: Optional[float]
    vfa_cm2: Optional[float]
    vfa_risk_category: Optional[str]
    vfa_formula_used: Optional[str]


def calculate_bmi(weight_kg: float, height_cm: float) -> float:
    weight_kg = float(weight_kg)
    height_cm = float(height_cm)

    if weight_kg <= 0 or height_cm <= 0:
        raise ValueError("Weight and height must be positive values")

    height_m = height_cm / 100.0
    return round(weight_kg / (height_m ** 2), 2)


def calculate_body_fat_percentage(
    gender: str,
    height_cm: float,
    neck_cm: Optional[float] = None,
    waist_cm: Optional[float] = None,
    hip_cm: Optional[float] = None,
) -> Optional[float]:
    if not gender or gender.lower() not in ["male", "female"]:
        return None

    if not height_cm or height_cm <= 0:
        return None
    if not neck_cm or neck_cm <= 0:
        return None
    if not waist_cm or waist_cm <= 0:
        return None

    height_cm = float(height_cm)
    neck_cm = float(neck_cm)
    waist_cm = float(waist_cm)
    if hip_cm is not None:
        hip_cm = float(hip_cm)

    try:
        if gender.lower() == "male":
            if waist_cm <= neck_cm:
                return None
            body_fat = (
                495
                / (
                    1.0324
                    - 0.19077 * math.log10(waist_cm - neck_cm)
                    + 0.15456 * math.log10(height_cm)
                )
            ) - 450
        else:
            if not hip_cm or hip_cm <= 0:
                return None
            if (waist_cm + hip_cm) <= neck_cm:
                return None
            body_fat = (
                495
                / (
                    1.29579
                    - 0.35004 * math.log10(waist_cm + hip_cm - neck_cm)
                    + 0.22100 * math.log10(height_cm)
                )
            ) - 450

        if body_fat < 3 or body_fat > 50:
            return None

        return round(body_fat, 2)
    except (ValueError, ZeroDivisionError):
        return None


def calculate_vfa(
    age: Optional[int],
    gender: Optional[str],
    weight_kg: Optional[float],
    height_cm: Optional[float],
    waist_cm: Optional[float],
    hip_cm: Optional[float] = None,
    neck_cm: Optional[float] = None,
) -> tuple[Optional[float], Optional[str], Optional[str]]:
    if not all([age, gender, weight_kg, height_cm, waist_cm]):
        return None, None, None

    if gender.lower() not in ["male", "female"]:
        return None, None, None

    weight_kg = float(weight_kg)
    height_cm = float(height_cm)
    waist_cm = float(waist_cm)
    height_m = height_cm / 100.0
    bmi = weight_kg / (height_m ** 2)

    vfa = None
    formula_used = None

    if hip_cm is not None and hip_cm > 0:
        hip_cm = float(hip_cm)
        gender_code = 1 if gender.lower() == "male" else 2
        vfa = (
            -2.387
            + (0.169 * age)
            + (9.3418 * gender_code)
            + (5.7809 * bmi)
            - (4.4106 * hip_cm)
            + (4.342 * waist_cm)
        )
        formula_used = "Goel"
    elif neck_cm is not None and neck_cm > 0:
        neck_cm = float(neck_cm)
        if gender.lower() == "male":
            vfa = -273.6 + (3.48 * waist_cm) - (4.00 * neck_cm) + (1.41 * age)
        else:
            vfa = -187.6 + (3.05 * waist_cm) - (3.24 * neck_cm) + (0.88 * age)
        formula_used = "Liu"
    else:
        return None, None, None

    vfa = round(max(0, vfa), 1)
    if vfa < 100:
        risk_category = "Low Risk"
    elif vfa < 150:
        risk_category = "Moderate Risk"
    else:
        risk_category = "High Risk"

    return vfa, risk_category, formula_used


def compute_body_metrics(
    *,
    weight_kg: Optional[float],
    height_cm: Optional[float],
    neck_cm: Optional[float],
    waist_cm: Optional[float],
    hip_cm: Optional[float],
    gender: Optional[str],
    age: Optional[int],
) -> ComputedBodyMetrics:
    bmi = None
    if weight_kg and height_cm:
        bmi = calculate_bmi(weight_kg, height_cm)

    body_fat_percentage = None
    if gender and height_cm:
        body_fat_percentage = calculate_body_fat_percentage(
            gender=gender,
            height_cm=height_cm,
            neck_cm=neck_cm,
            waist_cm=waist_cm,
            hip_cm=hip_cm,
        )

    vfa_cm2, vfa_risk_category, vfa_formula_used = calculate_vfa(
        age=age,
        gender=gender,
        weight_kg=weight_kg,
        height_cm=height_cm,
        waist_cm=waist_cm,
        hip_cm=hip_cm,
        neck_cm=neck_cm,
    )

    return ComputedBodyMetrics(
        bmi=bmi,
        body_fat_percentage=body_fat_percentage,
        vfa_cm2=vfa_cm2,
        vfa_risk_category=vfa_risk_category,
        vfa_formula_used=vfa_formula_used,
    )

