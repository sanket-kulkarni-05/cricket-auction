const { Pool: PgPool } = require('pg');
const mysql = require('mysql2/promise');

const ROOM_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const KEY_PREFIX = 'cricket_auction:room:';

let pgPool = null;
let pgInitialized = false;
let mysqlPool = null;
let mysqlInitialized = false;
const memoryRooms = new Map();

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url: url.replace(/\/$/, ''), token };
  return null;
}

function getPostgresUrl() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL_UNPOOLED ||
    process.env.STORAGE_POSTGRES_URL_NON_POOLING ||
    ''
  );
}

function hasMysqlConfig() {
  return Boolean(
    process.env.MYSQL_URL || (process.env.DB_HOST && process.env.DB_USER && process.env.DB_NAME),
  );
}

function getStorageMode() {
  if (getRedisConfig()) return 'redis';
  if (getPostgresUrl()) return 'postgres';
  if (hasMysqlConfig()) return 'mysql';
  if (process.env.VERCEL) return 'unconfigured';
  return 'memory';
}

function assertConfigured() {
  if (getStorageMode() === 'unconfigured') {
    throw new Error(
      'Server storage is not configured. Connect Vercel KV (Upstash Redis) or Neon Postgres in Vercel Storage settings.',
    );
  }
}

// ── Upstash Redis / Vercel KV (REST) ─────────────────────────────────────────

async function redisCommand(command) {
  const { url, token } = getRedisConfig();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });

  if (!response.ok) {
    throw new Error(`Redis storage request failed (${response.status}).`);
  }

  const data = await response.json();
  if (data.error) {
    throw new Error(`Redis error: ${data.error}`);
  }
  return data.result;
}

const REDIS_CAS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then
  return -1
end
local decoded = cjson.decode(current)
if tonumber(decoded.version or 1) ~= tonumber(ARGV[1]) then
  return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
return 1
`;

// ── PostgreSQL (Neon / Supabase / Vercel Postgres) ───────────────────────────

async function getPgPool() {
  if (!pgPool) {
    const connectionString = getPostgresUrl();
    const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
    pgPool = new PgPool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5,
    });
  }

  if (!pgInitialized) {
    await pgPool.query(`
      CREATE TABLE IF NOT EXISTS auction_rooms (
        room_code VARCHAR(8) PRIMARY KEY,
        room_data JSONB NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    pgInitialized = true;
  }

  return pgPool;
}

// ── MySQL ────────────────────────────────────────────────────────────────────

