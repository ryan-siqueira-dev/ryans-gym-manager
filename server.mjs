import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { scrypt as scryptCallback, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scrypt = promisify(scryptCallback);
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = resolve(ROOT, 'public');
const SESSION_COOKIE = 'gym_session';
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 1_000_000;

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function readBody(request) {
  return new Promise((resolveBody, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Corpo muito grande.'), { status: 413 }));
        request.destroy();
      }
    });
    request.on('end', () => {
      try {
        resolveBody(JSON.parse(body || '{}'));
      } catch {
        reject(Object.assign(new Error('JSON inválido.'), { status: 400 }));
      }
    });
    request.on('error', reject);
  });
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return ['', ''];
    return [part.slice(0, separator).trim(), part.slice(separator + 1).trim()];
  }).filter(([key]) => key));
}

function createDatabase(dbPath) {
  if (dbPath !== ':memory:') mkdirSync(resolve(dbPath, '..'), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_state (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      state_json TEXT NOT NULL,
      revision INTEGER NOT NULL
    );
  `);
  return db;
}

function cookieOptions(request) {
      const secure = request.socket.encrypted || request.headers['x-forwarded-proto'] === 'https';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
}

function originIsAllowed(request) {
  const origin = request.headers.origin;
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === request.headers.host && ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

async function serveStatic(request, response) {
  const requestedPath = new URL(request.url, 'http://localhost').pathname;
  const relativePath = requestedPath === '/' ? 'index.html' : decodeURIComponent(requestedPath).slice(1);
  const filePath = resolve(PUBLIC_DIR, relativePath);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${sep}`)) {
    sendJson(response, 404, { error: 'Não encontrado.' });
    return;
  }
  try {
    if (!(await stat(filePath)).isFile()) throw new Error('not-file');
    const contentTypes = {
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.webmanifest': 'application/manifest+json',
    };
    response.writeHead(200, { 'content-type': contentTypes[extname(filePath)] ?? 'application/octet-stream' });
    response.end(await readFile(filePath));
  } catch {
    sendJson(response, 404, { error: 'Não encontrado.' });
  }
}

