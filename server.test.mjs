import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAppServer } from './server.mjs';

async function withServer(run, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'gym-manager-'));
  const server = createAppServer({ dbPath: join(directory, 'test.sqlite'), ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(origin);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
}

test('registers, authenticates, stores state with revision checks, and logs out', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'me@example.com', password: 'a-strong-password' }),
    });
    assert.equal(register.status, 201);
    const cookie = register.headers.get('set-cookie').split(';')[0];

    const session = await fetch(`${origin}/api/session`, { headers: { cookie } });
    assert.deepEqual(await session.json(), { user: { email: 'me@example.com' } });

    const initial = await fetch(`${origin}/api/state`, { headers: { cookie } });
    assert.deepEqual(await initial.json(), { state: null, revision: 0 });

    const saved = await fetch(`${origin}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ state: { goals: { protein: 120 } }, revision: 0 }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { state: { goals: { protein: 120 } }, revision: 1 });

    const conflict = await fetch(`${origin}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ state: {}, revision: 0 }),
    });
    assert.equal(conflict.status, 409);

    const logout = await fetch(`${origin}/api/logout`, {
      method: 'POST', headers: { origin, cookie },
    });
    assert.equal(logout.status, 204);
    const afterLogout = await fetch(`${origin}/api/state`, { headers: { cookie } });
    assert.equal(afterLogout.status, 401);
  });
});

test('rejects cross-origin state writes', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'me@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${origin}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'https://attacker.example', cookie },
      body: JSON.stringify({ state: {}, revision: 0 }),
    });
    assert.equal(response.status, 403);
  });
});

test('does not invent nutrition values when the AI service is unavailable', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'me@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${origin}/api/nutrition`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ food: 'banana', grams: 100 }),
    });
    assert.equal(response.status, 503);
  });
});

test('returns provider nutrition totals for the requested gram amount', async () => {
  const priorKey = process.env.AI_API_KEY;
  const priorModel = process.env.AI_MODEL;
  const priorBase = process.env.AI_BASE_URL;
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL = 'nutrition-test-model';
  process.env.AI_BASE_URL = 'https://ai.example/v1/';
  try {
    await withServer(async (origin) => {
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'me@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      const response = await fetch(`${origin}/api/nutrition`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, cookie },
        body: JSON.stringify({ food: 'aveia', grams: 40 }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        name: 'Aveia', kcal: 156, protein: 6.8, carbs: 26.5, fat: 2.8, confidence: 'high',
      });
    }, {
      fetchImpl: async (url, options) => {
        assert.equal(url, 'https://ai.example/v1/chat/completions');
        assert.equal(options.headers.authorization, 'Bearer test-key');
        assert.equal(JSON.parse(options.body).model, 'nutrition-test-model');
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({
            name: 'Aveia', kcal: 156, protein: 6.8, carbs: 26.5, fat: 2.8, confidence: 'high',
          }) } }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    });
  } finally {
    if (priorKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = priorKey;
    if (priorModel === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = priorModel;
    if (priorBase === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = priorBase;
  }
});

test('serves the built React client and stylesheet', async () => {
  await withServer(async (origin) => {
    const page = await fetch(origin);
    assert.match(await page.text(), /<script type="module" src="\/assets\/ryansgym\.js"/);
    for (const [asset, type] of [['ryansgym.js', /^text\/javascript/], ['ryansgym.css', /^text\/css/]]) {
      const response = await fetch(`${origin}/assets/${asset}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), type);
    }
  });
});
