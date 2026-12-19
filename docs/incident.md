# Part 4b: incident analysis, orders screen slow after v2.4.0

## Root cause: an N+1 query added in v2.4.0 ran the connection pool dry

v2.4.0 ("show supplier details in orders list") loads the supplier **separately for each order on the page**:

```
before:  1 query for the page + 1 count                       =  2 queries
after:   1 query for the page + 1 count + 50 supplier queries = 52 queries   (page_size=50)
```

52 = 2 + 50 is exactly the page size. A new query for every row on the page is the signature of N+1.

**What each log line tells us:**

| Time | Line | What it tells us |
|---|---|---|
| 13:55 | 180 ms, `sql_queries=2` | The healthy baseline. |
| 14:00 | Deploy v2.4.0, "supplier details in orders list" | The only change, and it touches exactly this screen. |
| 14:06 | 2,900 ms, **`sql_queries=52`** | Same request, 26× the queries. Latency jumped on the very next request after the deploy. |
| 14:15 | 8,100 ms, still 52 queries | The query count didn't change, but latency nearly tripled. The extra time is **waiting**, not work (see 14:16). |
| 14:16 | Pool **100/100** in use, **37 waiting** | Every connection is busy and requests queue for one. |
| 14:17 | *Timeout waiting for a connection from the pool* | Queued requests give up. This is the "sometimes doesn't load". |
| 14:18 | DB CPU 35%, app CPU 40%, **normal traffic** | Not a traffic spike and not an overloaded database. Each query is cheap; there are just 26× more round trips. |

**Why the pool ran out at normal traffic.** Connections in use ≈ requests per second × how long each request holds a connection (Little's law). Each request now makes 52 sequential round trips instead of 2, so it holds its connection about 25× longer. The same traffic therefore needs about 25× more connections than before. Once all 100 are busy, new requests wait in line, latency climbs (2.9 s → 8.1 s), and requests start timing out.

## The first 15 minutes

1. **(0–3 min) Confirm and announce.** Open an incident channel and post a short status. The deploy time and the query-count jump (2 → 52) line up, which is enough evidence to act. Don't start debugging in production.
2. **(3–10 min) Roll back to the previous version (v2.3.x).** The deploy triggered this, and rolling back is the fastest safe fix. If the deploy included a migration that can't be rolled back, turn the feature off with its flag, or ship a hotfix that drops supplier details from the list.
3. **(10–15 min) Verify recovery** on the dashboards:
   - p95 latency back to about 200 ms
   - `sql_queries=2`
   - pool usage back to normal with nothing waiting, and no new pool timeouts
   - then post an update and keep watching.
4. **Afterwards:** a blameless postmortem.

## The permanent fix

Load the suppliers **in the same query**:

```sql
SELECT o.*, s.name AS supplier_name
FROM orders o
JOIN suppliers s ON s.id = o.supplier_id
WHERE ... ORDER BY o.id LIMIT 50 OFFSET ...
```

With EF Core that's `.Include(o => o.Supplier)` or a `Select` projection. If a JOIN isn't possible, batch it: one `WHERE id = ANY(@ids)` for all suppliers on the page. Either way, the request runs 2 queries **whatever the page size**. Ship it with a query-count test, then roll it out to a canary first.

This repo's `GET /api/orders` works this way. One test asserts it, and it fails if anyone reintroduces a per-row query:

```ts
it('runs 2 SQL queries whatever the page size', ...)   // backend/test/orders.e2e-spec.ts
```

## "Let's raise the pool to 500"

No. That would make things worse, not better:

- **It doesn't fix the cause.** Every request would still make 52 round trips. At best the page takes 2.9 s instead of timing out, which is still 16× slower than before.
- **The database pays for it.** Each Postgres connection is a separate server process with its own memory. Typical `max_connections` is in the low hundreds, shared by **every** app instance and service. 500 per instance × N instances would exhaust it, and then other services fail to connect too. The incident spreads.
- **More concurrency means more contention.** 5× more parallel queries push DB CPU and lock waits up, and everything slows down, including healthy endpoints.
- **The pool limit is a safety valve.** It caps how much load the app can put on the database. Removing it turns a slow page into a database outage.

Size the pool from measurements, such as the database's core count and query latency. Don't use it to absorb a code regression. A temporary small increase can buy minutes, but it is not the fix.

## Preventing it next time

- **Test query counts.** Assert the number of SQL queries per endpoint, as in our e2e test. In .NET, an EF Core `DbCommandInterceptor` can count them. Turn off ORM lazy loading so N+1 can't happen silently.
- **Load-test with real page sizes.** A perf check in CI for key endpoints, with p95 latency compared to the last release. This change would show as 180 ms → 2.9 s before reaching users.
- **Observability.** Dashboards and alerts on queries per request, p95 latency, pool utilization and pool wait time, with deploy markers on every graph. APM traces such as Datadog show N+1 at a glance: 50 identical spans in one request.
- **Safer deploys.** A canary or progressive rollout with automatic rollback when the latency or error SLO is breached. This would have rolled back at 14:06 by itself.
- **Code review.** Treat "a query inside a loop" as a review checklist item.
