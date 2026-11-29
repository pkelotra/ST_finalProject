#!/usr/bin/env bash
# One-time setup of the application under test:
#   1. Python venv with Langflow 1.13.4 (+ PostgreSQL driver)
#   2. PostgreSQL role/database for Langflow
#   3. app/langflow.env with a freshly generated secret key
# Usage: app/setup.sh   (env PGADMIN_USER / PGHOST override the Postgres superuser/host)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PGADMIN_USER="${PGADMIN_USER:-postgres}"
PGHOST="${PGHOST:-localhost}"

echo "==> Python virtualenv + Langflow"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q --upgrade pip uv
VIRTUAL_ENV="$ROOT/.venv" .venv/bin/uv pip install -r app/requirements.txt

echo "==> PostgreSQL role and database (langflow / langflow_test)"
psql -h "$PGHOST" -U "$PGADMIN_USER" -tAc "SELECT 1 FROM pg_roles WHERE rolname='langflow'" | grep -q 1 \
  || psql -h "$PGHOST" -U "$PGADMIN_USER" -c "CREATE ROLE langflow LOGIN PASSWORD 'langflow';"
psql -h "$PGHOST" -U "$PGADMIN_USER" -tAc "SELECT 1 FROM pg_database WHERE datname='langflow_test'" | grep -q 1 \
  || psql -h "$PGHOST" -U "$PGADMIN_USER" -c "CREATE DATABASE langflow_test OWNER langflow;"

echo "==> app/langflow.env"
if [ ! -f app/langflow.env ]; then
  KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  sed "s|__GENERATED_BY_SETUP__|$KEY|" app/langflow.env.example > app/langflow.env
fi
echo "Done. Start the app with: app/start-langflow.sh  (http://127.0.0.1:7860, admin / Admin@12345)"
