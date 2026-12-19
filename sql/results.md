# Part 1: query results

These come from `sql/queries.sql`, run on the seeded data. "Today" is 2026-12-01.

```sh
docker compose up -d --wait && ./scripts/db-reset.sh
docker compose exec -T db psql -U orders -d orders -f /sql/queries.sql
```

## Q1: orders and total per supplier (2026, not cancelled)

```
 id |       name        | order_count | total_amount
----+-------------------+-------------+--------------
  3 | Gamma Plastics    |           3 |     40500.00
  1 | Alpha Components  |           3 |     35000.00
  2 | Beta Logistics    |           2 |     12000.00
  4 | Delta Electronics |           2 |      5500.00
  5 | Epsilon Labs      |           0 |            0
```

- Delta has 2 orders, not 3, because order 111 was placed on 2025-12-20. It was delivered in 2026, but the task filters on the order date.
- Beta's order 106 is cancelled, so it is excluded.
- Epsilon Labs has no orders. It still appears because of the `LEFT JOIN`.

## Q2: suppliers with 2+ late orders

```
 id |       name       | late_orders | avg_days_late
----+------------------+-------------+---------------
  3 | Gamma Plastics   |           3 |           7.0
  1 | Alpha Components |           2 |           8.0
```

These are the late orders behind the totals:

```
 id  | supplier | status    | due_date   | delivered  | days_late
-----+----------+-----------+------------+------------+----------
 102 | Alpha    | delivered | 2026-09-15 | 2026-09-20 |  5
 103 | Alpha    | open      | 2026-11-20 |            | 11   (counted to today)
 105 | Beta     | delivered | 2026-09-12 | 2026-09-15 |  3   (only 1 late, below the minimum)
 107 | Gamma    | delivered | 2026-09-01 | 2026-09-11 | 10
 108 | Gamma    | delivered | 2026-10-16 | 2026-10-20 |  4
 109 | Gamma    | open      | 2026-11-24 |            |  7   (counted to today)
```

## Decisions

- **An open order is late if its due date is strictly before today.** Order 112 is due 2026-12-01, which is today. The task says "the due date has already passed", and today has not passed yet, so 112 is not late.
- **Delivered on the due date counts as on time.** Order 104 was due and delivered on 07-20.
- **Days late for an open order are counted up to today**, since the delay is still running.
- **The average is rounded to 1 decimal place.**
