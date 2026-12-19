#!/bin/sh
# Recreate the tables and load the task data. Needs: docker compose up -d --wait
set -e
cd "$(dirname "$0")/.."
docker compose exec -T db psql -q -U orders -d orders -v ON_ERROR_STOP=1 \
  -f /sql/schema.sql -f /sql/seed.sql
echo "db reset: $(docker compose exec -T db psql -U orders -d orders -tAc \
  "SELECT (SELECT count(*) FROM suppliers) || ' suppliers, ' || (SELECT count(*) FROM orders) || ' orders'")"
