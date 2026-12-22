import type { Goal, MacroValues, Meal, MealPlanVersion, PlannedMeal } from './types.ts';
import { number, totals } from './core.ts';

const macroKeys: (keyof MacroValues)[] = ['kcal', 'carbs', 'protein', 'fat'];

function allocateTargets(
  openMeals: readonly PlannedMeal[],
  consumedByMeal: ReadonlyMap<string | undefined, MacroValues>,
  key: keyof MacroValues,
  budget: number,
): Map<string, number> {
  const pending = [...openMeals];
  const allocations = new Map<string, number>();
  let remaining = Math.max(0, budget);

  while (pending.length) {
    const average = remaining / pending.length;
    const aboveAverage = pending.filter((meal) => (consumedByMeal.get(meal.id)?.[key] ?? 0) > average);
    if (!aboveAverage.length) {
      for (const meal of pending) allocations.set(meal.id, average);
      break;
    }

    for (const meal of aboveAverage) {
      const floor = consumedByMeal.get(meal.id)?.[key] ?? 0;
      allocations.set(meal.id, floor);
      remaining = Math.max(0, remaining - floor);
      pending.splice(pending.indexOf(meal), 1);
    }
  }

  return allocations;
}

export function activeMealPlan(versions: readonly MealPlanVersion[], date: string): MealPlanVersion | undefined {
  return [...versions]
    .filter((version) => version.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

export function mealTargetsForDay(
  plannedMeals: readonly PlannedMeal[],
  meals: readonly Meal[],
  goal: Goal | MacroValues | undefined,
): Record<string, MacroValues> {
  const openMeals = plannedMeals.filter((planned) => {
    const dailyMeal = meals.find((meal) => meal.planMealId === planned.id);
    return !dailyMeal || (dailyMeal.status ?? 'open') === 'open';
  });
  const standaloneMeals = meals.filter((meal) => !meal.planMealId);
  const completedMeals = meals.filter((meal) => meal.planMealId && meal.status === 'completed');
  const consumed = totals([...completedMeals, ...standaloneMeals]);
  const consumedByMeal = new Map(meals.map((meal) => [meal.planMealId, totals([meal])]));
  const allocatedByMacro = Object.fromEntries(macroKeys.map((key) => [key, allocateTargets(
    openMeals,
    consumedByMeal,
    key,
    (goal?.[key] ?? 0) - consumed[key],
  )]));

  return Object.fromEntries(openMeals.map(({ id }) => [id, macroKeys.reduce((target, key) => {
    target[key] = allocatedByMacro[key].get(id) ?? 0;
    return target;
  }, { kcal: 0, carbs: 0, protein: 0, fat: 0 } as MacroValues)]));
}

export function portionTargetForMeal(
  plannedMeals: readonly PlannedMeal[],
  mealsToday: readonly Meal[],
  goal: MacroValues | undefined,
  planMealId: string,
): MacroValues | undefined {
  if (!goal || plannedMeals.length < 2) return undefined;
  // The saved portion would set a floor on this meal's allocation and prevent reductions.
  // Count this meal only through the live editor values below.
  const otherMeals = mealsToday.filter((meal) => meal.planMealId !== planMealId);
  return mealTargetsForDay(plannedMeals, otherMeals, goal)[planMealId];
}

type PortionDraft = { id: string; needsReview?: boolean } & Partial<Record<keyof MacroValues, string>>;

export function otherFoodAmount(
  foods: readonly PortionDraft[],
  selectedId: string,
  macro: keyof MacroValues,
): number {
  return foods.reduce((sum, food) => {
    if (food.id === selectedId || food.needsReview) return sum;
    const amount = number(food[macro]);
    return amount > 0 ? sum + amount : sum;
  }, 0);
}

export function suggestedFoodGrams(
  per100: Partial<MacroValues>,
  macro: keyof MacroValues,
  target: number,
  consumed: number,
): number | undefined {
  const per100Amount = per100[macro];
  if (per100Amount === undefined || !Number.isFinite(per100Amount) || per100Amount <= 0) return undefined;
  return Math.max(0, target - consumed) * 100 / per100Amount;
}
