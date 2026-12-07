import test from 'node:test';
import assert from 'node:assert/strict';
import { searchUsdaFoods } from '../usda-food.mjs';

const nutrients = [
  { nutrientId: 1008, value: 130 },
  { nutrientId: 1005, value: 28 },
  { nutrientId: 1003, value: 2.7 },
  { nutrientId: 1004, value: 0.3 },
];

test('translates common Portuguese food terms and requests generic USDA records', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url: String(url), options };
    return Response.json({ foods: [{ fdcId: 10, description: 'Rice, white, cooked', dataType: 'SR Legacy', foodNutrients: nutrients }] });
  };
  const foods = await searchUsdaFoods('arroz branco cozido', 'test-secret', fetchImpl);
  assert.match(request.url, /^https:\/\/api\.nal\.usda\.gov\/fdc\/v1\/foods\/search\?api_key=/);
  assert.equal(new URL(request.url).searchParams.get('api_key'), 'test-secret');
  assert.deepEqual(JSON.parse(request.options.body).dataType, ['Foundation', 'SR Legacy', 'Survey (FNDDS)']);
  assert.match(JSON.parse(request.options.body).query, /rice/i);
  assert.deepEqual(foods, [{
    id: 'usda:10', name: 'Rice, white, cooked',
    sourceUrl: 'https://fdc.nal.usda.gov/food-details/10/nutrients',
    per100: { kcal: 130, carbs: 28, protein: 2.7, fat: 0.3 },
  }]);
});

test('prioritizes Foundation and SR Legacy records and excludes branded or incomplete foods', async () => {
  const foods = await searchUsdaFoods('apple', 'key', async () => Response.json({ foods: [
    { fdcId: 1, description: 'Apple, branded snack', dataType: 'Branded', foodNutrients: nutrients },
    { fdcId: 2, description: 'Apple, table, with skin', dataType: 'SR Legacy', foodNutrients: nutrients },
    { fdcId: 3, description: 'Apple, raw', dataType: 'Foundation', foodNutrients: nutrients },
    { fdcId: 4, description: 'Apple, missing values', dataType: 'Foundation', foodNutrients: nutrients.slice(1) },
  ] }));
  assert.deepEqual(foods.map((food) => food.id), ['usda:3', 'usda:2']);
});

test('returns no results for blank query and caps complete results at eight', async () => {
  let called = false;
  assert.deepEqual(await searchUsdaFoods('  ', 'key', async () => { called = true; }), []);
  assert.equal(called, false);
  const records = Array.from({ length: 10 }, (_, index) => ({
    fdcId: index + 1, description: `Food ${index + 1}`, dataType: 'Foundation', foodNutrients: nutrients,
  }));
  const results = await searchUsdaFoods('food', 'key', async () => Response.json({ foods: records }));
  assert.equal(results.length, 8);
});

test('reports missing API credentials without making a request', async () => {
  let called = false;
  await assert.rejects(searchUsdaFoods('apple', '', async () => { called = true; }), /USDA_API_KEY/);
  assert.equal(called, false);
});

test('does not include secret credentials in HTTP errors', async () => {
  await assert.rejects(searchUsdaFoods('apple', 'private-key', async () => new Response('unavailable', { status: 503 })),
    (error) => error.message.includes('USDA') && !error.message.includes('private-key'));
});

test('sanitizes network errors that might contain the API key', async () => {
  await assert.rejects(searchUsdaFoods('apple', 'private-key', async () => {
    throw new Error('request failed for https://api.nal.usda.gov?api_key=private-key');
  }), (error) => error.message.includes('conectar') && !error.message.includes('private-key'));
});

test('reports request timeouts without disclosing request details', async () => {
  await assert.rejects(searchUsdaFoods('apple', 'key', async () => {
    const error = new Error('timed out');
    error.name = 'TimeoutError';
    throw error;
  }), /tempo limite/);
});
