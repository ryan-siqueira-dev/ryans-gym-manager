import type { Food, MacroValues } from './types';

type SearchableFood = { name: string; aliases?: readonly string[] };

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function findFoods<T extends SearchableFood>(catalog: readonly T[], query: string): T[] {
  const words = normalize(query).match(/[a-z0-9]+/g);
  if (!words) return [];
  const matches = catalog.filter(({ name, aliases = [] }) => {
    const searchable = normalize([name, ...aliases].join(' '));
    return words.every((word) => searchable.includes(word));
  });
  return matches.slice(0, 8);
}

export function scalePortion({ kcal, carbs, protein, fat }: MacroValues, grams: number): MacroValues {
  const scale = (amount: number) => Math.round(amount * grams) / 100;
  return { kcal: scale(kcal), carbs: scale(carbs), protein: scale(protein), fat: scale(fat) };
}

export function scaleAvailableNutrients(per100: Partial<MacroValues>, grams: number): Partial<MacroValues> {
  const scaled: Partial<MacroValues> = {};
  for (const key of ['kcal', 'carbs', 'protein', 'fat'] as const) {
    const amount = per100[key];
    if (amount !== undefined) scaled[key] = Math.round(amount * grams) / 100;
  }
  return scaled;
}

export function favoriteFoodKey(food: Food): string {
  if (food.barcode) return 'barcode:' + food.barcode.padStart(13, '0');
  if (food.catalogId) return 'catalog:' + food.catalogId;
  return 'name:' + normalize(food.name.trim().replace(/\s+/g, ' '));
}

export function findFavoriteByBarcode(favorites: Food[], barcode: string): Food | undefined {
  const canonical = barcode.padStart(13, '0');
  return favorites.find((food) => food.barcode?.padStart(13, '0') === canonical);
}

export function upsertFavoriteFood(favorites: Food[], food: Food): Food[] {
  const key = favoriteFoodKey(food);
  return [...favorites.filter((entry) => favoriteFoodKey(entry) !== key), food];
}
