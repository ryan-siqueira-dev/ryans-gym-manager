import type { Food, MacroValues } from './types';

type SearchableFood = { name: string; aliases?: readonly string[] };

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function findFoods<T extends SearchableFood>(catalog: readonly T[], query: string): T[] {
  const words = normalize(query).match(/[a-z0-9]+/g);
  if (!words) return [];
  const queryPhrase = words.join(' ');
  const exact: T[] = [];
  const wholeWords: T[] = [];
  const partial: T[] = [];
  for (const entry of catalog) {
    const phrases = [entry.name, ...(entry.aliases ?? [])].map((label) => normalize(label).match(/[a-z0-9]+/g) ?? []);
    const tokens = phrases.flat();
    if (phrases.some((phrase) => phrase.join(' ') === queryPhrase)) {
      exact.push(entry);
    } else if (words.every((word) => tokens.includes(word))) {
      wholeWords.push(entry);
    } else if (words.every((word) => tokens.some((token) => token.includes(word)))) {
      partial.push(entry);
    }
  }
  return [...exact, ...wholeWords, ...partial].slice(0, 8);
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

export function recentFoods(meals: readonly { date: string; items: Food[] }[]): Food[] {
  const seen = new Set<string>();
  const recent: Food[] = [];
  // Saves append the latest edit. Prefer the last portion on the same day.
  for (const meal of [...meals].reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    for (const food of [...meal.items].reverse()) {
      if (food.needsReview || food.barcodePending) continue;
      const key = favoriteFoodKey(food);
      if (seen.has(key)) continue;
      seen.add(key);
      recent.push(food);
    }
  }
  return recent;
}
