ALTER TABLE branch_inventory
  ADD COLUMN defect_quantity integer NOT NULL DEFAULT 0 CHECK (defect_quantity >= 0);

CREATE TABLE sale_notes (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id integer NOT NULL REFERENCES stock_transactions(id),
  note_type text NOT NULL CHECK (note_type IN ('debit', 'credit')),
  reason text NOT NULL CHECK (reason IN ('mistake', 'return')),
  quantity integer CHECK (quantity IS NULL OR quantity > 0),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  item_disposition text CHECK (item_disposition IS NULL OR item_disposition IN ('restock', 'defect')),
  note_text text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (reason = 'return' AND note_type = 'credit' AND quantity IS NOT NULL AND item_disposition IS NOT NULL)
    OR (reason = 'mistake' AND quantity IS NULL AND item_disposition IS NULL)
  )
);

CREATE INDEX idx_sale_notes_sale ON sale_notes(sale_id);
