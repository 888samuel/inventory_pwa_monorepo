import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { closeDb, getDb } from './db.js';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  destroySession,
  requireAuth,
  userPayload,
} from './auth.js';
import branchesRouter from './routes/branches.js';
import registerRouter from './routes/register.js';
import loginRouter from './routes/login.js';
import productsRouter from './routes/products.js';
import salesRouter from './routes/sales.js';
import customersRouter from './routes/customers.js';
import unitsRouter from './routes/units.js';
import inventoryRouter from './routes/inventory.js';
import suppliersRouter from './routes/suppliers.js';
import purchasesRouter from './routes/purchases.js';
import transfersRouter from './routes/transfers.js';
import staffRouter from './routes/staff.js';
import reportsRouter from './routes/reports.js';
import settingsRouter from './routes/settings.js';
import notificationsRouter from './routes/notifications.js';

const db = await getDb();
const app = express();
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(cookieParser());
app.use(express.json());

// API responses are per-user data. Never let a browser, proxy, or CDN keep a copy,
// which also stops a stale list from reappearing right after a write.
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', async (_req, res) => {
  const probe = await db.query(`
    SELECT
      1 AS ok,
      current_database() AS database_name,
      current_setting('server_version') AS server_version
  `);
  const row = probe.rows[0];

  res.json({
    status: 'ok',
    database: row?.ok === 1 ? 'connected' : 'error',
    databaseName: row?.database_name,
    serverVersion: row?.server_version,
  });
});

app.use('/api/login', loginRouter);
app.use('/api/register', registerRouter);

app.post('/api/logout', async (req, res) => {
  try {
    await destroySession(db, req.cookies[SESSION_COOKIE]);
  } catch (error) {
    console.error(error);
  }
  clearSessionCookie(res);
  res.clearCookie('userId', { httpOnly: true, sameSite: 'lax', path: '/' });
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, async (req, res) => {
  const user = await userPayload(db, req.user.id);
  if (!user) return res.status(401).json({ error: 'Login required' });
  return res.json({ user });
});

// Everything below this line requires a valid session.
app.use('/api', requireAuth);

app.use('/api/branches', branchesRouter);
app.use('/api/products', productsRouter);
app.use('/api/sales', salesRouter);
app.use('/api/customers', customersRouter);
app.use('/api/units', unitsRouter);
app.use('/api/inventory', inventoryRouter);
app.use('/api/suppliers', suppliersRouter);
app.use('/api/purchases', purchasesRouter);
app.use('/api/transfers', transfersRouter);
app.use('/api/staff', staffRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/notifications', notificationsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(500).json({ error: 'Internal server error' });
});

const port = Number(process.env.PORT) || 3001;

const server = app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; stopping server...`);
  server.close(async (error) => {
    if (error) {
      console.error('Could not close the HTTP server cleanly', error);
      process.exitCode = 1;
    }
    try {
      await closeDb();
      console.log('Server stopped cleanly');
    } catch (closeError) {
      console.error('Could not close the database pool cleanly', closeError);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => { void shutdown('SIGINT'); });
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
