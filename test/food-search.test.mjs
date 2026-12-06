import test from 'node:test';
import assert from 'node:assert/strict';
import { findFoods, scalePortion } from '../src/food-search.ts';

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
