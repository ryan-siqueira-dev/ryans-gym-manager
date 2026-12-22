import { accountKey } from './draft.ts';
import { api } from './api.ts';
import type { AppState, BarcodeProduct, Food } from './types.ts';

type Cache = Record<string, BarcodeProduct>;

function storageKey() {
  return `ryansgym:barcode-products:${accountKey()}`;
}

function readCache(): Cache {
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function cachedBarcodeProduct(barcode: string): BarcodeProduct | undefined {
  return readCache()[barcode];
}

export function cacheBarcodeProduct(product: BarcodeProduct, owner = accountKey()) {
  if (owner !== accountKey()) return;
  const key = storageKey();
  const cache = readCache();
  cache[product.barcode] = product;
  try { localStorage.setItem(key, JSON.stringify(cache)); } catch { /* cache is optional */ }
}

function applyProduct(food: Food, product: BarcodeProduct): Food {
  const per100 = product.per100 ?? {};
  const grams = food.grams;
  const scale = (amount: number) => Math.round(amount * grams) / 100;
  const complete = ['kcal', 'carbs', 'protein', 'fat'].every((key) => per100[key as keyof typeof per100] !== undefined);
  return {
    ...food,
    name: product.name || food.name,
    barcode: product.barcode || food.barcode,
    source: 'open-food-facts',
    per100,
    kcal: complete ? scale(per100.kcal!) : 0,
    carbs: complete ? scale(per100.carbs!) : 0,
    protein: complete ? scale(per100.protein!) : 0,
    fat: complete ? scale(per100.fat!) : 0,
    barcodePending: undefined,
    needsReview: !complete,
  };
}

/** Resolves previously scanned products without changing state when no lookup succeeds. */
export async function resolveBarcodes(state: AppState): Promise<AppState> {
  const pending = [...new Set(state.meals.flatMap((meal) => meal.items
    .filter((food) => food.barcodePending && food.barcode)
    .map((food) => food.barcode!)))];
  if (!pending.length) return state;

  let changed = false;
  const products = new Map<string, BarcodeProduct>();
  const missing = new Set<string>();
  await Promise.all(pending.map(async (barcode) => {
    const cached = cachedBarcodeProduct(barcode);
    if (cached) { products.set(barcode, cached); return; }
    const owner = accountKey();
    try {
      const product = await api<BarcodeProduct>('food-products/' + encodeURIComponent(barcode));
      if (owner !== accountKey()) return;
      cacheBarcodeProduct(product, owner);
      products.set(barcode, product);
    } catch (error) {
      if (error instanceof Error && 'status' in error && error.status === 404) {
        missing.add(barcode);
      }
    }
  }));

  if (!products.size && !missing.size) return state;
  const meals = state.meals.map((meal) => {
    let itemsChanged = false;
    const items = meal.items.map((food) => {
      const product = food.barcode ? products.get(food.barcode) : undefined;
      if (!food.barcodePending) return food;
      if (!product && food.barcode && missing.has(food.barcode)) {
        itemsChanged = true;
        return { ...food, barcodePending: false, needsReview: true };
      }
      if (!product) return food;
      itemsChanged = true;
      return applyProduct(food, product);
    });
    if (!itemsChanged) return meal;
    changed = true;
    return { ...meal, items };
  });
  return changed ? { ...state, meals } : state;
}
