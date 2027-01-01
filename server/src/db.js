import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool, Client } = pg;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../migrations');

const connectionString =
  process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/inventory';

let pool;

const DB_CONNECT_ATTEMPTS = 60;
const DB_CONNECT_DELAY_MS = 500;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function databaseNameFrom(value) {
  const name = new URL(value).pathname.replace(/^\//, '');
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`Unsupported database name: ${name}`);
  }
  return name;
}

async function connectAdmin(adminUrl) {
  let lastError;
  for (let attempt = 1; attempt <= DB_CONNECT_ATTEMPTS; attempt += 1) {
    const admin = new Client({ connectionString: adminUrl.toString() });
    try {
      await admin.connect();
      return admin;
    } catch (error) {
      await admin.end().catch(() => {});
      // 57P03 is what PostgreSQL reports while it is still starting up.
      const retryable = [
        'ECONNREFUSED',
        'ECONNRESET',
        'ENOTFOUND',
        'EHOSTUNREACH',
        'ETIMEDOUT',
        '57P01',
        '57P02',
        '57P03',
      ].includes(error.code);
      if (!retryable) throw error;
      lastError = error;
      if (attempt < DB_CONNECT_ATTEMPTS) await delay(DB_CONNECT_DELAY_MS);
    }
  }

  throw new Error(
    `PostgreSQL did not become available after ${(DB_CONNECT_ATTEMPTS * DB_CONNECT_DELAY_MS) / 1000}s. ` +
      'Start it with npm run db (or npm run dev) and try again.',
    { cause: lastError },
  );
}

async function ensureDatabase() {
  const databaseName = databaseNameFrom(connectionString);

  // Managed PostgreSQL providers already create the database and may not expose
  // the default "postgres" maintenance database. Connect to the target first.
  const probe = new Client({ connectionString });
  try {
    await probe.connect();
    return;
  } catch (error) {
    // 3D000 means the target database does not exist yet (fresh local setup).
    if (error.code !== '3D000' && error.code !== 'ECONNREFUSED' && error.code !== '57P03') {
      throw error;
    }
  } finally {
    await probe.end().catch(() => {});
  }

  const adminUrl = new URL(connectionString);
  adminUrl.pathname = '/postgres';
  const admin = await connectAdmin(adminUrl);

  try {
    const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      databaseName,
    ]);
    if (existing.rowCount === 0) {
      await admin.query(`CREATE DATABASE ${databaseName}`);
    }
  } finally {
    await admin.end();
  }
}

async function migrate(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name text NOT NULL UNIQUE,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const appliedResult = await db.query('SELECT name FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map((row) => row.name));
  const files = fs
    .readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

export async function getDb() {
  if (pool) return pool;

  await ensureDatabase();
  const created = new Pool({ connectionString });
  created.on('error', (error) => {
    // Idle pool connections emit 'error' when PostgreSQL restarts or shuts down.
    // Log instead of letting the unhandled event crash the process.
    const code = error.code ? ` (${error.code})` : '';
    console.error(`PostgreSQL pool error: ${error.message}${code}`);
  });
  try {
    await migrate(created);
  } catch (error) {
    await created.end();
    throw error;
  }

  pool = created;
  return pool;
}

export async function closeDb() {
  if (!pool) return;
  const activePool = pool;
  pool = null;
  await activePool.end();
}
