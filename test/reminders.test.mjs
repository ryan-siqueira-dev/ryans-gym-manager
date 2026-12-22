import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from '../db/store.mjs';
import { deliverReminders } from '../server.mjs';

test('agenda lembretes conforme dados e horário local, sem repetir entregas', async t => {
  const db = await createStore({ dbPath: ':memory:', databaseUrl: '' });
  t.after(() => db.close());
  const { id } = await db.registerUser('gym@example.com', 'fixture');
  const date = '2026-12-21';
  await db.setPushSubscription(id, { endpoint: 'https://example.com' });
  const categories = Object.fromEntries(['workout', 'meals', 'body', 'records', 'conflicts']
    .map(category => [category, { enabled: true, time: '12:01' }]));
  await db.setNotificationSettings(id, { categories, timezone: 'America/Sao_Paulo' });
  const state = {
    days: [{ day: 1, exercises: [{ name: 'Supino' }] }],
    mealPlans: [{ date, meals: [{ id: 'a' }] }],
    sets: [{ date, name: 'Supino', series: [{ load: 80 }] }],
  };
  await db.saveState(id, JSON.stringify(state), 0);
  await db.markNotificationConflict(id);
  const received = [];
  const send = async (_, message) => received.push(message.title);
  const run = (time, handler = send) => deliverReminders(db, new Date(time), handler);
  assert.equal(await run(date + 'T15:00:00Z'), 0);
  assert.equal(await run(date + 'T15:02:00Z', async () => { throw new Error('offline'); }), 0);
  assert.equal(await run(date + 'T15:03:00Z'), 5);
  assert.equal(new Set(received).size, 5);
  assert.equal(await run(date + 'T15:04:00Z'), 0);
  categories.body.enabled = false;
  await db.setNotificationSettings(id, { categories, timezone: 'America/Sao_Paulo' });
  await db.saveState(id, JSON.stringify({ ...state, meals: [{ date: '2026-12-22', planMealId: 'a', status: 'completed' }] }), 1);
  assert.equal(await run('2026-12-22T15:02:00Z'), 0);
});
