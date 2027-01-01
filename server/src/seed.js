import bcrypt from 'bcryptjs';
import { getDb } from './db.js';

const organizationName = process.env.SEED_ORGANIZATION || 'Springfield Supplies';
const ownerName = process.env.SEED_OWNER_NAME || 'Springfield Owner';
const ownerEmail = (process.env.SEED_OWNER_EMAIL || 'owner@springfield.test').trim().toLowerCase();
const ownerPassword = process.env.SEED_OWNER_PASSWORD || 'springfield-pass';

const branches = [
  { name: 'Main Warehouse', location: '100 Industrial Ave, Springfield' },
  { name: 'Downtown Store', location: '42 Market Street, Springfield' },
];

// unitPrice is stored in cents so money never depends on binary floats.
const products = [
  { sku: 'WDG-001', name: 'Steel Widget', description: 'General-purpose machined widget', unitPrice: 1250 },
  { sku: 'GDG-002', name: 'Brass Gadget', description: 'Compact brass fitting', unitPrice: 2400 },
  { sku: 'CBL-003', name: 'USB-C Cable', description: '1m braided charge cable', unitPrice: 899 },
  { sku: 'CSE-004', name: 'Phone Case', description: 'Shock-resistant protective case', unitPrice: 1500 },
  { sku: 'BAT-005', name: 'Battery Pack', description: '10,000 mAh portable battery', unitPrice: 2999 },
];

const stock = [
  { branch: 'Main Warehouse', sku: 'WDG-001', quantity: 120, reorder: 25 },
  { branch: 'Main Warehouse', sku: 'GDG-002', quantity: 80, reorder: 20 },
  { branch: 'Main Warehouse', sku: 'CBL-003', quantity: 200, reorder: 40 },
  { branch: 'Main Warehouse', sku: 'CSE-004', quantity: 60, reorder: 15 },
  { branch: 'Main Warehouse', sku: 'BAT-005', quantity: 40, reorder: 10 },
  { branch: 'Downtown Store', sku: 'WDG-001', quantity: 15, reorder: 5 },
  { branch: 'Downtown Store', sku: 'GDG-002', quantity: 12, reorder: 4 },
  { branch: 'Downtown Store', sku: 'CBL-003', quantity: 40, reorder: 10 },
  { branch: 'Downtown Store', sku: 'CSE-004', quantity: 8, reorder: 3 },
  { branch: 'Downtown Store', sku: 'BAT-005', quantity: 6, reorder: 2 },
];

const db = await getDb();
const client = await db.connect();
let organizationId;

try {
  await client.query('BEGIN');

  let organization = await client.query(
    'SELECT id FROM organizations WHERE lower(name) = lower($1) ORDER BY id LIMIT 1',
    [organizationName],
  );
  if (organization.rows.length === 0) {
    organization = await client.query(
      'INSERT INTO organizations (name) VALUES ($1) RETURNING id',
      [organizationName],
    );
  }
  organizationId = organization.rows[0].id;
  const unit = await client.query(`SELECT id FROM units WHERE code = 'pcs'`);
  if (unit.rows.length === 0) throw new Error('The pcs unit is missing; run the migrations first');
  const unitId = unit.rows[0].id;

  const existing = await client.query(
    'SELECT id FROM users WHERE lower(email) = lower($1)',
    [ownerEmail],
  );
  let ownerId;
  if (existing.rows.length > 0) {
    ownerId = existing.rows[0].id;
  } else {
    const passwordHash = await bcrypt.hash(ownerPassword, 10);
    const created = await client.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [ownerName, ownerEmail, passwordHash],
    );
    ownerId = created.rows[0].id;
  }

  await client.query(
    `INSERT INTO memberships (organization_id, user_id, role)
     VALUES ($1, $2, 'owner')
     ON CONFLICT (organization_id, user_id) DO UPDATE SET role = 'owner'`,
    [organizationId, ownerId],
  );

  await client.query(
    `INSERT INTO customers (organization_id, name, is_walking)
     VALUES ($1, 'Walking customer', true)
     ON CONFLICT (organization_id) WHERE is_walking DO NOTHING`,
    [organizationId],
  );

  for (const branch of branches) {
    await client.query(
      `INSERT INTO branches (organization_id, name, location)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, lower(name))
       DO UPDATE SET location = EXCLUDED.location`,
      [organizationId, branch.name, branch.location],
    );
  }

  for (const product of products) {
    await client.query(
      `INSERT INTO products (sku, name, description, unit_price, organization_id, unit_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (sku) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             unit_price = EXCLUDED.unit_price,
             organization_id = EXCLUDED.organization_id,
             unit_id = EXCLUDED.unit_id`,
      [product.sku, product.name, product.description, product.unitPrice, organizationId, unitId],
    );
  }

  for (const row of stock) {
    await client.query(
      `INSERT INTO branch_inventory (branch_id, product_id, stock_quantity, reorder_threshold)
       VALUES (
         (SELECT id FROM branches WHERE organization_id = $1 AND lower(name) = lower($2)),
         (SELECT id FROM products WHERE sku = $3),
         $4,
         $5
       )
       ON CONFLICT (branch_id, product_id)
       DO UPDATE SET stock_quantity = EXCLUDED.stock_quantity,
                     reorder_threshold = EXCLUDED.reorder_threshold,
                     updated_at = now()`,
      [organizationId, row.branch, row.sku, row.quantity, row.reorder],
    );
  }

  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
}

const counts = await db.query(
  `SELECT
     (SELECT COUNT(*)::int FROM branches WHERE organization_id = $1) AS branches,
     (SELECT COUNT(*)::int FROM products WHERE organization_id = $1) AS products,
     (SELECT COUNT(*)::int FROM branch_inventory) AS inventory`,
  [organizationId],
);
console.log('Seed complete.', counts.rows[0]);
console.log(`Sign in with ${ownerEmail} / ${ownerPassword}`);
await db.end();
