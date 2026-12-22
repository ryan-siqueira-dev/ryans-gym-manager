import test from 'node:test';
import assert from 'node:assert/strict';
import { recentFoods, favoriteFoodKey, findFavoriteByBarcode, findFoods, scaleAvailableNutrients, scalePortion, upsertFavoriteFood } from '../src/food-search.ts';

test('searches ingredients by accent-insensitive name and alias, preserving preparation choices', () => {
  const cooked = { name: 'Arroz polido, cozido', aliases: ['arroz branco'] };
  const raw = { name: 'Arroz polido, cru', aliases: ['arroz branco'] };
  const beans = { name: 'Feijão preto, cozido' };
  const foods = [cooked, raw, beans];
  assert.deepEqual(findFoods(foods, 'arroz branco'), [cooked, raw]);
  assert.deepEqual(findFoods(foods, 'feijao cozido'), [beans]);
  assert.deepEqual(findFoods(foods, ' '), []);
});

test('scales values from 100 grams without rounding whole calories or macros', () => {
  const per100 = { kcal: 124, carbs: 25.8, protein: 2.6, fat: 1 };
  assert.deepEqual(scalePortion(per100, 150), { kcal: 186, carbs: 38.7, protein: 3.9, fat: 1.5 });
});

test('scales only available nutrients and preserves a reported zero', () => {
  assert.deepEqual(scaleAvailableNutrients({ kcal: 200, protein: 0 }, 50), { kcal: 100, protein: 0 });
});

test('favorites update a matching food without duplicating it or changing the source item', () => {
  const original = { name: 'Feijão  preto', grams: 100, kcal: 80, carbs: 15, protein: 5, fat: 0 };
  const favoriteFoods = upsertFavoriteFood([], original);
  const updated = { ...original, name: 'FEIJAO preto', grams: 50, kcal: 40, carbs: 7.5, protein: 2.5 };
  assert.deepEqual(upsertFavoriteFood(favoriteFoods, updated), [updated]);
  assert.equal(original.grams, 100);
  assert.equal(favoriteFoodKey({ ...original, barcode: '012345678905' }), favoriteFoodKey({ ...updated, barcode: '0012345678905' }));
  assert.notEqual(favoriteFoodKey(original), favoriteFoodKey({ ...original, catalogId: 'beans' }));
});

test('ranks exact matches and complete words ahead of partial matches before limiting suggestions', () => {
  const partials = Array.from({ length: 8 }, (_, index) => ({ name: `Feijãozinho ${index}` }));
  const cooked = { name: 'Feijão preto, cozido' };
  const exact = { name: 'Feijão' };
  const alias = { name: 'Feijão carioca', aliases: ['feijão de caldo'] };
  const catalog = [...partials, cooked, exact, alias];
  assert.deepEqual(findFoods(catalog, 'feijao').slice(0, 3), [exact, cooked, alias]);
  assert.equal(findFoods(catalog, 'feijão').length, 8);
  assert.deepEqual(findFoods(catalog, 'feijao de caldo'), [alias]);
});

test('finds TACO foods by common names and scales the published cooked rice values', async () => {
  const { tacoFoodCatalog } = await import('../src/taco-food-data.ts');
  assert.equal(tacoFoodCatalog.length, 548);
  assert.equal(new Set(tacoFoodCatalog.map(({ id }) => id)).size, tacoFoodCatalog.length);
  const rice = findFoods(tacoFoodCatalog, 'arroz branco cozido')[0];
  assert.equal(rice?.id, 'taco-3');
  assert.equal(rice.sourceName, 'TACO');
  assert.deepEqual(scalePortion(rice.per100, 150), { kcal: 192, carbs: 42.15, protein: 3.75, fat: 0.3 });
  const beans = findFoods(tacoFoodCatalog, 'feijao preto cozido');
  assert.equal(beans[0]?.id, 'taco-567');
  assert.ok(!beans.some(({ id }) => id === 'taco-562'));
});

test('finds a saved barcode using equivalent zero-padded GTIN forms', () => {
  const food = { name: 'Whey', grams: 30, kcal: 120, carbs: 3, protein: 24, fat: 2, barcode: '0789891234567' };
  assert.equal(findFavoriteByBarcode([food], '789891234567'), food);
  assert.equal(findFavoriteByBarcode([food], '0789891234567'), food);
  assert.equal(findFavoriteByBarcode([food], '789891234568'), undefined);
});

test('recent foods reuse the latest portion per identity without sorting the diary in place', () => {
  const rice = { name: 'Arroz', catalogId: 'rice', grams: 100 };
  const fruit = { name: 'Maçã', grams: 80 };
  const meals = [
    { date: '2026-12-22', items: [rice, fruit] },
    { date: '2026-12-22', items: [{ ...rice, grams: 150 }, { ...rice, grams: 180 }] },
    { date: '2026-12-21', items: [{ name: 'maca', grams: 120 }] },
    { date: '2026-12-23', items: [{ ...rice, needsReview: true }, { ...fruit, barcodePending: true }] },
  ];
  const original = structuredClone(meals);
  assert.deepEqual(recentFoods(meals), [{ ...rice, grams: 180 }, fruit]);
  assert.deepEqual(meals, original);
  assert.deepEqual(recentFoods([]), []);
});
