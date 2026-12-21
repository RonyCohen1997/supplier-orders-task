# Supplier orders: Full-Stack & AI home task

A small internal system for purchase orders from suppliers: SQL reports, a REST API, a React screen, a data-cleaning report and an AI assistant over supplier notes. "Today" is fixed at **2026-12-01** wherever a calculation needs it, as the task specifies.

| Part | Where | Stack |
|---|---|---|
| 1. SQL | [`sql/`](sql/): [queries](sql/queries.sql), [results](sql/results.md), [indexes, measured on 10M rows](sql/indexes.md) | PostgreSQL 16 |
| 2. REST API | [`backend/`](backend/) | NestJS 12 + `pg`, Vitest + Supertest |
| 3. React | [`frontend/`](frontend/) | Vite + React 19 + TS |
| 4. Code review & incident | [`docs/code-review.md`](docs/code-review.md), [`docs/incident.md`](docs/incident.md) | written |
| 5. Python | [`analytics/`](analytics/) ([decisions](analytics/README.md)) | Python 3.10+, standard library, pytest |
| 6. AI assistant | [`ai/`](ai/) ([answers](ai/answers.md)) | Python, local LLM via Ollama |

## Install and run on a new computer

### 1. Install the tools (once)

| Tool | Version | Check | Get it |
|---|---|---|---|
| Git | any | `git --version` | https://git-scm.com |
| Docker Desktop (running) | any recent | `docker compose version` | https://docs.docker.com/get-docker |
| Node.js | 22.12+ (CI uses 24) | `node --version` | https://nodejs.org |
| Python | 3.10+ | `python3 --version` | https://python.org |
| Ollama (optional) | any | `ollama --version` | https://ollama.com (only for real LLM answers in Part 6) |

Windows: run the commands below in **Git Bash** or **WSL**, and replace `.venv/bin/` with `.venv/Scripts/`.

### 2. Get the code and install dependencies

```sh
git clone https://github.com/RonyCohen1997/supplier-orders-task.git
cd supplier-orders-task

(cd backend  && npm ci)
(cd frontend && npm ci)
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
```

### 3. Start the database and load the data

```sh
docker compose up -d --wait   # Postgres 16 on localhost:5434 (user/password/db: orders)
./scripts/db-reset.sh         # schema + data/task_data.json; safe to rerun
```

### 4. Run all the tests

From the repo root:

```sh
(cd backend  && npm test)     # 27 e2e tests: real HTTP + real Postgres (own database: orders_test)
(cd frontend && npm test)     # 4 tests: loading / error + retry / empty / stale response
.venv/bin/python -m pytest    # 46 tests: delivery report + AI pipeline (fake model, no Ollama needed)
```

All three should end with every test passed. The backend tests need the database from step 3. GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, build and all three suites on every push.

### 5. Run each part

```sh
# Part 1: the two queries
docker compose exec -T db psql -U orders -d orders -f /sql/queries.sql

# Part 2: API on http://localhost:3000 (terminal 1)
(cd backend && npm run start:dev)
curl 'localhost:3000/api/orders?status=open&page=1&page_size=10'
curl -X POST localhost:3000/api/orders/103/deliver -H 'content-type: application/json' \
     -d '{"delivered_date":"2026-12-01"}'

# Part 3: UI on http://localhost:5173, proxies /api to the API (terminal 2, API must be running)
(cd frontend && npm run dev)

# Part 5: delivery report
python3 analytics/delivery_report.py

# Part 6: AI assistant (needs Ollama running)
ollama pull qwen3:4b-instruct
python3 ai/assistant.py                                   # the 4 task questions
python3 ai/assistant.py "your question" --show-prompt     # any question, with the full prompt
```

### Stop and clean up

```sh
docker compose down       # stop the database, keep the data
docker compose down -v    # stop and delete the data
```

## API

**`GET /api/orders`**
- Optional filters: `status` (open | delivered | cancelled) and `supplier_id`.
- Paging: `page` (default 1) and `page_size` (default 20, maximum 100).
- Returns `{ data: [order with supplier {id, name}], pagination: { page, page_size, total, total_pages } }`.

**`POST /api/orders/{id}/deliver`** with body `{ "delivered_date": "YYYY-MM-DD" }`

| Result | Status |
|---|---|
| Delivered; returns the updated order | **200** |
| Bad id or date (format, impossible day, unknown field), or delivered before the order date | **400** |
| No such order | **404** |
| Order already delivered, or cancelled | **409** |

