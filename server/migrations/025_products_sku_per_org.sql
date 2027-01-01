ALTER TABLE products DROP CONSTRAINT products_sku_key;

CREATE UNIQUE INDEX idx_products_sku_per_org
  ON products (organization_id, lower(sku));
