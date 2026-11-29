#!/usr/bin/env bash
# Starts Langflow (React UI + FastAPI server) against the local PostgreSQL DB.
set -euo pipefail
cd "$(dirname "$0")"
exec ../.venv/bin/langflow run --env-file langflow.env --no-open-browser "$@"
