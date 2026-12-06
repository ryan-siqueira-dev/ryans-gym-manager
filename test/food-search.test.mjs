import test from 'node:test';
import assert from 'node:assert/strict';
import { favoriteFoodKey, findFavoriteByBarcode, findFoods, scaleAvailableNutrients, scalePortion, upsertFavoriteFood } from '../src/food-search.ts';

test('searches ingredients by accent-insensitive name and alias, preserving preparation choices', () => {
  const cooked = { name: 'Arroz polido, cozido', aliases: ['arroz branco'] };
  const raw = { name: 'Arroz polido, cru', aliases: ['arroz branco'] };
  const beans = { name: 'Feijão preto, cozido' };
  const foods = [cooked, raw, beans];
  assert.deepEqual(findFoods(foods, 'arroz branco'), [cooked, raw]);
  assert.deepEqual(findFoods(foods, 'feijao cozido'), [beans]);
  assert.deepEqual(findFoods(foods, ' '), []);
});

test('recognizes a saved barcode with or without an EAN-13 leading zero', () => {
  const food = { name: 'Produto', barcode: '012345678905', grams: 85, kcal: 393, carbs: 53, protein: 8.8, fat: 0 };
  assert.equal(findFavoriteByBarcode([food], '0012345678905'), food);
  assert.equal(findFavoriteByBarcode([food], '7891079014295'), undefined);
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
