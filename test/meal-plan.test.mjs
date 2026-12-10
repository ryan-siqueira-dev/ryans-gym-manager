import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMealPlan, mealTargetsForDay, suggestedFoodGrams } from '../src/meal-plan.ts';

const today = '2026-12-10';
const tomorrow = '2026-12-11';
const slots = ['Café', 'Almoço', 'Lanche', 'Jantar'].map((name, index) => ({ id: String(index + 1), name }));
const goal = { date: today, kcal: 2000, carbs: 200, protein: 100, fat: 80 };
const legacyState = { days: [], sets: [], weights: [], goals: [goal], meals: [] };

function food(carbs) {
  return { name: 'Alimento', grams: 100, carbs, protein: 0, fat: 0, kcal: carbs * 4 };
}

function entry(id, carbs, status) {
  return {
    id, date: today, name: slots.find(slot => slot.id === id)?.name ?? 'Avulsa',
    items: carbs ? [food(carbs)] : [],
    ...(status && { planMealId: id, status }),
  };
}

test('legacy states have no slots and plan changes preserve the previous day', () => {
  assert.equal(activeMealPlan(legacyState.mealPlans ?? [], today), undefined);
  const first = { date: today, meals: slots };
  const edited = { date: tomorrow, meals: slots.slice(1).reverse() };
  assert.equal(activeMealPlan([edited, first], today), first);
  assert.equal(activeMealPlan([first, edited], tomorrow), edited);
  assert.equal(activeMealPlan([first], '2026-12-09'), undefined);
});

test('divides each macro equally and redistributes a deficit, surplus or skipped meal', () => {
  assert.deepEqual(mealTargetsForDay(slots, [], goal)['1'], { carbs: 50, protein: 25, fat: 20, kcal: 500 });
  for (const [eaten, expected] of [[20, 60], [80, 40], [0, 200 / 3]]) {
    const targets = mealTargetsForDay(slots, [entry('1', eaten, eaten ? 'completed' : 'skipped')], goal);
    for (const slot of slots.slice(1)) assert.equal(targets[slot.id].carbs, expected);
    assert.equal(targets['2'].protein, 100 / 3);
  }
});

test('accounts for extra meals, the last slot, and a fully consumed daily goal', () => {
  const meals = [entry('1', 20, 'completed'), entry('2', 0, 'skipped'), entry('3', 70, 'completed'), entry('extra', 30)];
  assert.equal(mealTargetsForDay(slots, meals, goal)['4'].carbs, 80);
  assert.equal(mealTargetsForDay(slots, [...meals, entry('bonus', 90)], goal)['4'].carbs, 0);
  assert.deepEqual(mealTargetsForDay(slots, [...meals, entry('4', 80, 'completed')], goal), {});
});

test('an open meal already over its share leaves only the daily balance for other slots', () => {
  const targets = mealTargetsForDay(slots, [entry('1', 140, 'open')], goal);
  for (const slot of slots.slice(1)) assert.equal(targets[slot.id].carbs, 20);
});

test('suggests grams using the selected macro and the other items in the editor', () => {
  const per100 = { carbs: 20, protein: 10, fat: 0 };
  assert.equal(suggestedFoodGrams(per100, 'carbs', 50, 20), 150);
  assert.equal(suggestedFoodGrams(per100, 'protein', 25, 20), 50);
  assert.equal(suggestedFoodGrams(per100, 'carbs', 20, 21), 0);
  assert.equal(suggestedFoodGrams(per100, 'fat', 20, 0), undefined);
  assert.equal(suggestedFoodGrams({}, 'carbs', 50, 0), undefined);
});

test('adding one food keeps the assigned target stable until the meal is closed', () => {
  const targets = mealTargetsForDay(slots, [entry('1', 20, 'open')], goal);
  for (const slot of slots) assert.equal(targets[slot.id].carbs, 50);
});
