-- Load suppliers and orders from data/task_data.json.
-- Run inside the db container (docker-compose mounts ./data and ./sql read-only).
-- Postgres parses the JSON itself: jsonb_populate_recordset maps JSON keys to
-- columns by name, so every value goes through the table's types and CHECKs.

\set ON_ERROR_STOP on
\set data `cat /data/task_data.json`

BEGIN;

TRUNCATE orders, suppliers;

INSERT INTO suppliers (id, name)
SELECT id, name
FROM jsonb_populate_recordset(NULL::suppliers, :'data'::jsonb -> 'suppliers');

INSERT INTO orders (id, supplier_id, amount, status, order_date, due_date, delivered_date)
SELECT id, supplier_id, amount, status, order_date, due_date, delivered_date
FROM jsonb_populate_recordset(NULL::orders, :'data'::jsonb -> 'orders');

COMMIT;
