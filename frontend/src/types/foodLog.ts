/**
 * Food Log Types
 * Type definitions for the Food Log feature
 */

export interface Meal {
  mealId: string;
  userId: number;
  timestamp: string; // ISO 8601
  timeFormatted: string; // "10:42 AM"
  mealPeriod: string; // "Breakfast", "Lunch", "Dinner", "Snack"
  imageUrl: string;
  isProcessed: boolean;
  note: string | null;
  nutrients: Nutrients;
  foodItems: FoodItem[];
  service: string | null;
  updatedAt: string;
}

export interface Nutrients {
  calories: number;
  proteinG: number;
  carbsG: number;
  fiberG: number | null;
  sugarG: number | null;
  fatG: number;
  satFatG: number | null;
  unsatFatG: number | null;
}

export interface FoodItem {
  name: string;
  estimatedCalories: number;
  estimatedGrams: number;
  countOrServings: string;
  confidenceLevel: "High" | "Medium" | "Low";
  preparationNotes: string;
  portionAssessment: string;
  nutritionalHighlights: string;
  calorieRange: {
    minimum: number;
    maximum: number;
  };
}

export interface DailySummary {
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalFiber: number;
  proteinPercent: number; // Percentage of calories from protein
  carbsPercent: number; // Percentage of calories from carbs
  fatPercent: number; // Percentage of calories from fat
  mealCount: number;
}

export interface MealsResponse {
  meals: Meal[];
  dailySummary: DailySummary;
}

// API response types (as delivered by apiFetch, already camelCased at the
// API client boundary — see services/apiClient.ts's deepCamelCase)
export interface ApiMealResponse {
  meals: ApiMeal[];
}

export interface ApiMeal {
  mealId: string;
  userId: number;
  timestamp: string;
  dateYyyymmdd: number;
  tag: string | null;
  imageUrl: string;
  note: string | null;
  isProcessed: boolean;
  nutrients: ApiNutrients;
  foodItems: ApiFoodItem[];
  service: string | null;
  mealUpdatedAt: string;
}

interface ApiNutrients {
  calories: number;
  proteinG: number;
  carbsG: number;
  fiberG: number | null;
  sugarG: number | null;
  fatG: number;
  satFatG: number | null;
  unsatFatG: number | null;
}

export interface ApiFoodItem {
  name: string;
  calorieRange: {
    maximum: number;
    minimum: number;
  };
  estimatedGrams: number;
  confidenceLevel: string;
  countOrServings: string;
  preparationNotes: string;
  estimatedCalories: number;
  portionAssessment: string;
  nutritionalHighlights: string;
}
