import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

export async function createStore({ dbPath, databaseUrl = process.env.DATABASE_URL } = {}) {
  if (databaseUrl) {
    const ssl = process.env.DATABASE_CA
      ? { ca: process.env.DATABASE_CA, rejectUnauthorized: true }
      : { rejectUnauthorized: true };
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: databaseUrl, max: 2, ssl, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000, query_timeout: 10000 });
    pool.on('error', (error) => console.error('Idle Postgres connection failed', error.code));
    return createPostgresStore(pool);
  }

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
  return createSqliteStore(db);
}

function createSqliteStore(db) {
  return {
    async registerUser(email, passwordHash) {
      try {
        const result = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(email, passwordHash);
        return { id: Number(result.lastInsertRowid), email };
      } catch (error) {
        if (error.code === 'ERR_SQLITE_ERROR') throw Object.assign(new Error('duplicate-email'), { code: 'DUPLICATE_EMAIL' });
        throw error;
      }
    },
    async getUserByEmail(email) {
      return db.prepare('SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE').get(email);
    },
    async createSession(tokenHash, userId, expiresAt) {
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
    },
    async getSessionUser(tokenHash, now) {
      return db.prepare(`SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ? AND sessions.expires_at > ?`).get(tokenHash, now) ?? null;
    },
    async deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },
    async getState(userId) {
      return db.prepare('SELECT state_json, revision FROM user_state WHERE user_id = ?').get(userId) ?? null;
    },
    async saveState(userId, encoded, expectedRevision) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare('SELECT revision FROM user_state WHERE user_id = ?').get(userId);
        const currentRevision = row?.revision ?? 0;
        if (expectedRevision !== currentRevision) {
          db.exec('ROLLBACK');
          return { conflict: true, revision: currentRevision };
        }
        const revision = currentRevision + 1;
        db.prepare(`INSERT INTO user_state (user_id, state_json, revision) VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, revision = excluded.revision`).run(userId, encoded, revision);
        db.exec('COMMIT');
        return { conflict: false, revision };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close() { db.close(); },
  };
}

function createPostgresStore(pool) {
  return {
    async registerUser(email, passwordHash) {
      try {
        const { rows } = await pool.query('INSERT INTO ryansgym.users (email, password_hash) VALUES ($1, $2) RETURNING id, email', [email, passwordHash]);
        return rows[0];
      } catch (error) {
        if (error.code === '23505') throw Object.assign(new Error('duplicate-email'), { code: 'DUPLICATE_EMAIL' });
        throw error;
      }
    },
    async getUserByEmail(email) {
      const { rows } = await pool.query('SELECT id, email, password_hash FROM ryansgym.users WHERE email = $1', [email]);
      return rows[0] ?? null;
    },
    async createSession(tokenHash, userId, expiresAt) {
      await pool.query('INSERT INTO ryansgym.sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, expiresAt]);
    },
    async getSessionUser(tokenHash, now) {
      const { rows } = await pool.query(`SELECT users.id, users.email FROM ryansgym.sessions AS sessions
        JOIN ryansgym.users AS users ON users.id = sessions.user_id
        WHERE sessions.token_hash = $1 AND sessions.expires_at > $2`, [tokenHash, now]);
      return rows[0] ?? null;
    },
    async deleteSession(tokenHash) {
      await pool.query('DELETE FROM ryansgym.sessions WHERE token_hash = $1', [tokenHash]);
    },
    async getState(userId) {
      const { rows } = await pool.query('SELECT state_json, revision FROM ryansgym.user_state WHERE user_id = $1', [userId]);
      if (!rows[0]) return null;
      return { state_json: JSON.stringify(rows[0].state_json), revision: rows[0].revision };
    },
    async saveState(userId, encoded, expectedRevision) {
      const result = expectedRevision === 0
        ? await pool.query(`INSERT INTO ryansgym.user_state (user_id, state_json, revision) VALUES ($1, $2::jsonb, 1)
            ON CONFLICT (user_id) DO NOTHING RETURNING revision`, [userId, encoded])
        : await pool.query(`UPDATE ryansgym.user_state SET state_json = $2::jsonb, revision = revision + 1
            WHERE user_id = $1 AND revision = $3::bigint RETURNING revision`, [userId, encoded, expectedRevision]);
      if (result.rows[0]) return { conflict: false, revision: result.rows[0].revision };
      const current = await pool.query('SELECT revision FROM ryansgym.user_state WHERE user_id = $1', [userId]);
      return { conflict: true, revision: current.rows[0]?.revision ?? 0 };
    },
    close() { return pool.end(); },
  };
}
