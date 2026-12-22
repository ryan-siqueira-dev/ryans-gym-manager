import type { Measurement } from './measurements';

export interface MacroValues {
  kcal: number;
  carbs: number;
  protein: number;
  fat: number;
}

export interface Goal extends MacroValues { date: string }
export interface Food extends MacroValues { name: string; grams: number; catalogId?: string; barcode?: string; source?: 'open-food-facts'; per100?: Partial<MacroValues>; barcodePending?: boolean; needsReview?: boolean }
export interface BarcodeProduct { barcode: string; name: string; per100: Partial<MacroValues> }
export interface FoodLabelAnalysis { name: string; per100: Partial<MacroValues> }
export type PlannedMealStatus = 'open' | 'completed' | 'skipped';
export interface PlannedMeal { id: string; name: string }
export interface MealPlanVersion { date: string; meals: PlannedMeal[] }
export interface Meal { id: string; date: string; name: string; items: Food[]; planMealId?: string; status?: PlannedMealStatus }
export interface Exercise { id: string; name: string; sets: number; reps: string | number }
export interface WorkoutDay { day: number; exercises: Exercise[] }
export interface Series { reps: number; load: number | null }
export interface WorkoutLog { date: string; id: string; name: string; series: Series[] }
export interface WeightEntry { date: string; kg: number }

export interface AppState {
  days: WorkoutDay[];
  sets: WorkoutLog[];
  goals: Goal[];
  meals: Meal[];
  mealPlans?: MealPlanVersion[];
  favoriteFoods?: Food[];
  measurements?: Measurement[];
  weights: WeightEntry[];
}

export interface SectionProps {
  state: AppState;
  today: string;
  save: (next: AppState) => Promise<boolean>;
}
