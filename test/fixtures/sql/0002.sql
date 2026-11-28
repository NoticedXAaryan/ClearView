ALTER TABLE orders ADD COLUMN status text NOT NULL DEFAULT 'new';
ALTER TABLE orders DROP COLUMN note;
ALTER TABLE orders RENAME COLUMN total_cents TO total;
ALTER TABLE "accounts" RENAME TO "customers";
DROP TABLE IF EXISTS temp_junk;
CREATE UNIQUE INDEX orders_status_idx ON orders (status);
CREATE VIEW open_orders AS SELECT * FROM orders WHERE status = 'new';