Errors use Nest's standard shape, `{ statusCode, message, error }`, and `message` says exactly what is wrong.

## Main decisions and assumptions

- **Postgres, not SQLite.** It is close to production, and lets me show constraints, partial indexes and a real connection pool. It runs with one Docker command.
- **The database enforces the rules too:** CHECK constraints for status, amount > 0, and date order, plus "delivered ⇔ has a delivered date". The API gives friendly messages; the database guarantees correctness even if other code writes to it.
- **`pg` with plain SQL, no ORM.** Every query is visible and easy to explain. Values always go in as `$n` parameters.
- **Deliver is one atomic `UPDATE … WHERE status='open' AND order_date <= $date`.** Two concurrent requests cannot both deliver an order, and a test fires 10 at once to check it. If no row changes, a second query picks 404, 409 or 400.
- **The order list is always 2 queries**, the page JOINed with suppliers and a count, whatever the page size. A test asserts this; it guards against the N+1 problem from Part 4b.
- **Late** means delivered after the due date, or not delivered and the due date is *before* today. Order 112 is due exactly on 2026-12-01, so it is not late. Q1 filters on the order date, so Delta's order 111 (ordered 2025-12-20) is excluded.
- **Future delivery dates are accepted.** The API has no notion of the task's fixed "today". In production I would reject dates after today, in the business's timezone.
- **Dates are returned as `YYYY-MM-DD` strings.** The `pg` default turns them into JS `Date`s, which shift a day in UTC+2. A test catches this.
- **Amounts** are `NUMERIC(12,2)` in the database and numbers in JSON (safe at this size).
- **The UI uses plain `fetch` + `AbortController`, no data-fetching library**, because it's one screen with one request. A response for an old filter is never shown.
- **The delivery log cleaning rules**, one per kind of problem, are in [analytics/README.md](analytics/README.md).
- **AI:** a free local model, keyword retrieval, and every citation checked in code. The details are in [ai/answers.md](ai/answers.md).

## How AI was used

I used an AI coding assistant throughout this task. From my plan, it drafted most of the code, SQL, tests and docs. I decided the scope and the stack. Every part was checked by running it, not by reading it:

- **Results checked against hand calculations.** SQL Q1/Q2 totals, days late and on-time percentages were compared with my own calculation from the JSON, order by order.
- **Mutation checks: the code was broken on purpose to prove the tests catch it.**
  - Removing `status = 'open'` from the UPDATE made 3 API tests fail.
  - Removing the date parser made 3 tests fail.
  - Removing the strict date regex made 2 Python tests fail.
- **The real API and UI were exercised with curl and in the browser**: every 400/404/409 case, plus a fresh clone, install and full test run.

**What I corrected or rejected:**

- **The first AI plan was too big.** It proposed TypeORM, Tailwind/shadcn, TanStack Query, pgvector and a KPI dashboard for a 6–7 hour task. I cut all of these; the task asks for simple and well-explained.
- **The first plan was also wrong in two places.** It called the company the wrong name, and it missed that order 112 is due exactly "today".
- **The first index analysis reached a wrong conclusion.** The covering index for Q1 seemed to cut 1.75 s to 1.0 s. Re-measured fairly, after `VACUUM`, it gave nothing (959 → 1,006 ms). The doc now recommends a summary table (6 ms) instead.
- **A component test found a real bug** in the first React version: a late, outdated response replaced the current table with "Loading". Fixed by ignoring results of aborted requests.
- **The first real LLM run answered the Gamma question from one note and missed the polymer shortage.** I added a prompt rule ("a question can need several notes"), checked it on two models, and kept the faster one.
- **The NestJS 12 scaffold included a telemetry module that sends data to a cloud service, and agent instruction files.** Both were removed.

## With one more day

- **Keyset pagination** (`WHERE id > :last`) and a capped or estimated total. `OFFSET` gets slow on deep pages: 141 ms at page 20,000 of 10M rows.
- **A monthly per-supplier summary table** for the Part 1 reports, kept up to date on write.
- **OpenAPI/Swagger docs**, and a `docker compose up` that also starts the API and UI.
- **Deliver from the UI**, with the 409/400 messages shown inline.
- **AI evaluation:** a golden set of questions, including unanswerable and injection cases, run on every prompt or model change, plus retrieval that handles Hebrew and English (multilingual embeddings + hybrid search).
