import crypto from 'node:crypto';
import { getDb } from './db.js';
import { membershipFor, permissionCodes } from './permissions.js';

export const SESSION_COOKIE = 'session';
const SESSION_TTL_DAYS = 30;
const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

// Only the hash is stored, so a leaked database cannot be replayed as a login.
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [hashToken(token), userId, SESSION_TTL_DAYS],
  );
  return token;
}

export function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL_MS });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

export async function destroySession(db, token) {
  if (!token) return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

export async function sessionUser(db, token) {
  if (!token) return null;
  const result = await db.query(
    `SELECT users.id, users.name, users.email, users.phone,
            memberships.id AS membership_id,
            memberships.role,
            memberships.organization_id,
            organizations.name AS organization_name
     FROM sessions
     JOIN users ON users.id = sessions.user_id
     JOIN memberships ON memberships.user_id = users.id
     JOIN organizations ON organizations.id = memberships.organization_id
     WHERE sessions.token_hash = $1
       AND sessions.expires_at > now()
     ORDER BY memberships.id
     LIMIT 1`,
    [hashToken(token)],
  );
  return result.rows[0] || null;
}

export async function requireAuth(req, res, next) {
  try {
    const db = await getDb();
    const user = await sessionUser(db, req.cookies[SESSION_COOKIE]);
    if (!user) {
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Login required' });
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function userPayload(db, userId) {
  const result = await db.query(
    `SELECT users.id, users.name, users.email, users.phone,
            organizations.id AS organizations_id,
            organizations.name AS organization_name
     FROM users
     JOIN memberships ON memberships.user_id = users.id
     JOIN organizations ON organizations.id = memberships.organization_id
     WHERE users.id = $1
     ORDER BY memberships.id
     LIMIT 1`,
    [userId],
  );
  if (result.rows.length === 0) return null;
  const membership = await membershipFor(db, userId);
  return {
    ...result.rows[0],
    role: membership?.role ?? null,
    permissions: await permissionCodes(db, membership),
  };
}
