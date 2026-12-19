-- Purchase orders schema (PostgreSQL 16).
-- Re-runnable: drops and recreates the tables (dev only).

DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS suppliers;

CREATE TABLE suppliers (
    id   INTEGER PRIMARY KEY,
    name TEXT    NOT NULL UNIQUE
);

CREATE TABLE orders (
    id             INTEGER       PRIMARY KEY,
    supplier_id    INTEGER       NOT NULL REFERENCES suppliers (id),
    amount         NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    status         TEXT          NOT NULL CHECK (status IN ('open', 'delivered', 'cancelled')),
    order_date     DATE          NOT NULL,
    due_date       DATE          NOT NULL,
    delivered_date DATE,

    CONSTRAINT due_not_before_order       CHECK (due_date >= order_date),
    CONSTRAINT delivered_not_before_order CHECK (delivered_date >= order_date),
    -- delivered <=> has a delivered_date
    CONSTRAINT delivered_date_matches_status
        CHECK ((status = 'delivered') = (delivered_date IS NOT NULL))
);

-- Indexes: measured on 10M rows, see sql/indexes.md.
-- Orders by supplier (+status), paged by id; also covers the foreign key.
CREATE INDEX orders_supplier_status_id ON orders (supplier_id, status, id);
-- Open orders are a small slice: tiny partial index for open/overdue lookups.
CREATE INDEX orders_open_due ON orders (due_date) INCLUDE (supplier_id) WHERE status = 'open';
