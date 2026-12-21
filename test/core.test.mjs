import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey, weekday, number, nutrients, totals, parseImport, parseWorkoutFiles, uid } from '../src/core.ts';

test('date keys use the calendar date in Sao Paulo', () => {
  assert.equal(dateKey(new Date('2026-12-07T01:00:00Z')), '2026-12-06');
  assert.equal(weekday('2026-12-06'), 0);
  assert.equal(weekday('2026-12-07'), 1);
});

test('number parses Brazilian decimals and rejects invalid values', () => {
  assert.equal(number('1.234,5'), 1234.5);
  assert.equal(number('12,75'), 12.75);
  assert.ok(Number.isNaN(number('texto')));
});

test('nutrients and totals cover daily energy and macros', () => {
  assert.deepEqual(nutrients.map(({ key }) => key), ['kcal', 'carbs', 'protein', 'fat']);
  assert.deepEqual(totals([
    { items: [{ kcal: 100, carbs: 10, protein: 4, fat: 2 }] },
    { items: [{ kcal: 250, carbs: 20, protein: 12, fat: 8 }] },
  ]), { kcal: 350, carbs: 30, protein: 16, fat: 10 });
});

test('imports validate JSON files for workout and goals', () => {
  const workout = { days: [{ day: 1, exercises: [{ name: 'Supino', sets: 3, reps: 10 }] }] };
  assert.deepEqual(parseImport(JSON.stringify(workout), 'workout'), workout);
  assert.deepEqual(parseImport('{"kcal":2000,"carbs":200,"protein":140,"fat":60}', 'goals'),
    { kcal: 2000, carbs: 200, protein: 140, fat: 60 });
  assert.throws(() => parseImport('{', 'goals'), /JSON/);
  assert.throws(() => parseImport('{"days":[]}', 'workout'), /dia/i);
  assert.throws(() => parseImport('{"kcal":0,"carbs":10,"protein":10,"fat":10}', 'goals'), /calorias/i);
});

test('generates record identifiers', () => {
  assert.match(uid(), /^[0-9a-f]{32}$/);
});

test('imports Portuguese workout files with repetition ranges and rest days', () => {
  const input = { semana: [
    { dia: 'terça-feira', descanso: false, exercicios: [
      { nome: 'Supino reto', series: 3, repeticoes: { min: 8, max: 12 } },
    ] },
    { dia: 'quarta-feira', descanso: true, exercicios: [] },
  ] };
  assert.deepEqual(parseImport(JSON.stringify(input), 'workout'), { days: [
    { day: 2, exercises: [{ name: 'Supino reto', sets: 3, reps: '8–12' }] },
    { day: 3, exercises: [] },
  ] });
});

test('imports only daily goals from a Portuguese diet plan', () => {
  const plan = {
    calorias_diarias_kcal: 2000,
    macronutrientes_diarios_aproximados_g: { carboidratos: 200, proteinas: 140, gorduras: 60 },
    refeicoes: [{ nome: 'Almoço' }],
  };
  assert.deepEqual(parseImport(JSON.stringify(plan), 'goals'), {
    kcal: 2000, carbs: 200, protein: 140, fat: 60,
  });
});

test('imports PPL and upper/lower plans with named workouts and repetition ranges', () => {
  // Synthetic fixture shaped like treino_ppl_upper_lower.json; no external file dependency.
  const plan = {
    nome: 'PPL + Upper/Lower',
    objetivo: 'Hipertrofia',
    dias_por_semana: 5,
    treinos: [
      {
        dia: 'Segunda-feira', nome: 'Push', musculos: ['Peito', 'Ombros'],
        exercicios: [
          { nome: 'Supino reto', series: 3, repeticoes: '8-12' },
          { nome: 'Elevação lateral', series: 2, repeticoes: '12-15' },
        ],
      },
      {
        dia: 'Quinta-feira', nome: 'Upper', musculos: ['Peito', 'Costas'],
        exercicios: [{ nome: 'Remada na máquina', series: 2, repeticoes: '10-12' }],
      },
      {
        dia: 'Sexta-feira', nome: 'Lower', musculos: ['Posteriores', 'Glúteos'],
        exercicios: [{ nome: 'Stiff com halteres', series: 3, repeticoes: '8-12' }],
      },
    ],
    descanso: { dias: ['Sábado', 'Domingo'], exercicios_compostos_segundos: '120-180' },
  };

  assert.deepEqual(parseImport(JSON.stringify(plan), 'workout'), { days: [
    { day: 1, exercises: [
      { name: 'Supino reto', sets: 3, reps: '8-12' },
      { name: 'Elevação lateral', sets: 2, reps: '12-15' },
    ] },
    { day: 4, exercises: [{ name: 'Remada na máquina', sets: 2, reps: '10-12' }] },
    { day: 5, exercises: [{ name: 'Stiff com halteres', sets: 3, reps: '8-12' }] },
    { day: 6, exercises: [] },
    { day: 0, exercises: [] },
  ] });

  assert.throws(() => parseImport(JSON.stringify({ treinos: [], descanso: { dias: ['Sábado', 'Domingo'] } }), 'workout'), /pelo menos um dia/i);
  const duplicateDays = { treinos: [
    { dia: 'segunda-feira', exercicios: [{ nome: 'Supino', series: 3, repeticoes: '8-12' }] },
    { dia: 'Segunda', exercicios: [{ nome: 'Remada', series: 3, repeticoes: '8-12' }] },
  ] };
  assert.throws(() => parseImport(JSON.stringify(duplicateDays), 'workout'), /uma vez/i);
  const invalidDay = { treinos: [
    { dia: 'Dia de Push', exercicios: [{ nome: 'Supino', series: 3, repeticoes: '8-12' }] },
  ] };
  assert.throws(() => parseImport(JSON.stringify(invalidDay), 'workout'), /dia da semana desconhecido/i);
  const restConflict = {
    treinos: [{ dia: 'segunda-feira', exercicios: [{ nome: 'Supino', series: 3, repeticoes: '8-12' }] }],
    descanso: { dias: ['Segunda-feira'] },
  };
  assert.throws(() => parseImport(JSON.stringify(restConflict), 'workout'), /uma vez/i);
});

