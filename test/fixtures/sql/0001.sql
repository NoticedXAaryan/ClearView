-- comment with ; semicolon
CREATE TABLE "public"."accounts" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" varchar(255) NOT NULL,
  "meta" jsonb DEFAULT '{"a": 1}'::jsonb,
  CONSTRAINT "accounts_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  total_cents numeric(12, 2) NOT NULL DEFAULT 0,
  note text
);
CREATE TABLE order_lines (order_id integer, sku text, qty integer, PRIMARY KEY (order_id, sku), FOREIGN KEY (order_id) REFERENCES orders (id));
CREATE TABLE temp_junk (id int);
DO $$ BEGIN CREATE TABLE not_real (id int); END $$;
