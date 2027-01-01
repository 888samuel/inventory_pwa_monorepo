ALTER TABLE branch_inventory
  ADD COLUMN low_stock_notified boolean NOT NULL DEFAULT false;

ALTER TABLE notifications
  ADD COLUMN product_id integer REFERENCES products(id) ON DELETE SET NULL,
  ADD COLUMN branch_id integer REFERENCES branches(id) ON DELETE SET NULL;

CREATE INDEX idx_notifications_low_stock
  ON notifications(branch_id, product_id)
  WHERE kind = 'stock.low' AND read_at IS NULL;
