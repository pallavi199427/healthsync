from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class MealsUpsertItem(BaseModel):
    """
    Upsert a single meal log.
    """
    model_config = ConfigDict(extra="forbid")

    meal_id: str = Field(..., min_length=1, max_length=100)
    ts: datetime
    tag: Optional[str] = Field(None, max_length=40)
    imageUrl: Optional[str] = Field(None, max_length=2048)
    note: Optional[str] = Field(None, max_length=2000)


class MealNutrientItem(BaseModel):
    """
    Upsert a nutrient for an existing meal.
    """
    model_config = ConfigDict(extra="forbid")

    nutrient: str = Field(..., min_length=1, max_length=100)
    unit: Optional[str] = Field(None, max_length=32)
    value: float


class FoodItemDetail(BaseModel):
    """
    Detailed information about an individual food item from AI analysis.
    """
    model_config = ConfigDict(extra="allow")

    name: str = Field(..., min_length=1, max_length=500, description="Food item name")
    count_or_servings: Optional[str] = Field(None, max_length=250, description="Count or serving size description")
    estimated_calories: Optional[float] = Field(None, ge=0, description="Estimated calories for this item")
    estimated_grams: Optional[float] = Field(None, ge=0, description="Estimated weight in grams")
    confidence_level: Optional[str] = Field(None, max_length=50, description="Confidence level: High, Medium, Low")
    preparation_notes: Optional[str] = Field(None, max_length=1000, description="How the food was prepared")
    nutritional_highlights: Optional[str] = Field(None, max_length=1000, description="Key nutritional information")
    calorie_range: Optional[dict] = Field(None, description="Min/max calorie range")
    portion_assessment: Optional[str] = Field(None, max_length=1000, description="Notes about portion sizing")


class UpsertMealNutrientsRequest(BaseModel):
    """
    Request body for upserting meal nutrients with optional food item details.
    """
    model_config = ConfigDict(extra="forbid")

    items: list[MealNutrientItem] = Field(..., description="List of aggregate nutrients for the meal")
    food_items: Optional[list[FoodItemDetail]] = Field(None, description="Detailed list of individual food items")


class MealNutrients(BaseModel):
    """Nutrient breakdown for a meal"""
    calories: Optional[float] = None
    protein_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fiber_g: Optional[float] = None
    sugar_g: Optional[float] = None
    fat_g: Optional[float] = None
    sat_fat_g: Optional[float] = None
    unsat_fat_g: Optional[float] = None


class MealDetailResponse(BaseModel):
    """Complete meal details with nutrients and food items (GET response)"""
    meal_id: str
    user_id: str
    timestamp: datetime = Field(..., description="UTC timestamp of the meal")
    date_yyyymmdd: int
    tag: Optional[str] = None
    image_url: Optional[str] = None
    note: Optional[str] = None
    is_processed: bool = Field(..., description="Whether AI analysis has been completed")
    nutrients: MealNutrients
    food_items: Optional[list[FoodItemDetail]] = None
    service: Optional[str] = Field(None, description="AI service used for analysis (e.g., OpenAI)")
    meal_updated_at: datetime


class MealsListResponse(BaseModel):
    """Response for GET /v1/nutrition/meals"""
    meals: list[MealDetailResponse]
    total_count: int
    query: dict = Field(..., description="Echo of query parameters used")
