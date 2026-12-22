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

test('stores notification preferences per account and rejects account-switched state writes', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email: 'push@example.com', password: 'a-strong-password' }) });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const categories = Object.fromEntries(['workout', 'meals', 'body', 'records', 'conflicts'].map((key) => [key, { enabled: key === 'workout', time: '08:30' }]));
    const saved = await fetch(`${origin}/api/notifications/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ settings: { timezone: 'America/Sao_Paulo', categories }, timezone: 'America/Sao_Paulo' }) });
    assert.equal(saved.status, 200);
    assert.deepEqual((await (await fetch(`${origin}/api/notifications/settings`, { headers: { cookie } })).json()).settings.categories, categories);
    const mismatch = await fetch(`${origin}/api/state`, { headers: { cookie, 'x-gym-account': 'other%40example.com' } });
    assert.equal(mismatch.status, 401);
    const logout = await fetch(`${origin}/api/logout`, { method: 'POST', headers: { origin, cookie, 'x-gym-account': 'other%40example.com' } });
    assert.equal(logout.status, 401);
    const queuedConflict = await fetch(`${origin}/api/notifications/conflict`, { method: 'POST', headers: { origin, cookie } });
    assert.deepEqual(await queuedConflict.json(), { queued: true });
    const savedState = await fetch(`${origin}/api/state`, { method: 'PUT', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ state: { days: [] }, revision: 0 }) });
    assert.equal(savedState.status, 200);
  });
});

test('rejects push subscriptions outside supported push hosts', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ email: 'push@example.com', password: 'a-strong-password' }) });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${origin}/api/notifications/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify({ subscription: { endpoint: 'https://attacker.example/push', keys: { p256dh: 'abc', auth: 'def' } } }) });
    assert.equal(response.status, 400);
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

test('looks up a barcode in Open Food Facts for signed-in users', async () => {
  let calls = 0;
  await withServer(async (origin) => {
    const anonymous = await fetch(`${origin}/api/food-products/7891000315507`);
    assert.equal(anonymous.status, 401);

    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'barcode@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];

    const invalid = await fetch(`${origin}/api/food-products/abc`, { headers: { cookie } });
    assert.equal(invalid.status, 400);
    assert.equal(calls, 0);

    const response = await fetch(`${origin}/api/food-products/7891000315507`, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      barcode: '7891000315507',
      name: 'Whey Protein — Growth Supplements',
      per100: { kcal: 400, carbs: 8, protein: 80, fat: 6 },
    });
    assert.equal(calls, 1);
  }, {
    fetchImpl: async (url, options) => {
      calls += 1;
      assert.equal(url, 'https://world.openfoodfacts.org/api/v2/product/7891000315507.json?fields=code%2Cproduct_name%2Cproduct_name_pt%2Cbrands%2Cnutrition_data_per%2Cnutriments');
      assert.equal(options.signal.aborted, false);
      return Response.json({
        status: 1,
        product: {
          code: '7891000315507',
          product_name: 'Whey Protein',
          product_name_pt: 'Whey Protein',
          brands: 'Growth Supplements',
          nutrition_data_per: '100g',
          nutriments: {
            'energy-kcal_100g': 400,
            carbohydrates_100g: 8,
            proteins_100g: 80,
            fat_100g: 6,
          },
        },
      });
    },
  });
});

test('does not return per-100-gram values for products labeled per 100 ml', async () => {
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'barcode-ml@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const response = await fetch(`${origin}/api/food-products/7891000315507`, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      barcode: '7891000315507',
      name: 'Bebida — Marca',
      per100: {},
    });
  }, {
    fetchImpl: async () => Response.json({
      status: 1,
      product: {
        product_name: 'Bebida',
        brands: 'Marca',
        nutrition_data_per: '100ml',
        nutriments: { 'energy-kcal_100g': 80, proteins_100g: 2 },
      },
    }),
  });
});

test('reports missing barcode products and Open Food Facts failures', async () => {
  let calls = 0;
  await withServer(async (origin) => {
    const register = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'barcode@example.com', password: 'a-strong-password' }),
    });
    const cookie = register.headers.get('set-cookie').split(';')[0];
    const missing = await fetch(`${origin}/api/food-products/7891000315507`, { headers: { cookie } });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'Produto não encontrado na base pública.' });

    const unavailable = await fetch(`${origin}/api/food-products/7891000315507`, { headers: { cookie } });
    assert.equal(unavailable.status, 502);
  }, {
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return Response.json({ status: 0, status_verbose: 'product not found' });
      throw new Error('Open Food Facts unavailable');
    },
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
        assert.deepEqual(request.generationConfig.responseSchema.required, ['name', 'per100']);
        assert.equal(request.generationConfig.responseSchema.properties.per100.properties.kcal.type, 'NUMBER');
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

test('distinguishes Gemini configuration, quota, availability and timeout errors', async () => {
  let providerStatus;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'gemini-test-key';
  try {
    await withServer(async (origin) => {
      const register = await fetch(`${origin}/api/register`, {
        method: 'POST', headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ email: 'label-errors@example.com', password: 'a-strong-password' }),
      });
      const cookie = register.headers.get('set-cookie').split(';')[0];
      for (const [status, expected, message] of [
        [403, 502, /GEMINI_API_KEY/], [404, 502, /GEMINI_MODEL/], [429, 429, /ocupado/],
        [503, 503, /indisponível/], ['timeout', 504, /demorou/],
      ]) {
        providerStatus = status;
        const response = await fetch(`${origin}/api/food-label`, {
          method: 'POST', headers: { 'content-type': 'application/json', origin, cookie },
          body: JSON.stringify({ image: '/9j/AA==' }),
        });
        assert.equal(response.status, expected);
        assert.match((await response.json()).error, message);
      }
    }, { fetchImpl: async () => {
      if (providerStatus === 'timeout') throw new DOMException('timeout', 'TimeoutError');
      return new Response('{}', { status: providerStatus });
    } });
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
