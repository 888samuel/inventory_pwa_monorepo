ALTER TABLE products
  ADD COLUMN cost_price integer CHECK (cost_price IS NULL OR cost_price >= 0);

ALTER TABLE stock_transactions
  ADD COLUMN unit_cost integer CHECK (unit_cost IS NULL OR unit_cost >= 0);

-- Backfill product cost from the weighted average of purchase buying prices.
UPDATE products
SET cost_price = purchases.cost
FROM (
  SELECT stock_transactions.product_id,
         ROUND(
           SUM(stock_transactions.unit_price * stock_transactions.quantity)::numeric
           / SUM(stock_transactions.quantity)
         )::int AS cost
  FROM stock_transactions
  WHERE stock_transactions.type = 'IN'
    AND stock_transactions.unit_price IS NOT NULL
  GROUP BY stock_transactions.product_id
) purchases
WHERE products.id = purchases.product_id
  AND products.cost_price IS NULL;

-- Snapshot cost on existing sales so past profit stays stable.
UPDATE stock_transactions
SET unit_cost = products.cost_price
FROM products
WHERE products.id = stock_transactions.product_id
  AND stock_transactions.type = 'OUT'
  AND stock_transactions.unit_cost IS NULL
  AND products.cost_price IS NOT NULL;