export function createAppServer({ dbPath = process.env.DB_PATH || resolve(ROOT, 'data/gym-manager.sqlite'), fetchImpl = fetch } = {}) {
  const db = createDatabase(dbPath);
  const server = createServer(async (request, response) => {
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'same-origin');
    response.setHeader('x-frame-options', 'DENY');
    const url = new URL(request.url, 'http://localhost');
    const { method } = request;

    if (method === 'GET' && !url.pathname.startsWith('/api/')) {
      await serveStatic(request, response);
      return;
    }

    if (method === 'GET' && url.pathname === '/api/health') {
      sendJson(response, 200, { status: 'ok' });
      return;
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !originIsAllowed(request)) {
      sendJson(response, 403, { error: 'Origem não permitida.' });
      return;
    }

    if (method === 'POST' && ['/api/register', '/api/login'].includes(url.pathname)) {
      try {
        const body = await readBody(request);
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 8 || password.length > 200) {
          sendJson(response, 400, { error: 'Informe um e-mail válido e uma senha com pelo menos 8 caracteres.' });
          return;
        }

        let user;
        if (url.pathname === '/api/register') {
          const salt = randomBytes(16);
          const passwordHash = await scrypt(password, salt, 64);
          try {
            const result = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(email, `${salt.toString('hex')}:${passwordHash.toString('hex')}`);
            user = { id: Number(result.lastInsertRowid), email };
          } catch (error) {
            if (error.code === 'ERR_SQLITE_ERROR') {
              sendJson(response, 409, { error: 'Já existe uma conta com esse e-mail.' });
              return;
            }
            throw error;
          }
        } else {
          const row = db.prepare('SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE').get(email);
          if (!row) {
            sendJson(response, 401, { error: 'E-mail ou senha incorretos.' });
            return;
          }
          const [saltHex, expectedHex] = row.password_hash.split(':');
          const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), 64);
          const expected = Buffer.from(expectedHex, 'hex');
          if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            sendJson(response, 401, { error: 'E-mail ou senha incorretos.' });
            return;
          }
          user = { id: row.id, email: row.email };
        }

        const token = randomBytes(32).toString('base64url');
        const expiry = Date.now() + SESSION_DAYS * 86400_000;
        db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash(token), user.id, expiry);
        sendJson(response, url.pathname === '/api/register' ? 201 : 200, { user: { email: user.email } }, {
          'set-cookie': `${SESSION_COOKIE}=${token}; ${cookieOptions(request)}`,
        });
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'Não foi possível concluir o acesso.' });
      }
      return;
    }

    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    const user = token ? db.prepare(`
      SELECT users.id, users.email FROM sessions
      JOIN users ON users.id = sessions.user_id
      WHERE sessions.token_hash = ? AND sessions.expires_at > ?
    `).get(hash(token), Date.now()) : null;

    if (method === 'GET' && url.pathname === '/api/session') {
      sendJson(response, 200, { user: user ? { email: user.email } : null });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/logout') {
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token));
      response.writeHead(204, {
        'cache-control': 'no-store',
        'set-cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${request.socket.encrypted ? '; Secure' : ''}`,
      });
      response.end();
      return;
    }

    const foodProductMatch = method === 'GET' && url.pathname.match(/^\/api\/food-products\/([^/]+)$/);
    if (foodProductMatch) {
      if (!user) {
        sendJson(response, 401, { error: 'Entre na sua conta para consultar alimentos.' });
        return;
      }
      let barcode;
      try {
        barcode = decodeURIComponent(foodProductMatch[1]);
      } catch {
        sendJson(response, 400, { error: 'Informe um código de barras EAN-8, UPC-A ou EAN-13 válido.' });
        return;
      }
      if (!/^(?:\d{8}|\d{12}|\d{13})$/.test(barcode)) {
        sendJson(response, 400, { error: 'Informe um código de barras EAN-8, UPC-A ou EAN-13 válido.' });
        return;
      }
      try {
        const fields = 'code,product_name,product_name_pt,nutriments';
        const result = await fetchImpl(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${encodeURIComponent(fields)}`, {
          headers: { 'user-agent': 'RyansGym/1.0 (food barcode lookup)' },
          signal: AbortSignal.timeout(5000),
        });
        if (result.status === 404) {
          sendJson(response, 404, { error: 'Produto não encontrado na base pública.' });
          return;
        }
        if (!result.ok) throw new Error('food-catalog-failed');
        const payload = await result.json();
        if (!payload || typeof payload !== 'object' || ![0, 1].includes(payload.status)) {
          throw new Error('invalid-food-catalog-response');
        }
        if (payload.status === 0) {
          sendJson(response, 404, { error: 'Produto não encontrado na base pública.' });
          return;
        }
        const product = payload.product;
        if (!product || typeof product !== 'object' || Array.isArray(product)) {
          throw new Error('invalid-food-catalog-response');
        }
        const name = product?.product_name_pt?.trim() || product?.product_name?.trim();
        if (!name) {
          sendJson(response, 404, { error: 'Produto não encontrado na base pública.' });
          return;
        }
        if (product.nutriments !== undefined && product.nutriments !== null &&
            (typeof product.nutriments !== 'object' || Array.isArray(product.nutriments))) {
          throw new Error('invalid-food-catalog-response');
        }
        const nutrients = product.nutriments ?? {};
        const per100 = {};
        for (const [key, field] of Object.entries({
          kcal: 'energy-kcal_100g', carbs: 'carbohydrates_100g', protein: 'proteins_100g', fat: 'fat_100g',
        })) {
          const value = nutrients[field];
          if (typeof value === 'number' && Number.isFinite(value) && value >= 0) per100[key] = value;
        }
        sendJson(response, 200, { barcode, name, per100 });
      } catch {
        sendJson(response, 502, { error: 'A consulta à base de alimentos está indisponível. Tente novamente.' });
      }
      return;
    }

    if (['GET', 'PUT'].includes(method) && url.pathname === '/api/state') {
      if (!user) {
        sendJson(response, 401, { error: 'Entre na sua conta para acessar seus dados.' });
        return;
      }
      if (method === 'GET') {
        const row = db.prepare('SELECT state_json, revision FROM user_state WHERE user_id = ?').get(user.id);
        sendJson(response, 200, row ? { state: JSON.parse(row.state_json), revision: row.revision } : { state: null, revision: 0 });
        return;
      }
      try {
        const body = await readBody(request);
        if (!Number.isSafeInteger(body.revision) || body.revision < 0 || body.state === undefined) {
          sendJson(response, 400, { error: 'Estado ou revisão inválidos.' });
          return;
        }
        const encoded = JSON.stringify(body.state);
        if (encoded === undefined || Buffer.byteLength(encoded) > MAX_BODY_BYTES) {
          sendJson(response, 400, { error: 'Estado inválido ou muito grande.' });
          return;
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          const row = db.prepare('SELECT revision FROM user_state WHERE user_id = ?').get(user.id);
          const currentRevision = row?.revision ?? 0;
          if (body.revision !== currentRevision) {
            db.exec('ROLLBACK');
            sendJson(response, 409, { error: 'Os dados mudaram em outra sessão. Atualize e tente novamente.', revision: currentRevision });
            return;
          }
          const revision = currentRevision + 1;
          db.prepare(`INSERT INTO user_state (user_id, state_json, revision) VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, revision = excluded.revision`).run(user.id, encoded, revision);
          db.exec('COMMIT');
          sendJson(response, 200, { state: body.state, revision });
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } catch (error) {
        sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'Não foi possível salvar os dados.' });
      }
      return;
    }

    if (method === 'POST' && url.pathname === '/api/nutrition') {
      if (!user) {
        sendJson(response, 401, { error: 'Entre na sua conta para consultar os valores nutricionais.' });
        return;
      }
      if (!process.env.AI_API_KEY) {
        sendJson(response, 503, { error: 'A consulta nutricional por IA ainda não está configurada.' });
        return;
      }
      try {
        const body = await readBody(request);
        if (typeof body.food !== 'string' || !body.food.trim() || body.food.length > 300 || !Number.isFinite(body.grams) || body.grams <= 0 || body.grams > 10000) {
          sendJson(response, 400, { error: 'Informe o alimento e uma quantidade em gramas válida.' });
          return;
        }
        const apiBase = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
        const result = await fetchImpl(`${apiBase}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${process.env.AI_API_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: process.env.AI_MODEL || 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: 'Estime valores nutricionais para a quantidade exata informada. Retorne JSON com name (string), kcal, protein, carbs, fat (números não negativos), e confidence (high, medium ou low). Se houver ambiguidade que altere muito os valores, retorne {"error":"ambiguous","question":"pergunta curta em português"}. Não invente precisão e use valores aproximados.' },
              { role: 'user', content: JSON.stringify({ food: body.food.trim(), grams: body.grams }) },
            ],
          }),
        });
        if (!result.ok) throw new Error('nutrition-provider-failed');
        const payload = await result.json();
        const content = payload.choices?.[0]?.message?.content;
        const nutrition = JSON.parse(content);
        if (nutrition.error === 'ambiguous') {
          sendJson(response, 422, { error: nutrition.question || 'Especifique melhor o alimento para estimar os nutrientes.' });
          return;
        }
        const fields = ['kcal', 'protein', 'carbs', 'fat'];
        if (typeof nutrition.name !== 'string' || fields.some((field) => !Number.isFinite(nutrition[field]) || nutrition[field] < 0)) {
          throw new Error('invalid-nutrition-response');
        }
        sendJson(response, 200, {
          name: nutrition.name,
          kcal: nutrition.kcal,
          protein: nutrition.protein,
          carbs: nutrition.carbs,
          fat: nutrition.fat,
          confidence: ['high', 'medium', 'low'].includes(nutrition.confidence) ? nutrition.confidence : 'medium',
        });
      } catch {
        sendJson(response, 502, { error: 'Não foi possível estimar os nutrientes agora. Tente novamente.' });
      }
      return;
    }

    sendJson(response, 404, { error: 'Não encontrado.' });
  });

  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => console.log(`App disponível em http://localhost:${port}`));
}
