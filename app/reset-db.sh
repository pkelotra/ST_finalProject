#!/usr/bin/env bash
# Drops and recreates the test database (stop Langflow first).
set -euo pipefail
PGADMIN_USER="${PGADMIN_USER:-postgres}"; PGHOST="${PGHOST:-localhost}"
psql -h "$PGHOST" -U "$PGADMIN_USER" -c "DROP DATABASE IF EXISTS langflow_test;" -c "CREATE DATABASE langflow_test OWNER langflow;"
