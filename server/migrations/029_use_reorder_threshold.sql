ALTER TABLE branch_inventory
  ALTER COLUMN reorder_threshold SET DEFAULT 5;

UPDATE branch_inventory
SET reorder_threshold = 5
WHERE reorder_threshold IS DISTINCT FROM 5;

WITH low AS (
  SELECT branch_inventory.branch_id,
         branch_inventory.product_id,
         branch_inventory.stock_quantity,
         products.organization_id,
         products.name AS product_name,
         units.code AS unit,
         branches.name AS branch_name
  FROM branch_inventory
  JOIN products ON products.id = branch_inventory.product_id
  JOIN units ON units.id = products.unit_id
  JOIN branches ON branches.id = branch_inventory.branch_id
  WHERE branch_inventory.stock_quantity < branch_inventory.reorder_threshold
    AND branch_inventory.low_stock_notified = false
),
recipients AS (
  SELECT DISTINCT low.branch_id,
         low.product_id,
         low.stock_quantity,
         low.organization_id,
         low.product_name,
         low.unit,
         low.branch_name,
         memberships.user_id
  FROM low
  JOIN memberships ON memberships.organization_id = low.organization_id
  WHERE memberships.role = 'owner'
     OR memberships.manages_all
     OR EXISTS (
       SELECT 1 FROM membership_branches
       WHERE membership_branches.membership_id = memberships.id
         AND membership_branches.branch_id = low.branch_id
     )
)
INSERT INTO notifications (user_id, organization_id, kind, product_id, branch_id, body)
SELECT recipients.user_id,
       recipients.organization_id,
       'stock.low',
       recipients.product_id,
       recipients.branch_id,
       recipients.product_name || ' is low at ' || recipients.branch_name || ': '
         || recipients.stock_quantity || ' ' || recipients.unit || ' left (reorder level 5).'
FROM recipients;

UPDATE branch_inventory
SET low_stock_notified = (stock_quantity < reorder_threshold);
