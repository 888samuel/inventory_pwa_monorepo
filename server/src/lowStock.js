export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export async function syncLowStock(client, { branchId, productId }) {
  const result = await client.query(
    `SELECT branch_inventory.stock_quantity,
            branch_inventory.reorder_threshold,
            branch_inventory.low_stock_notified,
            products.name AS product_name,
            products.organization_id,
            units.code AS unit,
            branches.name AS branch_name
     FROM branch_inventory
     JOIN products ON products.id = branch_inventory.product_id
     JOIN units ON units.id = products.unit_id
     JOIN branches ON branches.id = branch_inventory.branch_id
     WHERE branch_inventory.branch_id = $1
       AND branch_inventory.product_id = $2
     FOR UPDATE OF branch_inventory`,
    [branchId, productId]
  );
  if (result.rows.length === 0) return;
  const row = result.rows[0];
  const threshold = Math.max(0, Number(row.reorder_threshold) || 0);
  const isLow = threshold > 0 && row.stock_quantity < threshold;
  const body = `${row.product_name} is low at ${row.branch_name}: ${row.stock_quantity} ${row.unit} left (reorder level ${threshold}).`;

  if (isLow && !row.low_stock_notified) {
    const recipients = await client.query(
      `SELECT DISTINCT memberships.user_id
       FROM memberships
       WHERE memberships.organization_id = $1
         AND (
           memberships.role = 'owner'
           OR memberships.manages_all
           OR EXISTS (
             SELECT 1 FROM membership_branches
             WHERE membership_branches.membership_id = memberships.id
               AND membership_branches.branch_id = $2
           )
         )`,
      [row.organization_id, branchId]
    );
    for (const recipient of recipients.rows) {
      await client.query(
        `INSERT INTO notifications (user_id, organization_id, kind, product_id, branch_id, body)
         VALUES ($1, $2, 'stock.low', $3, $4, $5)`,
        [recipient.user_id, row.organization_id, productId, branchId, body]
      );
    }
    await client.query(
      `UPDATE branch_inventory
       SET low_stock_notified = true
       WHERE branch_id = $1 AND product_id = $2`,
      [branchId, productId]
    );
    return;
  }

  if (isLow) {
    await client.query(
      `UPDATE notifications
       SET body = $4
       WHERE kind = 'stock.low'
         AND organization_id = $1
         AND branch_id = $2
         AND product_id = $3
         AND read_at IS NULL`,
      [row.organization_id, branchId, productId, body]
    );
    return;
  }

  if (row.low_stock_notified) {
    await client.query(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, now())
       WHERE kind = 'stock.low'
         AND organization_id = $1
         AND branch_id = $2
         AND product_id = $3
         AND read_at IS NULL`,
      [row.organization_id, branchId, productId]
    );
    await client.query(
      `UPDATE branch_inventory
       SET low_stock_notified = false
       WHERE branch_id = $1 AND product_id = $2`,
      [branchId, productId]
    );
  }
}
