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

    const accountState = {
      goals: { protein: 120 },
      favoriteFoods: [{ name: 'Aveia', grams: 40, kcal: 156, carbs: 26.5, protein: 6.8, fat: 2.8 }],
    };
    const saved = await fetch(`${origin}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin, cookie },
      body: JSON.stringify({ state: accountState, revision: 0 }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { state: accountState, revision: 1 });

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

    const login = await fetch(`${origin}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'me@example.com', password: 'a-strong-password' }),
    });
    const nextCookie = login.headers.get('set-cookie').split(';')[0];
    const nextSessionState = await fetch(`${origin}/api/state`, { headers: { cookie: nextCookie } });
    assert.deepEqual(await nextSessionState.json(), { state: accountState, revision: 1 });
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

test('analyses a JPEG label with Gemini and returns only available zero-based per-100 nutrients', async () => {
  const previous = {
    key: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL,
  };
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  process.env.GEMINI_MODEL = 'gemini-label-test';
  try {
    await withServer(async (origin) => {
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'label@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      const response = await fetch(`${origin}/api/food-label`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, cookie },
        body: JSON.stringify({ image: '/9j/AA==' }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { name: 'Macarrão instantâneo', per100: { kcal: 81, carbs: 11, protein: 1.8 } });
    }, {
      fetchImpl: async (url, options) => {
        assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-label-test:generateContent');
        assert.equal(options.headers['x-goog-api-key'], 'gemini-test-key');
        assert.equal(options.headers['content-type'], 'application/json');
        assert.equal(options.signal.aborted, false);
        const request = JSON.parse(options.body);
        assert.equal(request.generationConfig.responseMimeType, 'application/json');
        assert.deepEqual(request.contents[0].parts[1].inlineData, { mimeType: 'image/jpeg', data: '/9j/AA==' });
        assert.match(request.contents[0].parts[0].text, /sem estimar nem inventar/);
        assert.match(request.contents[0].parts[0].text, /produto como vendido/);
        return Response.json({
          candidates: [{ content: { parts: [{ text: JSON.stringify({
            name: 'Macarrão instantâneo', per100: { kcal: 81, carbs: 11, protein: 1.8, fat: null },
          }) }] } }],
        });
      },
    });
  } finally {
    if (previous.key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous.key;
    if (previous.model === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previous.model;
  }
});

test('requires an account, a configured Gemini key, and a bounded JPEG payload', async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await withServer(async (origin) => {
      const anonymous = await fetch(`${origin}/api/food-label`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ image: '/9j/AA==' }),
      });
      assert.equal(anonymous.status, 401);
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'label@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      const unconfigured = await fetch(`${origin}/api/food-label`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin, cookie },
        body: JSON.stringify({ image: '/9j/AA==' }),
      });
      assert.equal(unconfigured.status, 503);
    });
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});

test('rejects invalid and oversized images before calling Gemini', async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  try {
    await withServer(async (origin) => {
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'label@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      for (const image of ['invalid', 'aGVsbG8=']) {
        const response = await fetch(`${origin}/api/food-label`, {
          method: 'POST', headers: { 'content-type': 'application/json', origin, cookie },
          body: JSON.stringify({ image }),
        });
        assert.equal(response.status, 400);
      }
    }, { fetchImpl: async () => { throw new Error('Gemini must not be called'); } });
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});

test('reports an unreadable label and rejects malformed Gemini responses', async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  try {
    let calls = 0;
    await withServer(async (origin) => {
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'label@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      const sendPhoto = () => fetch(`${origin}/api/food-label`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin, cookie },
        body: JSON.stringify({ image: '/9j/AA==' }),
      });
      const unreadable = await sendPhoto();
      assert.equal(unreadable.status, 422);
      const malformed = await sendPhoto();
      assert.equal(malformed.status, 502);
      const unavailable = await sendPhoto();
      assert.equal(unavailable.status, 502);
    }, {
      fetchImpl: async (_url, options) => {
        if (options.signal.aborted) throw new Error('request timed out');
        calls++;
        if (calls === 1) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ name: '', per100: {} }) }] } }] });
        if (calls === 2) return Response.json({ candidates: [{ content: { parts: [{ text: '{' }] } }] });
        throw new Error('Gemini unavailable');
      },
    });
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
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

test('catalog routes require a session and validate input before contacting providers', async () => {
  await withServer(async (origin) => {
    assert.equal((await fetch(origin + '/api/foods/search?q=arroz')).status, 401);
    assert.equal((await fetch(origin + '/api/foods/barcode?code=7891234567890')).status, 401);
    const register = await fetch(origin + '/api/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'foods@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const options = { headers: { cookie } };
    assert.equal((await fetch(origin + '/api/foods/search?q=a', options)).status, 400);
    assert.equal((await fetch(origin + '/api/foods/search?q=arroz', options)).status, 503);
    assert.equal((await fetch(origin + '/api/foods/barcode?code=invalid', options)).status, 400);
    assert.equal((await fetch(origin + '/api/foods/barcode?code=7891234567890', options)).status, 404);
  }, { usdaApiKey: '', fetchImpl: async () => new Response(JSON.stringify({ status: 0 }), { status: 404 }) });
});
