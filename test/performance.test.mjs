import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exerciseOptions,
  overallPerformance,
  exercisePoints,
  inPeriod,
  summarize,
  weightPoints,
} from '../src/performance-data.ts';

test('weight points are ascending and deduplicate dates by latest entry', () => {
  assert.deepEqual(weightPoints([
    { date: '2026-05-03', kg: 71 },
    { date: '2026-05-01', kg: 70 },
    { date: '2026-05-03', kg: 71.5 },
  ]), [
    { date: '2026-05-01', value: 70 },
    { date: '2026-05-03', value: 71.5 },
  ]);
});

test('exercise options merge IDs and capitalization by normalized exercise name', () => {
  assert.deepEqual(exerciseOptions([
    { date: '2026-05-01', id: 'old', name: 'Supino reto', series: [] },
    { date: '2026-05-08', id: 'new', name: 'supino  reto', series: [] },
    { date: '2026-05-02', id: 'row', name: 'Remada', series: [] },
  ]), [
    { key: 'supino reto', name: 'Supino reto' },
    { key: 'remada', name: 'Remada' },
  ]);
});

test('exercise series produce daily best load, external-load volume and all-rep points', () => {
  const logs = [
    { date: '2026-05-01', id: 'old', name: 'Supino reto', series: [{ reps: 10, load: 20 }, { reps: 8, load: 25 }, { reps: 5, load: null }] },
    { date: '2026-05-08', id: 'new', name: 'supino  reto', series: [{ reps: 12, load: 25 }, { reps: 8, load: 30 }] },
    { date: '2026-05-10', id: 'new', name: 'Supino reto', series: [{ reps: 20, load: null }] },
  ];
  assert.deepEqual(exercisePoints(logs, 'supino reto'), {
    load: [{ date: '2026-05-01', value: 25 }, { date: '2026-05-08', value: 30 }],
    volume: [{ date: '2026-05-01', value: 400 }, { date: '2026-05-08', value: 540 }, { date: '2026-05-10', value: 0 }],
    reps: [{ date: '2026-05-01', value: 23 }, { date: '2026-05-08', value: 20 }, { date: '2026-05-10', value: 20 }],
    sessions: 3,
    sets: 6,
  });
});

test('periods include the exact cutoff date and exclude future dates', () => {
  const entries = ['2026-04-02', '2026-04-03', '2026-05-01', '2026-05-02'].map((date) => ({ date }));
  assert.deepEqual(inPeriod(entries, 30, '2026-05-02').map(({ date }) => date), ['2026-04-03', '2026-05-01', '2026-05-02']);
  assert.deepEqual(inPeriod(entries, 'all', '2026-05-02').map(({ date }) => date), ['2026-04-02', '2026-04-03', '2026-05-01', '2026-05-02']);
});

test('summary reports signed percentage change and best point', () => {
  assert.deepEqual(summarize([
    { date: '2026-05-02', value: 120 },
    { date: '2026-05-01', value: 100 },
  ]), {
    first: { date: '2026-05-01', value: 100 },
    latest: { date: '2026-05-02', value: 120 },
    best: { date: '2026-05-02', value: 120 },
    delta: 20,
    percent: 20,
    count: 2,
  });
  assert.equal(summarize([{ date: '2026-05-01', value: 0 }, { date: '2026-05-02', value: 10 }]).percent, null);
  assert.equal(summarize([{ date: '2026-05-01', value: 100 }, { date: '2026-05-02', value: 90 }]).percent, -10);
  assert.equal(summarize([]).latest, null);
});

test('overall performance indexes a fixed cohort of weighted and bodyweight exercises', () => {
  const logs = [
    { date: '2026-05-01', id: 'press-old', name: 'Supino', series: [{ reps: 5, load: 40 }] },
    { date: '2026-05-03', id: 'press-new', name: 'Supino', series: [{ reps: 5, load: 50 }] },
    { date: '2026-05-02', id: 'body', name: 'Flexão', series: [{ reps: 10, load: null }] },
    { date: '2026-05-04', id: 'body', name: 'Flexão', series: [{ reps: 20, load: null }] },
  ];
  assert.deepEqual(overallPerformance(logs), {
    exercises: 2,
    points: [
      { date: '2026-05-01', value: 100 },
      { date: '2026-05-02', value: 100 },
      { date: '2026-05-03', value: 112.5 },
      { date: '2026-05-04', value: 162.5 },
    ],
  });
});

test('new exercises join the fixed cohort at their baseline and flat records do not affect earlier progress', () => {
  const logs = [
    { date: '2026-05-01', id: 'a', name: 'Agachamento', series: [{ reps: 8, load: 60 }] },
    { date: '2026-05-02', id: 'a', name: 'Agachamento', series: [{ reps: 8, load: 90 }] },
    { date: '2026-05-02', id: 'b', name: 'Remada', series: [{ reps: 8, load: 30 }] },
    { date: '2026-05-03', id: 'a', name: 'Agachamento', series: [{ reps: 8, load: 120 }] },
    { date: '2026-05-03', id: 'b', name: 'Remada', series: [{ reps: 8, load: 30 }] },
  ];
  assert.deepEqual(overallPerformance(logs), {
    exercises: 2,
    points: [
      { date: '2026-05-01', value: 100 },
      { date: '2026-05-02', value: 125 },
      { date: '2026-05-03', value: 150 },
    ],
  });
});

test('overall performance excludes exercises with only one usable record', () => {
  const logs = [
    { date: '2026-05-01', id: 'a', name: 'Supino', series: [{ reps: 8, load: 40 }] },
    { date: '2026-05-01', id: 'b', name: 'Flexão', series: [{ reps: 12, load: null }] },
  ];
  assert.deepEqual(overallPerformance(logs), { points: [], exercises: 0 });
});
