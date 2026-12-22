import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, mergeStates } from '../src/merge.ts';

const date = '2026-12-21';
const log = { date, id: 'bench', name: 'Supino', series: [{ load: 75, reps: 10 }] };
const training = (load, reps = 10) => ({ ...emptyState, sets: [{ ...log, series: [{ load, reps }] }] });

test('combina treinos e refeições em aparelhos diferentes sem duplicar na repetição', () => {
  const local = training(80);
  const remote = { ...emptyState, meals: [{ date, id: 'a', name: 'Almoço', items: [] }] };
  const result = mergeStates(emptyState, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.state, { ...local, meals: remote.meals });
  assert.deepEqual(mergeStates(emptyState, local, result.state), result);
});

test('combina carga e repetições modificadas separadamente', () => {
  const base = training(75);
  const result = mergeStates(base, training(80), training(75, 11));
  assert.deepEqual(result, { state: training(80, 11), conflicts: [] });
});

test('preserva versões de cada campo incompatível até a decisão', () => {
  const args = [training(75), training(80, 8), training(85, 9)];
  const { conflicts } = mergeStates(...args);
  assert.equal(conflicts.length, 2);
  assert.match(conflicts[0].label, /Supino.*Série 1.*Carga/);
  const first = { [conflicts[0].key]: 'remote' };
  const second = mergeStates(...args, first);
  assert.deepEqual(second.conflicts, [conflicts[1]]);
  const done = mergeStates(...args, { ...first, [conflicts[1].key]: 'local' });
  assert.deepEqual(done, { state: training(85, 8), conflicts: [] });
});

test('exclusão e edição concorrente não recriam registros silenciosamente', () => {
  const args = [training(75), emptyState, training(85)];
  const { conflicts } = mergeStates(...args);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].local, undefined);
  assert.deepEqual(mergeStates(...args, { [conflicts[0].key]: 'local' }).state.sets, []);
});

test('mesma data admite medidas diferentes e detecta pesos conflitantes', () => {
  const left = { ...emptyState, measurements: [{date, arm: 40}], weights: [{date, kg: 77}] };
  const right = { ...emptyState, measurements: [{date, waist: 88}], weights: [{date, kg: 78}] };
  const { state, conflicts } = mergeStates(emptyState, left, right);
  assert.deepEqual(state.measurements, [{date, arm: 40, waist: 88}]);
  assert.equal(conflicts.length, 1);
});

test('refeição fixa criada em dois aparelhos aparece uma vez no dia', () => {
  const meal = { date, planMealId: 'fixed', name: 'Almoço', items: [] };
  const a = { ...emptyState, meals: [{...meal, id: 'a'}] };
  const b = { ...emptyState, meals: [{...meal, id: 'b'}] };
  const result = mergeStates(emptyState, a, b);
  assert.equal(result.state.meals.length, 1);
  assert.deepEqual(result.conflicts, []);
});

test('remoção de uma série não transfere a carga de outra série pelo índice', () => {
  const base = training(75);
  base.sets[0].series.push({ load: 90, reps: 8 });
  const edited = structuredClone(base);
  edited.sets[0].series[0].load = 85;
  assert.equal(mergeStates(base, training(90, 8), edited).conflicts.length, 1);
});
