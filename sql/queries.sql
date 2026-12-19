-- Part 1 queries. "Today" is fixed at 2026-12-01 by the task
-- (in production this would be CURRENT_DATE).

-- Q1. Per supplier: number of orders and total amount, for orders placed in
--     2026 that were not cancelled. All suppliers, including ones with no
--     orders. Highest total first.
--
-- The order filters sit in the LEFT JOIN's ON clause, not in WHERE:
-- a WHERE on o.* would drop suppliers with no matching orders (Epsilon Labs).
-- The year is a date range, not EXTRACT(YEAR ...), so an index on order_date
-- can be used.
SELECT s.id,
       s.name,
       COUNT(o.id)                AS order_count,
       COALESCE(SUM(o.amount), 0) AS total_amount
FROM suppliers s
LEFT JOIN orders o
       ON o.supplier_id = s.id
      AND o.status <> 'cancelled'
      AND o.order_date >= DATE '2026-01-01'
      AND o.order_date <  DATE '2027-01-01'
GROUP BY s.id, s.name
ORDER BY total_amount DESC, s.name;


-- Q2. Suppliers with 2 or more late orders: how many, and average days late.
--     Late = delivered after the due date, or not delivered yet and the due
--     date has already passed. Cancelled orders do not count.
--
-- COALESCE(delivered_date, today) gives one rule for both cases:
-- a delivered order is compared on its delivered date, an open one on today.
-- "Already passed" is strict: order 112 is due exactly today, so it is not late.
-- In Postgres, date - date is a whole number of days.
WITH late AS (
    SELECT supplier_id,
           COALESCE(delivered_date, DATE '2026-12-01') - due_date AS days_late
    FROM orders
    WHERE status <> 'cancelled'
      AND COALESCE(delivered_date, DATE '2026-12-01') > due_date
)
SELECT s.id,
       s.name,
       COUNT(*)                  AS late_orders,
       ROUND(AVG(l.days_late), 1) AS avg_days_late
FROM late l
JOIN suppliers s ON s.id = l.supplier_id
GROUP BY s.id, s.name
HAVING COUNT(*) >= 2
ORDER BY late_orders DESC, avg_days_late DESC;
