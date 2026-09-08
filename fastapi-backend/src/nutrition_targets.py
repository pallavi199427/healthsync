"""
Nutrition Targets Module
Provides dynamic nutrition targets (basal burn, macros) with 3-tier fallback system:
1. user_protocols (JSONB) - highest priority
2. user_profiles (calculated BMR) - middle priority
3. hardcoded defaults - lowest priority
"""

import logging
from dataclasses import dataclass
from typing import Optional
import re

logger = logging.getLogger(__name__)


@dataclass
class NutritionTargets:
    """Nutrition targets for a user"""
    basal_burn_kcal: float
    projected_intake_kcal: float  # Daily calorie intake target
    protein_goal_g: float
    protein_target_g: float
    carbs_goal_g: float
    carbs_target_g: float
    fats_goal_g: float
    fats_target_g: float
    source: str  # "protocol" | "profile_calculated" | "defaults"


def _extract_from_protocol(protocol_json: dict) -> Optional[NutritionTargets]:
    """
    Extract nutrition targets from user_protocol JSONB.

    Priority 1: Parse from protocol data
    - RMR from patient.rmr (e.g., "2070 kcal")
    - Macros from mealPlan.dailySchedule[].nutritionalTargets
    """
    if not protocol_json:
        return None

    try:
        # Extract RMR (basal burn)
        patient = protocol_json.get("patient", {})
        rmr_str = patient.get("rmr", "")

        if not rmr_str:
            return None

        # Parse "2070 kcal" -> 2070.0
        rmr_match = re.search(r'(\d+(?:\.\d+)?)', rmr_str)
        if not rmr_match:
            return None

        basal_burn = float(rmr_match.group(1))

        # Extract macros from meal plan
        meal_plan = protocol_json.get("mealPlan", {})
        daily_schedule = meal_plan.get("dailySchedule", [])

        if not daily_schedule:
            return None

        # Sum nutritional targets from all meals
        total_protein = 0.0
        total_carbs = 0.0
        total_fats = 0.0
        total_calories = 0.0

        for meal in daily_schedule:
            targets = meal.get("nutritionalTargets", {})

            # Parse string values (e.g., "22" -> 22.0)
            protein = float(targets.get("protein", 0) or 0)
            carbs = float(targets.get("carbs", 0) or 0)
            fats = float(targets.get("fat", 0) or 0)

            # Try to get calories directly, or calculate from macros
            calories = targets.get("calories")
            if calories:
                total_calories += float(calories)
            else:
                # Calculate: protein(4 kcal/g) + carbs(4 kcal/g) + fats(9 kcal/g)
                total_calories += (protein * 4) + (carbs * 4) + (fats * 9)

            total_protein += protein
            total_carbs += carbs
            total_fats += fats

        # If no macros found, return None
        if total_protein == 0 and total_carbs == 0 and total_fats == 0:
            return None

        # If no calories calculated but we have macros, calculate from macros
        if total_calories == 0 and (total_protein > 0 or total_carbs > 0 or total_fats > 0):
            total_calories = (total_protein * 4) + (total_carbs * 4) + (total_fats * 9)

        # Use goal values as-is, target = goal + 10% buffer
        return NutritionTargets(
            basal_burn_kcal=basal_burn,
            projected_intake_kcal=round(total_calories, 1),
            protein_goal_g=total_protein,
            protein_target_g=total_protein * 1.1,  # 10% buffer
            carbs_goal_g=total_carbs,
            carbs_target_g=total_carbs * 1.1,
            fats_goal_g=total_fats,
            fats_target_g=total_fats * 1.1,
            source="protocol"
        )

    except (ValueError, TypeError, KeyError) as e:
        logger.warning(f"Error parsing protocol: {e}")
        return None


