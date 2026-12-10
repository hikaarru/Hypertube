#!/bin/sh
# Apply db/migrations/*.sql once each, in order, each in its own transaction.
set -eu
export PGPASSWORD="$POSTGRES_PASSWORD"
PSQL="psql -v ON_ERROR_STOP=1 -q -h ${PGHOST:-db} -U $POSTGRES_USER -d $POSTGRES_DB"
$PSQL -c "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
for f in /migrations/*.sql; do
  name=$(basename "$f")
  done_already=$($PSQL -tA -c "SELECT 1 FROM schema_migrations WHERE name = '$name'")
  if [ -z "$done_already" ]; then
    echo "applying $name"
    $PSQL -1 -f "$f" -c "INSERT INTO schema_migrations (name) VALUES ('$name')"
  fi
done
echo "migrations up to date"
