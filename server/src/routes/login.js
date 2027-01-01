import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db.js';
import { createSession, setSessionCookie, userPayload } from '../auth.js';

const router = Router();

// A fixed hash used to keep "unknown email" and "wrong password" equally slow.
const DUMMY_HASH = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

router.post('/', async (req, res) => {
  const identifier = String(req.body?.email ?? req.body?.login ?? req.body?.phone ?? '').trim();
  const password = String(req.body?.password ?? '');
  if (!identifier || !password) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const phone = identifier.replace(/[\s-]/g, '');
  const isEmail = identifier.includes('@');

  try {
    const db = await getDb();
    const user = await db.query(
      `SELECT id, password_hash
       FROM users
       WHERE ($1::text IS NOT NULL AND lower(email) = lower($1))
          OR ($2::text IS NOT NULL AND phone = $2)
       ORDER BY id
       LIMIT 1`,
      [isEmail ? identifier : null, isEmail ? null : phone],
    );

    const found = user.rows[0];
    const isValid = await bcrypt.compare(password, found?.password_hash || DUMMY_HASH);
    if (!found || !isValid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const payload = await userPayload(db, found.id);
    if (!payload) {
      return res.status(403).json({ error: 'This login is not connected to a company' });
    }

    const token = await createSession(db, found.id);
    setSessionCookie(res, token);
    return res.json({ user: payload });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