def _calculate_from_profile(profile: dict) -> Optional[NutritionTargets]:
    """
    Calculate nutrition targets from user_profile using Mifflin-St Jeor equation.

    Priority 2: Calculate BMR from height, weight, age, sex
    - BMR formula: Men = (10×weight) + (6.25×height) - (5×age) + 5
    -              Women = (10×weight) + (6.25×height) - (5×age) - 161
    - Macro distribution: Protein 25%, Carbs 45% (max 70g), Fats 30% (max 50g)
    - Caps: Carbs ≤ 70g, Fats ≤ 50g
    """
    if not profile:
        return None

    try:
        weight_kg = profile.get("weight_kg")
        height_cm = profile.get("height_cm")
        age = profile.get("age")
        sex = profile.get("sex", "").lower()

        # Validate required fields
        if not all([weight_kg, height_cm, age, sex]):
            return None

        # Convert to float
        weight_kg = float(weight_kg)
        height_cm = float(height_cm)
        age = int(age)

        # Mifflin-St Jeor BMR calculation
        base = (10 * weight_kg) + (6.25 * height_cm) - (5 * age)

        if sex in ['male', 'm', 'man']:
            bmr = base + 5
        elif sex in ['female', 'f', 'woman']:
            bmr = base - 161
        else:
            # Unknown gender, use average
            bmr = base - 78

        # Calculate macros from BMR
        # Protein: 25% of calories (4 kcal/g)
        protein_kcal = bmr * 0.25
        protein_g = protein_kcal / 4

        # Carbs: 45% of calories (4 kcal/g) - CAPPED at 70g
        carbs_kcal = bmr * 0.45
        carbs_g = carbs_kcal / 4
        carbs_g = min(carbs_g, 70.0)  # Cap at 70g maximum

        # Fats: 30% of calories (9 kcal/g) - CAPPED at 50g
        fats_kcal = bmr * 0.30
        fats_g = fats_kcal / 9
        fats_g = min(fats_g, 50.0)  # Cap at 50g maximum

        # Calculate projected intake from macros (for weight maintenance)
        # This gives the calorie intake that matches the calculated macros
        projected_intake = (protein_g * 4) + (carbs_g * 4) + (fats_g * 9)

        return NutritionTargets(
            basal_burn_kcal=round(bmr, 1),
            projected_intake_kcal=round(projected_intake, 1),
            protein_goal_g=round(protein_g, 1),
            protein_target_g=round(protein_g * 1.1, 1),  # 10% buffer
            carbs_goal_g=round(carbs_g, 1),
            carbs_target_g=round(carbs_g * 1.1, 1),
            fats_goal_g=round(fats_g, 1),
            fats_target_g=round(fats_g * 1.1, 1),
            source="profile_calculated"
        )

    except (ValueError, TypeError, KeyError) as e:
        logger.warning(f"Error calculating from profile: {e}")
        return None


def _get_defaults() -> NutritionTargets:
    """
    Return hardcoded default nutrition targets.

    Priority 3: Fallback defaults when no protocol or profile data available
    """
    # Calculate projected intake from default macros
    # Protein: 80g × 4 kcal/g = 320 kcal
    # Carbs: 50g × 4 kcal/g = 200 kcal
    # Fats: 30g × 9 kcal/g = 270 kcal
    # Total = 790 kcal (but we'll use a rounder number for defaults)

    return NutritionTargets(
        basal_burn_kcal=1500.0,
        projected_intake_kcal=1162.0,  # Common target for weight loss/maintenance
        protein_goal_g=80.0,
        protein_target_g=90.0,
        carbs_goal_g=50.0,
        carbs_target_g=60.0,
        fats_goal_g=30.0,
        fats_target_g=40.0,
        source="defaults"
    )


async def get_nutrition_targets(repo, user_id: str) -> NutritionTargets:
    """
    Get nutrition targets for a user with 3-tier fallback system.

    Fallback priority:
    1. user_protocols.user_protocol (JSONB) - if available and valid
    2. user_profiles (calculate BMR) - if height, weight, age, sex available
    3. Hardcoded defaults - always works

    Args:
        repo: Repository instance with database connection
        user_id: User ID to fetch targets for

    Returns:
        NutritionTargets with basal burn and macro goals/targets
    """

    # Priority 1: Try to get from user_protocols
    try:
        protocol = await repo.get_user_protocol(user_id)
        if protocol:
            targets = _extract_from_protocol(protocol)
            if targets:
                logger.debug(f"Using nutrition targets from protocol for user {user_id}")
                return targets
    except Exception as e:
        logger.warning(f"Error fetching protocol for user {user_id}: {e}")

    # Priority 2: Try to calculate from user_profiles
    try:
        profile = await repo.get_user_profile(user_id)
        if profile:
            targets = _calculate_from_profile(profile)
            if targets:
                logger.debug(f"Calculated nutrition targets from profile for user {user_id}")
                return targets
    except Exception as e:
        logger.warning(f"Error fetching profile for user {user_id}: {e}")

    # Priority 3: Return defaults
    logger.debug(f"Using default nutrition targets for user {user_id}")
    return _get_defaults()
