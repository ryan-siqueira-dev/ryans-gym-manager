import test from 'node:test';
import assert from 'node:assert/strict';
import { selectDrafts } from '../src/draft.ts';
import { cacheBarcodeProduct, cachedBarcodeProduct, resolveBarcodes } from '../src/barcode-cache.ts';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

function stateFor(items) {
  return { days: [], sets: [], goals: [], meals: [{ id: 'meal', date: '2026-01-01', name: 'Almoço', items }], weights: [] };
}

function pendingFood(barcode) {
  return { name: `Produto ${barcode}`, grams: 50, kcal: 0, carbs: 0, protein: 0, fat: 0, barcode, barcodePending: true, needsReview: true };
}

test('resolves complete pending barcode data and scales macros for the recorded portion', async () => {
  const oldStorage = globalThis.localStorage;
  const oldFetch = globalThis.fetch;
  globalThis.localStorage = new MemoryStorage();
  selectDrafts('offline-test@example.com', '2026-01-01');
  globalThis.fetch = async () => new Response(JSON.stringify({ barcode: '123', name: 'Barra', per100: { kcal: 200, carbs: 30, protein: 20, fat: 5 } }), { status: 200 });
  try {
    const result = await resolveBarcodes(stateFor([pendingFood('123')]));
    assert.equal(result.meals[0].items[0].name, 'Barra');
    assert.deepEqual([result.meals[0].items[0].kcal, result.meals[0].items[0].carbs, result.meals[0].items[0].protein, result.meals[0].items[0].fat], [100, 15, 10, 2.5]);
    assert.equal(result.meals[0].items[0].barcodePending, undefined);
    assert.equal(result.meals[0].items[0].needsReview, false);
  } finally { globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});

test('leaves incomplete products at zero totals and marks them for review', async () => {
  const oldStorage = globalThis.localStorage;
  const oldFetch = globalThis.fetch;
  globalThis.localStorage = new MemoryStorage();
  selectDrafts('offline-test@example.com', '2026-01-01');
  globalThis.fetch = async () => new Response(JSON.stringify({ barcode: '456', name: 'Produto parcial', per100: { protein: 8 } }), { status: 200 });
  try {
    const result = await resolveBarcodes(stateFor([pendingFood('456')]));
    assert.deepEqual([result.meals[0].items[0].kcal, result.meals[0].items[0].carbs, result.meals[0].items[0].protein, result.meals[0].items[0].fat], [0, 0, 0, 0]);
    assert.equal(result.meals[0].items[0].needsReview, true);
    assert.equal(result.meals[0].items[0].barcodePending, undefined);
  } finally { globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});

test('marks missing products for manual review and keeps network failures unchanged', async () => {
  const oldStorage = globalThis.localStorage;
  const oldFetch = globalThis.fetch;
  globalThis.localStorage = new MemoryStorage();
  selectDrafts('offline-test@example.com', '2026-01-01');
  const state = stateFor([pendingFood('789')]);
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'missing' }), { status: 404 });
    const missing = await resolveBarcodes(state);
    assert.equal(missing.meals[0].items[0].barcodePending, false);
    assert.equal(missing.meals[0].items[0].needsReview, true);
    globalThis.fetch = async () => { throw new TypeError('offline'); };
    assert.equal(await resolveBarcodes(state), state);
  } finally { globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; }
});

test('keeps cached barcode products isolated by account', () => {
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = new MemoryStorage();
  try {
    selectDrafts('first@example.com', '2026-01-01');
    cacheBarcodeProduct({ barcode: '111', name: 'Primeiro', per100: {} });
    assert.equal(cachedBarcodeProduct('111').name, 'Primeiro');
    selectDrafts('second@example.com', '2026-01-01');
    assert.equal(cachedBarcodeProduct('111'), undefined);
  } finally { globalThis.localStorage = oldStorage; }
});
