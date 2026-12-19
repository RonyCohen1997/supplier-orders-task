-- Index benchmark: 10M generated orders in a separate "bench" database.
-- Run: docker compose exec -T db psql -U orders -d bench -f /sql/bench.sql
-- (create it once: docker compose exec -T db createdb -U orders bench)
-- Mix: 1,000 suppliers, 6 years of orders, ~85% delivered (~1 in 4 late),
-- ~2% open, ~3% cancelled.

\set ON_ERROR_STOP on
\i /sql/schema.sql
-- Start with no secondary indexes, to measure the baseline.
DROP INDEX orders_supplier_status_id, orders_open_due;

INSERT INTO suppliers (id, name)
SELECT g, 'Supplier ' || g FROM generate_series(1, 1000) g;

INSERT INTO orders (id, supplier_id, amount, status, order_date, due_date, delivered_date)
SELECT g,
       1 + (random() * 999)::int,
       (100 + random() * 50000)::numeric(12,2),
       st,
       od,
       due,
       CASE WHEN st = 'delivered' THEN GREATEST(od, due - 9 + (random() * 12)::int) END
FROM (SELECT *, od + 7 + (random() * 23)::int AS due FROM (
    SELECT g,
           CASE WHEN r < 0.02 THEN 'open' WHEN r < 0.05 THEN 'cancelled' ELSE 'delivered' END AS st,
           CASE WHEN r < 0.02 THEN DATE '2026-12-01' - (random() * 60)::int
                ELSE DATE '2021-01-01' + (random() * 2100)::int END AS od
    FROM (SELECT g, random() AS r FROM generate_series(1, 10000000) g) x
) y) z;

-- VACUUM sets the visibility map (needed for index-only scans). PARALLEL 0:
-- Docker's default 64 MB /dev/shm is too small for a parallel vacuum here.
VACUUM (ANALYZE, PARALLEL 0) orders;
