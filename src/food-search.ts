import type { MacroValues } from './types';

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
