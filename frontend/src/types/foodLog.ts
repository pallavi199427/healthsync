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

// API Response types (from FastAPI)
export interface ApiMealResponse {
  meals: ApiMeal[];
}

export interface ApiMeal {
  meal_id: string;
  user_id: number;
  timestamp: string;
  date_yyyymmdd: number;
  tag: string | null;
  image_url: string;
  note: string | null;
  is_processed: boolean;
  nutrients: ApiNutrients;
  food_items: ApiFoodItem[];
  service: string | null;
  meal_updated_at: string;
}

interface ApiNutrients {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fiber_g: number | null;
  sugar_g: number | null;
  fat_g: number;
  sat_fat_g: number | null;
  unsat_fat_g: number | null;
}

export interface ApiFoodItem {
  name: string;
  calorie_range: {
    maximum: number;
    minimum: number;
  };
  estimated_grams: number;
  confidence_level: string;
  count_or_servings: string;
  preparation_notes: string;
  estimated_calories: number;
  portion_assessment: string;
  nutritional_highlights: string;
}
