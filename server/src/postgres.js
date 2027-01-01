import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const PORT = 5432;
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/pg');
const pidFile = path.join(dataDir, 'postmaster.pid');
const clusterReady = fs.existsSync(path.join(dataDir, 'PG_VERSION'));

const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: PORT,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(800);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portInUse(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function recordedPid() {
  try {
    const [firstLine] = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/);
    const pid = Number(firstLine);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

let startedHere = false;

async function ensurePostgres() {
  if (await portInUse(PORT)) {
    console.log(`PostgreSQL is already running on localhost:${PORT}; reusing it.`);
    return;
  }

  if (fs.existsSync(pidFile)) {
    const pid = recordedPid();
    // A live PID can still be a recycled PID from an earlier hard kill, so wait
    // briefly for the port before deciding the lock file is stale.
    if (pid && processAlive(pid) && (await waitForPort(PORT, 5000))) {
      console.log(`PostgreSQL is already running on localhost:${PORT}; reusing it.`);
      return;
    }
    fs.rmSync(pidFile, { force: true });
    console.log('Removed a stale postmaster.pid left by an earlier run.');
  }

  if (!clusterReady) {
    await postgres.initialise();
  }

  try {
    await postgres.start();
    startedHere = true;
    console.log(`PostgreSQL listening on localhost:${PORT}`);
  } catch (error) {
    // If another process won the race to start the server, reuse it instead of
    // failing the whole dev stack.
    if (await portInUse(PORT)) {
      console.log(`PostgreSQL is already running on localhost:${PORT}; reusing it.`);
      return;
    }
    throw new Error(
      `Could not start embedded PostgreSQL: ${error?.message || error || 'unknown error'}`,
      { cause: error },
    );
  }
}

await ensurePostgres();

// With no child process to keep the event loop alive (the reuse path), this
// timer makes sure the database process stays up until a stop signal arrives.
const keepAlive = setInterval(() => {}, 60_000);

const signal = await new Promise((resolve) => {
  const stop = (name) => {
    clearInterval(keepAlive);
    resolve(name);
  };
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
});

console.log(`Received ${signal}; ${startedHere ? 'stopping PostgreSQL...' : 'leaving the existing PostgreSQL server running.'}`);
if (!startedHere) {
  process.exit(0);
}

try {
  await postgres.stop();
  console.log('PostgreSQL stopped cleanly');
} catch (error) {
  console.error('Could not stop PostgreSQL cleanly', error);
  process.exitCode = 1;
}
