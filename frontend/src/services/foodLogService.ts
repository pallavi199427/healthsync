/**
 * Food Log Service
 * Business logic for food logging feature
 */

import {
  Meal,
  DailySummary,
  MealsResponse,
  ApiMealResponse,
  ApiFoodItem,
  FoodItem
} from '../types/foodLog';

/**
 * Format meal time to human-readable format
 */
export function formatMealTime(timestamp: string): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

/**
 * Determine meal period based on time
 */
export function getMealPeriod(timestamp: string): string {
  const hour = new Date(timestamp).getHours();

  if (hour >= 5 && hour < 11) return 'Breakfast';
  if (hour >= 11 && hour < 16) return 'Lunch';
  if (hour >= 16 && hour < 21) return 'Dinner';
  return 'Snack';
}

/**
 * Calculate macro percentages from nutrients
 */
export function getMacroPercentages(calories: number, proteinG: number, carbsG: number, fatG: number) {
  if (calories === 0) {
    return { proteinPercent: 0, carbsPercent: 0, fatPercent: 0 };
  }

  // Calories per gram: Protein=4, Carbs=4, Fat=9
  const proteinCal = proteinG * 4;
  const carbsCal = carbsG * 4;
  const fatCal = fatG * 9;
  const total = proteinCal + carbsCal + fatCal;

  // Prevent division by zero
  if (total === 0) {
    return { proteinPercent: 0, carbsPercent: 0, fatPercent: 0 };
  }

  return {
    proteinPercent: Math.round((proteinCal / total) * 100),
    carbsPercent: Math.round((carbsCal / total) * 100),
    fatPercent: Math.round((fatCal / total) * 100)
  };
}

/**
 * Calculate daily totals from meals
 */
export function calculateDailyTotals(meals: Meal[]): DailySummary {
  const totals = meals.reduce(
    (acc, meal) => ({
      calories: acc.calories + meal.nutrients.calories,
      protein: acc.protein + meal.nutrients.proteinG,
      carbs: acc.carbs + meal.nutrients.carbsG,
      fat: acc.fat + meal.nutrients.fatG,
      fiber: acc.fiber + (meal.nutrients.fiberG || 0)
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  const percentages = getMacroPercentages(
    totals.calories,
    totals.protein,
    totals.carbs,
    totals.fat
  );

  return {
    totalCalories: Math.round(totals.calories),
    totalProtein: Math.round(totals.protein),
    totalCarbs: Math.round(totals.carbs),
    totalFat: Math.round(totals.fat),
    totalFiber: Math.round(totals.fiber),
    ...percentages,
    mealCount: meals.length
  };
}

/**
 * Transform API food item to frontend format
 */
function transformFoodItem(apiFoodItem: ApiFoodItem): FoodItem {
  return {
    name: apiFoodItem.name,
    estimatedCalories: apiFoodItem.estimatedCalories,
    estimatedGrams: apiFoodItem.estimatedGrams,
    countOrServings: apiFoodItem.countOrServings,
    confidenceLevel: apiFoodItem.confidenceLevel as "High" | "Medium" | "Low",
    preparationNotes: apiFoodItem.preparationNotes,
    portionAssessment: apiFoodItem.portionAssessment,
    nutritionalHighlights: apiFoodItem.nutritionalHighlights,
    calorieRange: {
      minimum: apiFoodItem.calorieRange.minimum,
      maximum: apiFoodItem.calorieRange.maximum
    }
  };
}

/**
 * Transform API response to frontend format
 */
export function transformMealsResponse(apiResponse: ApiMealResponse): MealsResponse {
  const meals: Meal[] = apiResponse.meals.map(apiMeal => ({
    mealId: apiMeal.mealId,
    userId: apiMeal.userId,
    timestamp: apiMeal.timestamp,
    timeFormatted: formatMealTime(apiMeal.timestamp),
    mealPeriod: getMealPeriod(apiMeal.timestamp),
    imageUrl: apiMeal.imageUrl,
    isProcessed: apiMeal.isProcessed,
    note: apiMeal.note,
    nutrients: {
      calories: apiMeal.nutrients?.calories || 0,
      proteinG: apiMeal.nutrients?.proteinG || 0,
      carbsG: apiMeal.nutrients?.carbsG || 0,
      fiberG: apiMeal.nutrients?.fiberG || 0,
      sugarG: apiMeal.nutrients?.sugarG || 0,
      fatG: apiMeal.nutrients?.fatG || 0,
      satFatG: apiMeal.nutrients?.satFatG || 0,
      unsatFatG: apiMeal.nutrients?.unsatFatG || 0
    },
    foodItems: apiMeal.foodItems ? apiMeal.foodItems.map(transformFoodItem) : [],
    service: apiMeal.service,
    updatedAt: apiMeal.mealUpdatedAt
  }));

  const dailySummary = calculateDailyTotals(meals);

  return { meals, dailySummary };
}

/**
 * Format date to YYYYMMDD format for API
 */
export function formatDateForApi(date: Date): number {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return parseInt(`${year}${month}${day}`);
}

/**
 * Format date for display
 */
export function formatDateForDisplay(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}