test('imports files shaped like the attached PPLUL plan, including explicit rest days', () => {
  const plan = {
    nome: 'Treino PPLUL',
    treinos: [
      { dia: 'Segunda', tipo: 'Push', exercicios: [{ nome: 'Supino reto', series: 3, repeticoes: { min: 8, max: 10 } }] },
      { dia: 'Terça', tipo: 'Pull', exercicios: [{ nome: 'Remada', series: 3, repeticoes: { min: 8, max: 12 } }] },
      { dia: 'Quarta', tipo: 'Legs', exercicios: [{ nome: 'Agachamento', series: 3, repeticoes: { min: 6, max: 10 } }] },
      { dia: 'Quinta', tipo: 'Upper', exercicios: [{ nome: 'Supino inclinado', series: 2, repeticoes: { min: 8, max: 12 } }] },
      { dia: 'Sexta', tipo: 'Lower', exercicios: [{ nome: 'Terra romeno', series: 3, repeticoes: { min: 8, max: 12 } }] },
      { dia: 'Sábado', tipo: 'Descanso', exercicios: [] },
      { dia: 'Domingo', tipo: 'Descanso', exercicios: [] },
    ],
  };
  assert.deepEqual(parseImport(JSON.stringify(plan), 'workout').days.map(({ day, exercises }) => [day, exercises.length]),
    [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 0], [0, 0]]);
  assert.throws(() => parseImport(JSON.stringify({ treinos: [
    { dia: 'Sábado', tipo: 'Descanso', exercicios: [{ nome: 'Agachamento', series: 2, repeticoes: 10 }] },
  ] }), 'workout'), /descanso/i);
});

test('combines several named workout files and reports invalid or duplicate files', () => {
  const first = JSON.stringify({ treinos: [
    { dia: 'Segunda', tipo: 'Push', exercicios: [{ nome: 'Supino', series: 3, repeticoes: { min: 8, max: 10 } }] },
  ] });
  const second = JSON.stringify({ treinos: [
    { dia: 'Quinta', tipo: 'Upper', exercicios: [{ nome: 'Remada', series: 2, repeticoes: { min: 10, max: 12 } }] },
  ] });
  assert.deepEqual(parseWorkoutFiles([
    { name: 'push.json', text: first },
    { name: 'upper.json', text: second },
  ]), { days: [
    { day: 1, exercises: [{ name: 'Supino', sets: 3, reps: '8–10' }] },
    { day: 4, exercises: [{ name: 'Remada', sets: 2, reps: '10–12' }] },
  ] });
  assert.throws(() => parseWorkoutFiles([{ name: 'push.json', text: '{' }]), /push\.json/i);
  assert.throws(() => parseWorkoutFiles([
    { name: 'push.json', text: first },
    { name: 'upper.json', text: JSON.stringify({ treinos: [
      { dia: 'Segunda-feira', tipo: 'Upper', exercicios: [{ nome: 'Remada', series: 2, repeticoes: '10-12' }] },
    ] }) },
  ]), /segunda/i);
});

test('reads individual days and day lists without assuming empty workouts mean rest', () => {
  const day = { dia: 'Terça-feira', tipo: ' DESCANSO ', exercicios: [] };
  const expected = { days: [{ day: 2, exercises: [] }] };
  for (const input of [day, [day]]) {
    assert.deepEqual(parseImport(JSON.stringify(input), 'workout'), expected);
  }
  assert.throws(() => parseImport(JSON.stringify({ ...day, tipo: 'Pull' }), 'workout'), /exercício/);
  assert.throws(() => parseImport(JSON.stringify({ ...day, descanso: false }), 'workout'), /descanso/);
  const workout = { day: 3, exercises: [{ name: 'Remada', sets: 3, reps: 10 }] };
  for (const input of [workout, [workout]]) {
    assert.deepEqual(parseImport(JSON.stringify(input), 'workout'), { days: [workout] });
  }
});
