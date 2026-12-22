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
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      subscription_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      settings_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_deliveries (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      delivery_date TEXT NOT NULL,
      PRIMARY KEY (user_id, category, delivery_date)
    );
    CREATE TABLE IF NOT EXISTS notification_conflicts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      pending INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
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
    async setPushSubscription(userId, subscription) {
      const endpoint = subscription.endpoint;
      db.prepare(`INSERT INTO push_subscriptions (user_id, endpoint, subscription_json, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET endpoint=excluded.endpoint, subscription_json=excluded.subscription_json, updated_at=excluded.updated_at`)
        .run(userId, endpoint, JSON.stringify(subscription), Date.now());
    },
    async getPushSubscription(userId) {
      const row = db.prepare('SELECT subscription_json FROM push_subscriptions WHERE user_id = ?').get(userId);
      return row ? JSON.parse(row.subscription_json) : null;
    },
    async deletePushSubscription(userId) {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(userId);
    },
    async listNotificationTargets() {
      return db.prepare(`SELECT users.id AS user_id, users.email, push_subscriptions.subscription_json, notification_preferences.settings_json, user_state.state_json, notification_conflicts.pending AS conflict_pending
        FROM users JOIN push_subscriptions ON push_subscriptions.user_id=users.id
        LEFT JOIN notification_preferences ON notification_preferences.user_id=users.id
        LEFT JOIN user_state ON user_state.user_id=users.id LEFT JOIN notification_conflicts ON notification_conflicts.user_id=users.id`).all()
        .map((row) => ({ ...row, subscription: JSON.parse(row.subscription_json), settings: row.settings_json ? JSON.parse(row.settings_json) : {}, state: row.state_json ? JSON.parse(row.state_json) : {} }));
    },
    async getNotificationSettings(userId) {
      const row = db.prepare('SELECT settings_json FROM notification_preferences WHERE user_id = ?').get(userId);
      return row ? JSON.parse(row.settings_json) : {};
    },
    async setNotificationSettings(userId, settings) {
      db.prepare(`INSERT INTO notification_preferences (user_id, settings_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET settings_json=excluded.settings_json, updated_at=excluded.updated_at`)
        .run(userId, JSON.stringify(settings), Date.now());
    },
    async claimNotificationDelivery(userId, category, deliveryDate) {
      return db.prepare('INSERT INTO notification_deliveries (user_id, category, delivery_date) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .run(userId, category, deliveryDate).changes === 1;
    },
    async releaseNotificationDelivery(userId, category, deliveryDate) {
      db.prepare('DELETE FROM notification_deliveries WHERE user_id = ? AND category = ? AND delivery_date = ?').run(userId, category, deliveryDate);
    },
    async markNotificationConflict(userId) {
      db.prepare(`INSERT INTO notification_conflicts (user_id, pending, updated_at) VALUES (?, 1, ?)
        ON CONFLICT(user_id) DO UPDATE SET pending=1, updated_at=excluded.updated_at`).run(userId, Date.now());
    },
    async clearNotificationConflict(userId) { db.prepare('UPDATE notification_conflicts SET pending=0 WHERE user_id=?').run(userId); },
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
    async setPushSubscription(userId, subscription) {
      await pool.query(`INSERT INTO ryansgym.push_subscriptions (user_id, endpoint, subscription_json, updated_at)
        VALUES ($1, $2, $3::jsonb, CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET endpoint=EXCLUDED.endpoint,
        subscription_json=EXCLUDED.subscription_json, updated_at=CURRENT_TIMESTAMP`, [userId, subscription.endpoint, JSON.stringify(subscription)]);
    },
    async getPushSubscription(userId) {
      const { rows } = await pool.query('SELECT subscription_json FROM ryansgym.push_subscriptions WHERE user_id = $1', [userId]);
      return rows[0]?.subscription_json ?? null;
    },
    async deletePushSubscription(userId) { await pool.query('DELETE FROM ryansgym.push_subscriptions WHERE user_id = $1', [userId]); },
    async listNotificationTargets() {
      const { rows } = await pool.query(`SELECT users.id AS user_id, users.email, push_subscriptions.subscription_json AS subscription,
        notification_preferences.settings_json AS settings, user_state.state_json AS state, COALESCE(notification_conflicts.pending, FALSE) AS conflict_pending FROM ryansgym.users JOIN ryansgym.push_subscriptions
        ON push_subscriptions.user_id=users.id LEFT JOIN ryansgym.notification_preferences
        ON notification_preferences.user_id=users.id LEFT JOIN ryansgym.user_state ON user_state.user_id=users.id
        LEFT JOIN ryansgym.notification_conflicts ON notification_conflicts.user_id=users.id`);
      return rows;
    },
    async getNotificationSettings(userId) {
      const { rows } = await pool.query('SELECT settings_json FROM ryansgym.notification_preferences WHERE user_id = $1', [userId]);
      return rows[0]?.settings_json ?? {};
    },
    async setNotificationSettings(userId, settings) {
      await pool.query(`INSERT INTO ryansgym.notification_preferences (user_id, settings_json, updated_at) VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET settings_json=EXCLUDED.settings_json, updated_at=CURRENT_TIMESTAMP`, [userId, JSON.stringify(settings)]);
    },
    async claimNotificationDelivery(userId, category, deliveryDate) {
      const result = await pool.query(`INSERT INTO ryansgym.notification_deliveries (user_id, category, delivery_date) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING RETURNING user_id`, [userId, category, deliveryDate]);
      return result.rowCount === 1;
    },
    async releaseNotificationDelivery(userId, category, deliveryDate) {
      await pool.query('DELETE FROM ryansgym.notification_deliveries WHERE user_id = $1 AND category = $2 AND delivery_date = $3', [userId, category, deliveryDate]);
    },
    async markNotificationConflict(userId) {
      await pool.query(`INSERT INTO ryansgym.notification_conflicts (user_id, pending, updated_at) VALUES ($1, TRUE, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id) DO UPDATE SET pending=TRUE, updated_at=CURRENT_TIMESTAMP`, [userId]);
    },
    async clearNotificationConflict(userId) { await pool.query('UPDATE ryansgym.notification_conflicts SET pending=FALSE WHERE user_id=$1', [userId]); },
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
