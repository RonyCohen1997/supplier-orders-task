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
