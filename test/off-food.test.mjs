import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupBarcode } from '../off-food.mjs';

const productResponse = (product, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => ({ status: product ? 1 : 0, product }),
});

test('looks up a product and returns complete nutrition per 100 g', async () => {
  let requestedUrl;
  const food = await lookupBarcode('3017620422003', async (url) => {
    requestedUrl = url;
    return productResponse({
      product_name: 'Creme de avelã',
      product_name_pt: 'Creme de avelã',
      nutriments: {
        'energy-kcal_100g': 539,
        carbohydrates_100g: 57.5,
        proteins_100g: 6.3,
        fat_100g: 30.9,
      },
    });
  });

  assert.equal(requestedUrl, 'https://world.openfoodfacts.org/api/v2/product/3017620422003.json?fields=code,product_name,product_name_pt,product_name_en,nutriments');
  assert.deepEqual(food, {
    name: 'Creme de avelã',
    barcode: '3017620422003',
    sourceUrl: 'https://world.openfoodfacts.org/product/3017620422003',
    per100: { kcal: 539, carbs: 57.5, protein: 6.3, fat: 30.9 },
  });
});

test('returns null for an unknown product or incomplete nutrition', async () => {
  assert.equal(await lookupBarcode('3017620422003', async () => productResponse(null)), null);
  assert.equal(await lookupBarcode('3017620422003', async () => productResponse({
    product_name: 'Produto sem dados completos',
    nutriments: { 'energy-kcal_100g': 100, carbohydrates_100g: 10 },
  })), null);
});

test('rejects non numeric barcodes without calling the provider', async () => {
  let called = false;
  await assert.rejects(lookupBarcode('abc', async () => {
    called = true;
    return productResponse(null);
  }), /código de barras/i);
  assert.equal(called, false);
});

test('throws when the provider returns an HTTP error', async () => {
  await assert.rejects(lookupBarcode('3017620422003', async () => productResponse(null, 503)), /Open Food Facts.*503/i);
});
