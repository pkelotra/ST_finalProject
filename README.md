# CSE731 Final Project: End-to-end testing of Langflow

Functional E2E test suite (Playwright) for [Langflow](https://github.com/langflow-ai/langflow) **1.13.4**
(MIT license), run in multi-user mode on PostgreSQL.

* **64 test cases × 2 browsers (Chromium, Firefox)**: registration and authentication, CRUD with database
  verification, a full critical workflow, form validation, **client-side bypass testing**,
  **session-data manipulation** and **network-failure injection**.
* 6 product defects found. See `docs/report.pdf`, section 7.

## Layout

| Path | Contents |
|---|---|
| `langflow/` | Application source (git submodule, pinned to tag `v1.13.4`) |
| `app/` | `setup.sh`, `start-langflow.sh`, `reset-db.sh`, `langflow.env.example`, `requirements.txt` |
| `e2e/` | Playwright project: `tests/`, `utils/`, `fixtures.ts`, `scripts/` |
| `docs/` | `report.md` (source), `architecture.svg`, generated `report.html` / `report.pdf` |

## Prerequisites

Python 3.10–3.13, Node.js 20 or later, PostgreSQL 14 or later (with a superuser able to create a role and database), git.

## Install

```bash
git clone --recurse-submodules https://github.com/pkelotra/ST_finalProject.git && cd ST_finalProject
app/setup.sh                                   # venv + langflow==1.13.4, Postgres role/db, app/langflow.env
cd e2e
npm ci
npx playwright install chromium firefox
cp .env.example .env                           # base URL, admin credentials, DATABASE_URL
```

## Run

```bash
cd e2e
npm test                 # Chromium + Firefox; starts Langflow automatically if it isn't running
npm run test:chromium    # a single browser
npm run summary          # reports/summary.md (pass/fail tables)
npm run report           # open the HTML report (traces, screenshots, videos of failures)
npm run build:report     # regenerate docs/report.pdf with the latest results
```

WebKit: `sudo npx playwright install-deps webkit && npx playwright install webkit && npm run test:all-browsers`.

You can also run the app yourself with `app/start-langflow.sh` (http://127.0.0.1:7860, `admin` / `Admin@12345`).
To start over from an empty database, stop Langflow and run `app/reset-db.sh`.

> The 12 failing executions (6 tests × 2 browsers) are intentional: they detect confirmed Langflow defects
> (BUG-01 to BUG-05 and BUG-07) and will pass once those defects are fixed.

## License

Test code: MIT (see `LICENSE`). Langflow: MIT, © Langflow.