async function getMysqlPool() {
  if (!mysqlPool) {
    mysqlPool = process.env.MYSQL_URL
      ? mysql.createPool(process.env.MYSQL_URL)
      : mysql.createPool({
          host: process.env.DB_HOST || 'localhost',
          port: Number(process.env.DB_PORT || 3306),
          user: process.env.DB_USER || 'root',
          password: process.env.DB_PASSWORD || '',
          database: process.env.DB_NAME || 'cricket_auction',
          waitForConnections: true,
          connectionLimit: 10,
          queueLimit: 0,
        });
  }

  if (!mysqlInitialized) {
    await mysqlPool.execute(`
      CREATE TABLE IF NOT EXISTS auction_rooms (
        room_code VARCHAR(8) PRIMARY KEY,
        room_data JSON NOT NULL,
        version INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);

    const [columns] = await mysqlPool.query(`SHOW COLUMNS FROM auction_rooms LIKE 'version'`);
    if (columns.length === 0) {
      await mysqlPool.execute(
        'ALTER TABLE auction_rooms ADD COLUMN version INT NOT NULL DEFAULT 1',
      );
    }

    mysqlInitialized = true;
  }

  return mysqlPool;
}

// ── Unified CRUD with Optimistic Concurrency ─────────────────────────────────

async function getRoom(code) {
  assertConfigured();
  const normalized = String(code || '')
    .trim()
    .toUpperCase();
  const mode = getStorageMode();

  if (mode === 'redis') {
    const raw = await redisCommand(['GET', `${KEY_PREFIX}${normalized}`]);
    return raw ? JSON.parse(raw) : null;
  }

  if (mode === 'postgres') {
    const pool = await getPgPool();
    const { rows } = await pool.query(
      'SELECT room_data, version FROM auction_rooms WHERE room_code = $1',
      [normalized],
    );
    if (!rows.length) return null;
    const data =
      typeof rows[0].room_data === 'string' ? JSON.parse(rows[0].room_data) : rows[0].room_data;
    return { ...data, version: rows[0].version };
  }

  if (mode === 'mysql') {
    const pool = await getMysqlPool();
    const [rows] = await pool.execute(
      'SELECT room_data, version FROM auction_rooms WHERE room_code = ?',
      [normalized],
    );
    if (!rows.length) return null;
    const data =
      typeof rows[0].room_data === 'string' ? JSON.parse(rows[0].room_data) : rows[0].room_data;
    return { ...data, version: rows[0].version };
  }

  const room = memoryRooms.get(normalized);
  return room ? JSON.parse(JSON.stringify(room)) : null;
}

async function createRoom(room) {
  assertConfigured();
  const mode = getStorageMode();
  const payload = { ...room, version: 1 };

  if (mode === 'redis') {
    const result = await redisCommand([
      'SET',
      `${KEY_PREFIX}${room.code}`,
      JSON.stringify(payload),
      'EX',
      String(ROOM_TTL_SECONDS),
      'NX',
    ]);
    if (result !== 'OK') {
      throw new Error('That room code is already in use. Choose another.');
    }
    return payload;
  }

  if (mode === 'postgres') {
    const pool = await getPgPool();
    const result = await pool.query(
      `INSERT INTO auction_rooms (room_code, room_data, version)
       VALUES ($1, $2::jsonb, 1)
       ON CONFLICT (room_code) DO NOTHING`,
      [room.code, JSON.stringify(payload)],
    );
    if (result.rowCount === 0) {
      throw new Error('That room code is already in use. Choose another.');
    }
    return payload;
  }

  if (mode === 'mysql') {
    const pool = await getMysqlPool();
    try {
      await pool.execute(
        'INSERT INTO auction_rooms (room_code, room_data, version) VALUES (?, ?, 1)',
        [room.code, JSON.stringify(payload)],
      );
      return payload;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw new Error('That room code is already in use. Choose another.');
      }
      throw error;
    }
  }

  if (memoryRooms.has(room.code)) {
    throw new Error('That room code is already in use. Choose another.');
  }
  memoryRooms.set(room.code, JSON.parse(JSON.stringify(payload)));
  return payload;
}

/**
 * Atomically updates a room only if its stored version matches expectedVersion.
 * Returns { updated: true, room } or { updated: false, conflict: true } or { updated: false, notFound: true }.
 */
async function updateRoom(room, expectedVersion) {
  assertConfigured();
  const mode = getStorageMode();
  const nextVersion = expectedVersion + 1;
  const payload = { ...room, version: nextVersion };

  if (mode === 'redis') {
    const result = await redisCommand([
      'EVAL',
      REDIS_CAS_SCRIPT,
      '1',
      `${KEY_PREFIX}${room.code}`,
      String(expectedVersion),
      JSON.stringify(payload),
      String(ROOM_TTL_SECONDS),
    ]);
    if (result === -1) return { updated: false, notFound: true };
    if (result === 0) return { updated: false, conflict: true };
    return { updated: true, room: payload };
  }

  if (mode === 'postgres') {
    const pool = await getPgPool();
    const result = await pool.query(
      `UPDATE auction_rooms
       SET room_data = $1::jsonb, version = $2, updated_at = NOW()
       WHERE room_code = $3 AND version = $4`,
      [JSON.stringify(payload), nextVersion, room.code, expectedVersion],
    );
    if (result.rowCount === 0) {
      const exists = await getRoom(room.code);
      return exists ? { updated: false, conflict: true } : { updated: false, notFound: true };
    }
    return { updated: true, room: payload };
  }

  if (mode === 'mysql') {
    const pool = await getMysqlPool();
    const [result] = await pool.execute(
      'UPDATE auction_rooms SET room_data = ?, version = ? WHERE room_code = ? AND version = ?',
      [JSON.stringify(payload), nextVersion, room.code, expectedVersion],
    );
    if (result.affectedRows === 0) {
      const exists = await getRoom(room.code);
      return exists ? { updated: false, conflict: true } : { updated: false, notFound: true };
    }
    return { updated: true, room: payload };
  }

  const current = memoryRooms.get(room.code);
  if (!current) return { updated: false, notFound: true };
  if (current.version !== expectedVersion) return { updated: false, conflict: true };
  memoryRooms.set(room.code, JSON.parse(JSON.stringify(payload)));
  return { updated: true, room: payload };
}

async function deleteRoom(code) {
  assertConfigured();
  const normalized = String(code || '')
    .trim()
    .toUpperCase();
  const mode = getStorageMode();

  if (mode === 'redis') {
    const deleted = await redisCommand(['DEL', `${KEY_PREFIX}${normalized}`]);
    return deleted > 0;
  }

  if (mode === 'postgres') {
    const pool = await getPgPool();
    const result = await pool.query('DELETE FROM auction_rooms WHERE room_code = $1', [normalized]);
    return result.rowCount > 0;
  }

  if (mode === 'mysql') {
    const pool = await getMysqlPool();
    const [result] = await pool.execute('DELETE FROM auction_rooms WHERE room_code = ?', [
      normalized,
    ]);
    return result.affectedRows > 0;
  }

  return memoryRooms.delete(normalized);
}

async function initialize() {
  const mode = getStorageMode();
  if (mode === 'postgres') await getPgPool();
  if (mode === 'mysql') await getMysqlPool();
  return mode;
}

module.exports = {
  createRoom,
  deleteRoom,
  getRoom,
  getStorageMode,
  initialize,
  updateRoom,
};
