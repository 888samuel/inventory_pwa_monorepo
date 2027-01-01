import { Router } from 'express';
import { getDb } from '../db.js';
import { priceModeFor } from '../orgSettings.js';
import { hasPermission, membershipFor } from '../permissions.js';
const router = Router();

// Prices travel as text so money never depends on binary floats.
function parsePrice(value, label = 'unit_price') {
  if (value === undefined || value === null || String(value).trim() === '') return { cents: null };
  const raw = String(value).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { error: `${label} must be a price like 93.78` };
  }
  return { cents: Math.round(Number(raw) * 100) };
}

function isUniqueSkuError(error) {
  return error.code === '23505' && error.constraint === 'idx_products_sku_per_org';
}

router.get('/', async (req, res) => {
    const userId = req.user.id;
    if(!userId){
        return res.status(401).json({error:'login required'});
    }
    const db = await getDb();
    const products=await db.query(
        `select products.id, products.sku, products.name, products.unit_price, products.cost_price, units.code as unit
        from products
        JOIN memberships ON memberships.organization_id = products.organization_id
        JOIN units ON units.id = products.unit_id
        WHERE memberships.user_id = $1
        ORDER BY products.name, products.id`,
        [userId]
    )
    return res.json(products.rows);
});
router.post('/', async (req, res) => {
  const userId = req.user.id;
  if (!userId) {
    return res.status(401).json({ error: 'Login required' });
  }

  const { sku, name, unit_price, cost_price, unit } = req.body;
  if (!sku || !name || !unit) {
    return res.status(400).json({ error: 'sku, name, and unit are required' });
  }

  const price = parsePrice(unit_price);
  if (price.error) return res.status(400).json({ error: price.error });
  const cents = price.cents;
  const cost = parsePrice(cost_price, 'cost_price');
  if (cost.error) return res.status(400).json({ error: cost.error });

  try {
    const db = await getDb();
    const membership = await membershipFor(db, userId);
    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of any organization' });
    }
    if (!await hasPermission(db, membership, 'products.manage')) {
      return res.status(403).json({ error: 'You cannot add products' });
    }

    const organizationId = membership.organization_id;
    const priceMode = await priceModeFor(db, organizationId);
    if (priceMode === 'fixed' && cents == null) {
      return res.status(400).json({ error: 'Enter a price. Prices are set on the product.' });
    }
    const unitRow = await db.query(`SELECT id FROM units WHERE code = $1`, [unit]);
    if (unitRow.rows.length === 0) {
      return res.status(400).json({ error: 'Choose a unit from the list' });
    }

    const product = await db.query(
      `INSERT INTO products (sku, name, unit_price, cost_price, organization_id, unit_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, sku, name, unit_price, cost_price, organization_id`,
      [String(sku).trim(), String(name).trim(), cents, cost.cents, organizationId, unitRow.rows[0].id]
    );
    return res.status(201).json(product.rows[0]);
  } catch (error) {
    if (isUniqueSkuError(error)) {
      return res.status(409).json({ error: 'SKU is already used' });
    }
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

router.patch('/:id', async (req, res) => {
  const userId = req.user.id;
  const productId = Number(req.params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return res.status(404).json({ error: 'Product not found' });
  }

  const { sku, name, unit_price, cost_price, unit } = req.body;
  if (!sku || !name || !unit) {
    return res.status(400).json({ error: 'sku, name, and unit are required' });
  }

  const price = parsePrice(unit_price);
  if (price.error) return res.status(400).json({ error: price.error });
  const cents = price.cents;
  const cost = parsePrice(cost_price, 'cost_price');
  if (cost.error) return res.status(400).json({ error: cost.error });

  const db = await getDb();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const membership = await membershipFor(client, userId);
    if (!membership) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You are not a member of any organization' });
    }
    if (!await hasPermission(client, membership, 'products.manage')) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot change products' });
    }
    const organizationId = membership.organization_id;

    const priceMode = await priceModeFor(client, organizationId);
    if (priceMode === 'fixed' && cents == null) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Enter a price. Prices are set on the product.' });
    }
    const unitRow = await client.query(`SELECT id FROM units WHERE code = $1`, [unit]);
    if (unitRow.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Choose a unit from the list' });
    }

    const product = await client.query(
      `UPDATE products
       SET sku = $1, name = $2, unit_price = $3, cost_price = $4, unit_id = $5
       WHERE id = $6 AND organization_id = $7
       RETURNING id, sku, name, unit_price, cost_price, organization_id`,
      [String(sku).trim(), String(name).trim(), cents, cost.cents, unitRow.rows[0].id, productId, organizationId]
    );
    if (product.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }
    await client.query('COMMIT');
    return res.json(product.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    if (isUniqueSkuError(error)) {
      return res.status(409).json({ error: 'SKU is already used' });
    }
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

router.delete('/:id', async (req, res) => {
  const userId = req.user.id;
  const productId = Number(req.params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return res.status(404).json({ error: 'Product not found' });
  }

  const db = await getDb();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const membership = await membershipFor(client, userId);
    if (!membership) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You are not a member of any organization' });
    }
    if (!await hasPermission(client, membership, 'products.manage')) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot remove products' });
    }
    const organizationId = membership.organization_id;

    const found = await client.query(
      `SELECT id FROM products WHERE id = $1 AND organization_id = $2`,
      [productId, organizationId]
    );
    if (found.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Product not found' });
    }

    const history = await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM stock_transactions WHERE product_id = $1) AS movements,
         (SELECT COUNT(*)::int FROM transfer_orders WHERE product_id = $1) AS transfers,
         (SELECT COALESCE(SUM(stock_quantity), 0)::int FROM branch_inventory WHERE product_id = $1) AS on_hand`,
      [productId]
    );
    const row = history.rows[0];
    if (row.movements > 0 || row.transfers > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'This product already has sales, purchases, or transfers, so it cannot be removed. Rename it instead.',
      });
    }
    if (row.on_hand > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `This product still has ${row.on_hand} in stock. Set the stock to 0 before removing it.`,
      });
    }

    await client.query(`DELETE FROM branch_inventory WHERE product_id = $1`, [productId]);
    await client.query(`DELETE FROM products WHERE id = $1 AND organization_id = $2`, [productId, organizationId]);
    await client.query('COMMIT');
    return res.json({ ok: true });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

router.post('/import', async (req, res) => {
  const userId = req.user.id;
  if (!userId) return res.status(401).json({ error: 'Login required' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || rows.length === 0) return res.status(400).json({ error: 'The file has no rows to save' });
  if (rows.length > 500) return res.status(400).json({ error: 'Only 500 rows can be imported at once' });

  const db = await getDb();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const membership = await membershipFor(client, userId);
    if (!membership) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You are not a member of any organization' });
    }
    if (!await hasPermission(client, membership, 'products.manage')) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You cannot add products' });
    }
    const organizationId = membership.organization_id;
    const priceMode = await priceModeFor(client, organizationId);
    const errors = [];
    const ready = [];
    for (const item of rows) {
      const row = Number(item.row) || 0;
      const sku = String(item.sku || '').trim();
      const name = String(item.name || '').trim();
      const unit = String(item.unit || '').trim();
      const price = String(item.price ?? '').trim();
      if (!sku || !name || !unit) {
        errors.push({ row, message: 'SKU, name, and unit are required' });
        continue;
      }
      if (priceMode === 'fixed' && price === '') {
        errors.push({ row, message: 'Enter a price. Prices are set on the product.' });
        continue;
      }
      let cents = null;
      if (price !== '') {
        if (!/^\d+(\.\d{1,2})?$/.test(price)) {
          errors.push({ row, message: 'Price must look like 45.34, or be left empty' });
          continue;
        }
        cents = Math.round(Number(price) * 100);
      }
      const unitRow = await client.query(`SELECT id FROM units WHERE code = $1`, [unit]);
      if (unitRow.rows.length === 0) {
        errors.push({ row, message: 'Choose a unit from the list' });
        continue;
      }
      ready.push({ row, sku, name, cents, unitId: unitRow.rows[0].id });
    }
    if (errors.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Fix the rows and try again', errors });
    }
    for (const item of ready) {
      try {
        await client.query(
          `INSERT INTO products (sku, name, unit_price, organization_id, unit_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [item.sku, item.name, item.cents, organizationId, item.unitId]
        );
      } catch (error) {
        if (isUniqueSkuError(error)) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: 'SKU is already used',
            errors: [{ row: item.row, message: 'SKU is already used' }],
          });
        }
        throw error;
      }
    }
    await client.query('COMMIT');
    return res.status(201).json({ saved: ready.length });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

export default router;
