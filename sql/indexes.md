# Part 1: indexes for 10M orders

I tested this instead of guessing. `sql/bench.sql` generates 10M orders (1,000 suppliers, 6 years, ~85% delivered with ~1 in 4 late, ~2% open, ~3% cancelled; table size 865 MB). Each query was timed with `EXPLAIN ANALYZE` on Postgres 16, warm cache, laptop Docker.

| Query | No index | With index | Index |
|---|---|---|---|
| API: `supplier_id=42&status=open`, page 1 | 483 ms | **0.19 ms** | `(supplier_id, status, id)` |
| API: total count for `status=open` | 166 ms | **18 ms** | partial `WHERE status='open'` |
| API: `status=open`, page 1 | 0.31 ms | 0.17 ms | not needed: the primary key already finds 50 open rows fast |
| API: page 20,000 (`OFFSET 999950`) | 157 ms | 141 ms | no index fixes this, see below |
| Q1: supplier totals for 2026 | 959 ms | 1,006 ms | **no gain** from a 358 MB covering partial index |
| Q1 from a monthly summary table | | **6 ms** | materialized view |
| Q2: late orders | 417 ms | 294 ms | two partial indexes, and only after a `UNION ALL` rewrite |

The baseline was measured after `VACUUM ANALYZE`. My first run was before vacuum and showed fake gains, such as Q1 at 1.75 s. Measuring again is what showed the Q1 index was useless.

## What I would add

```sql
-- 1. List orders by supplier (and status), newest pages by id.
--    Also indexes the foreign key: Postgres does not do that by itself,
--    and without it every supplier delete or join scans all of orders.
CREATE INDEX CONCURRENTLY orders_supplier_status_id ON orders (supplier_id, status, id);

-- 2. Open orders are ~2% of rows, so a partial index is tiny (4 MB of 10M rows).
--    It serves "status=open" counts and "open and overdue" (half of Q2).
CREATE INDEX CONCURRENTLY orders_open_due ON orders (due_date) INCLUDE (supplier_id)
    WHERE status = 'open';
```

Both are also in `sql/schema.sql`. `CONCURRENTLY` builds the index without locking writes on a live table. It can't be used inside a transaction, so the schema file uses a plain `CREATE INDEX`.

## What I would not add, and why

- **A plain index for Q1.** Q1 reads a whole year, 1.44M rows. The best index I tried (358 MB, covering, partial) made no difference: 959 ms → 1,006 ms. Nearly all the time goes to adding up 1.44M rows, and no index removes that work. Reports like this should read a **pre-aggregated table**: per supplier per month, `order_count` and `total_amount`. It is updated when orders change, or it is a materialized view refreshed every night. That table has 72K rows instead of 10M, and Q1 drops to **6 ms**.
- **Q2 as written.** `COALESCE(delivered_date, today) > due_date` can't use an index. Splitting it into `delivered AND delivered_date > due_date` `UNION ALL` `open AND due_date < today` lets each half use a small partial index: 417 ms → 294 ms. That's a modest gain for an extra 60 MB index. For a daily report I'd use the same summary-table approach.
- **An index on every column.** Every index slows down every `INSERT`/`UPDATE` and takes disk space. The 5 indexes I tried added 1.1 GB on top of an 865 MB table. Add an index only for a query that is actually run, and check `pg_stat_user_indexes` for indexes that are never used.

## Pagination at 10M rows

- **Deep `OFFSET` stays slow even with an index.** Postgres still walks past the 999,950 skipped rows. Use **keyset pagination**: `WHERE id > :last_id ORDER BY id LIMIT 50`. It costs the same on page 1 and page 20,000.
- **An exact `COUNT(*)` for "total pages" re-scans every matching row on every request.** Cap it, use the planner's estimate, or return only `has_next_page`.

## Reproduce

```sh
docker compose exec -T db createdb -U orders bench
docker compose exec -T db psql -U orders -d bench -f /sql/bench.sql   # ~90 s
# then run the queries with EXPLAIN (ANALYZE, BUFFERS) before/after the CREATE INDEX lines
```

Note: Docker's default 64 MB `/dev/shm` is too small for a parallel `VACUUM` on this table. Use `VACUUM (ANALYZE, PARALLEL 0)`, or set `shm_size` in compose.
