# CSE731 Software Testing: Final Project Report

## End-to-end functional testing of Langflow 1.13.4

| Item | Detail |
|---|---|
| **Team** | [NAME 1] ([ROLL-NO-1]) · [NAME 2] ([ROLL-NO-2]) |
| **Application under test** | Langflow 1.13.4, <https://github.com/langflow-ai/langflow> (tag `v1.13.4`, commit `d4565c3`) |
| **Test repository** | https://github.com/pkelotra/ST_finalProject |
| **Tools** | Playwright Test 1.65.1 (TypeScript), node-postgres, PostgreSQL 16 |
| **Report date** | <!-- DATE --> |

---

## 1. Application under test

### 1.1 Why Langflow

Langflow is an open-source visual builder for AI workflows ("flows"). It meets the project brief:

| Requirement in brief | How Langflow meets it |
|---|---|
| Full web application with web UI, application server and database | React 19 SPA, FastAPI/Uvicorn server, PostgreSQL (or SQLite) via SQLModel + Alembic |
| User registration and/or authentication | Public sign-up page, **administrator approval** of new accounts, JWT sessions in HttpOnly cookies, logout and refresh tokens |
| Adding / editing records that update the database | Flows, projects (folders), global variables (encrypted credentials), API keys, chat messages |
| Critical workflow | Register → approval → login → build a flow on the canvas → run it in the Playground → messages saved → rename → logout |
| Licensing for academic use and contribution | **MIT License**, no Contributor License Agreement. Contributions go through GitHub pull requests against the `release-X.Y.Z` branch (see `CONTRIBUTING.md`). |

Langflow is configured in **multi-user mode** (`LANGFLOW_AUTO_LOGIN=false`, `LANGFLOW_NEW_USER_IS_ACTIVE=false`) on **PostgreSQL**, so every authentication path and every database write is exercised. A *Chat Input → Chat Output* flow is used for execution, so no external LLM or API key is needed and the tests are deterministic.

### 1.2 Architecture

![Architecture of the system under test and the test harness](architecture.svg)

* **Browser tier.** A React 19 + TypeScript single-page app built with Vite. It uses React Flow for the canvas, Zustand for state, and TanStack Query with axios for server calls. The session is held in HttpOnly cookies: `access_token_lf` lasts 1 h and `refresh_token_lf` lasts 7 days.
* **Application tier.** A single Uvicorn/FastAPI process serves both the static SPA and the REST API (`/api/v1`). The routers used by the tests are `login`, `users`, `flows`, `projects`, `variables`, `api_key`, `build` and `monitor`. Services provide JWT auth (HS256), bcrypt password hashing, Fernet encryption of credentials, a login rate limiter and casbin authorisation. The `lfx` graph engine executes flows.
* **Data tier.** PostgreSQL 16 database `langflow_test`, with schema managed by Alembic. The tests read the tables `user`, `flow`, `folder`, `variable`, `apikey` and `message`.
* **Test harness.** Playwright Test drives real browsers. `page.route` and `context.setOffline` inject faults and rewrite requests in flight. `APIRequestContext` makes direct HTTP calls for administrator approval, bypass requests and token replay. A **read-only node-postgres client is the test oracle**: every state-changing UI step is confirmed in the database, not only on screen.

---

## 2. Testing problems considered

1. **Registration and authentication.** Sign-up, the inactive-until-approved rule, login and logout, generic error messages (no username enumeration), password hashing at rest, session persistence across reloads.
2. **Record management with database side effects.** Create, edit, duplicate, delete and search flows. Create and rename projects. Global variables (Credential values encrypted and masked, Generic values plain). API keys (shown once, hashed at rest, usable for API calls, revoked on delete). Canvas edits auto-saved to `flow.data`.
3. **Critical workflow.** One continuous journey across the whole application, with a database check after each step.
4. **Client-side form validation (negative and edge cases).** Required fields, password confirmation, whitespace-only and padded input, disabled Save buttons, duplicate names, script injection in names.
5. **Client-side bypass testing** (required technique, after Offutt et al.). Every rule the UI enforces is circumvented, either by rewriting the request after the browser's own validation has passed or by calling the server directly. This is done at three levels:
   * *value level*: empty password, blank username, oversized username, blank flow name, invalid project or variable names;
   * *parameter level*: mass assignment of `is_superuser`/`is_active`, a tampered `user_id`;
   * *control-flow level*: IDOR on another user's flow, administrator-only endpoints, anonymous access, deep links.
6. **Session-data based testing.** The client-side session state is manipulated: missing cookies, corrupted tokens, forged JWTs (`alg=none`, tampered payload), expired tokens, tokens replayed after logout, refresh-token revocation, deactivating a user mid-session, cookie flags, isolation between two browser contexts.
7. **Network failures.** Dropped requests, synthetic 500 and 503 responses, a 4-second latency, the browser going offline and back online, and a completely unreachable backend. For each, the tests check the message shown to the user, that recovery works, and that no partial or phantom data is written.
8. **Cross-browser behaviour.** Chromium and Firefox. WebKit is wired in but opt-in (see §4).

Out of scope: LLM-backed components (non-deterministic and need paid keys), load and performance testing, and the third-party marketplace and integrations.

---

## 3. Choice of tools

| Need | Tool | Reason |
|---|---|---|
| Browser automation | **Playwright Test** (TypeScript) | One API for Chromium, Firefox and WebKit. Auto-waiting, role-based locators, and built-in **network interception** (`page.route`: abort, fulfill, rewrite). **Offline emulation**, isolated browser contexts (two users at once), cookie access for session tests, plus traces, video and HTML/JSON/JUnit reports. Cypress cannot drive two origins or contexts as easily and has no Firefox offline mode. Selenium would need a separate proxy for interception. |
| API-level steps | Playwright `APIRequestContext` | Covers what Postman would do (administrator approval, direct bypass requests, token replay) in the same runner, report and CI job. A separate Postman collection would have duplicated these tests. |
| Database oracle | `pg` (node-postgres) | Lets the tests check persistence independently of the UI, which is how they detect writes that are silently lost or that should never have happened. |
| Application runtime | Python 3.12 venv + `uv`, PostgreSQL 16 | The Langflow release is pinned through PyPI, and a real database server is used rather than embedded SQLite. |

**No AI agents or agentic testing frameworks are used to run or generate tests at run time.** All tests are deterministic Playwright scripts. (Langflow itself is a tool for *building* AI workflows. The flow under test uses only non-AI components.)

---

## 4. Test environment and browser compatibility

| Item | Version |
|---|---|
| OS | Ubuntu 24.04.3 LTS on WSL2 (kernel 6.6.87.2) |
| Langflow | 1.13.4 (PyPI), Python 3.12.3 |
| PostgreSQL | 16.15 |
| Node.js / Playwright | 22.21.1 / 1.65.1 |
| Chromium | 159.0.8154.6 (Playwright build 1255), "Desktop Chrome" profile |
| Firefox | 159.0 (Playwright build 1572), "Desktop Firefox" profile |
| WebKit | Playwright build 2388. **Opt-in** (`INCLUDE_WEBKIT=1`): it needs OS libraries (`sudo npx playwright install-deps webkit`) that require administrator rights on the test machine. |

Test-environment configuration (`app/langflow.env`): `AUTO_LOGIN=false`, `NEW_USER_IS_ACTIVE=false`, `ENABLE_SIGNUP=true`, PostgreSQL URL, a generated Fernet-compatible `SECRET_KEY`, and **`RATE_LIMIT_PER_MINUTE=1000`**. The default of 5 login attempts per minute per IP would throttle a suite that logs in roughly 100 times from 127.0.0.1. This is a deliberate deviation for the test environment.

**Compatibility result.** All 64 test cases produced the **same verdict in Chromium and Firefox**. No browser-specific defect was found, and no test was flaky (0 retries are configured).

---

## 5. Test design

* **Isolation.** Each test registers and approves a fresh user with a unique name, so tests are independent, can run in parallel (2 workers) and can be repeated against the same database without a reset.
* **Locators.** Accessible roles and labels (`getByRole('textbox', {name: 'Username *'})`), plus Langflow's stable `data-testid`s on the canvas.
* **Oracle.** Each test asserts on the UI *and* the database. `expect.poll` waits for asynchronous auto-save.
* **Defect-guarding tests.** Tests assert the **correct** behaviour. When the application is wrong, the test fails and carries a `bug` annotation linking it to the bug report in §7.

### 5.1 Test case list

| ID | Area / technique | Test case | Expected result |
|---|---|---|---|
| TC-AUTH-01 | Registration | Sign up a new user through the UI | Redirect to login with success toast; `user` row with `is_active=false`, bcrypt hash |
| TC-AUTH-02 | Authentication | Unapproved user tries to log in | "Waiting for approval", stays on /login, `last_login_at` null |
| TC-AUTH-03 | Authentication | Administrator approves, user logs in | Login succeeds, `last_login_at` set |
| TC-AUTH-04 | Authentication | Logout | Auth cookies removed, /flows redirects to /login |
| TC-AUTH-05 | Negative | Wrong password | "Incorrect username or password" |
| TC-AUTH-06 | Negative / security | Unknown username | Same generic message (no enumeration) |
| TC-AUTH-07 | Negative | Duplicate username at sign-up | Inline "unavailable" error, still one DB row |
| TC-AUTH-08 | Session | Reload while logged in | Still authenticated |
| TC-VAL-01 | Form validation | Submit empty sign-up form | 3 required-field errors, `aria-invalid`, **no request sent** |
| TC-VAL-02 | Form validation | Password confirmation mismatch | Mismatch error, no request, no row |
| TC-VAL-03 | Form validation (edge) | Whitespace-only username | Blocked client side |
| TC-VAL-04 | Form validation | Submit empty login form | Required errors, no request |
| TC-VAL-05 | Edge | Username and password padded with spaces | Trimmed consistently by sign-up and login |
| TC-VAL-06 | Form validation | Flow Details with empty name | Cannot be saved, DB unchanged |
| TC-VAL-07 | Form validation | Create Variable without name or value | Save disabled |
| TC-VAL-08 | Edge | Create a variable with an existing name | Existing variable updated, no duplicate row (see OBS-01) |
| TC-VAL-09 | Security / edge | HTML or script in a flow name | Rendered as text, no script runs |
| TC-VAL-10 | Form validation | Rename project to "!!!" | Rejected, DB keeps old name |
| TC-FLOW-01 | CRUD | Create blank flow from UI | `flow` row owned by the user |
| TC-FLOW-02 | CRUD | Add Chat Input to the canvas | Node auto-saved into `flow.data.nodes` |
| TC-FLOW-03 | CRUD | Rename flow and edit description | DB name and description updated, list refreshed |
| TC-FLOW-04 | CRUD | Duplicate flow | Second row "name (1)" |
| TC-FLOW-05 | CRUD | Delete flow | Row removed, other flows untouched |
| TC-FLOW-06 | CRUD | Search flows | List filtered |
| TC-PROJ-01 | CRUD | Create and rename a project | `folder` row created and renamed |
| TC-VAR-01 | CRUD / security | Create Credential variable | Masked in UI, **encrypted at rest** |
| TC-VAR-02 | CRUD | Create Generic variable | Row with type Generic |
| TC-VAR-03 | CRUD | Edit variable value | DB value changes |
| TC-VAR-04 | CRUD | Delete variable | Row removed |
| TC-KEY-01 | CRUD / security | Generate API key | Shown once (`sk-…`), not stored in plain text, authenticates `x-api-key` calls |
| TC-KEY-02 | CRUD / security | Delete API key | Row removed, key no longer authenticates |
| TC-E2E-01 | **Critical workflow** | Register → approve → login → create flow → add and connect Chat Input/Output → run in Playground → messages in `message` table → rename → logout → deep link redirects to login | Every step succeeds and is confirmed in the DB |
| TC-BYP-01 | Bypass (value) | Valid sign-up form, password rewritten to `""` in flight | Server rejects (4xx), no account |
| TC-BYP-02 | Bypass (value) | Whitespace-only username sent directly to API | Server rejects |
| TC-BYP-03 | Bypass (value) | 500-character username | Server rejects |
| TC-BYP-04 | Bypass (value) | Flow Details save rewritten to name `"   "` | Server rejects, name not blank |
| TC-BYP-05 | Bypass (value) | Project name "!!!" via API | 422 |
| TC-BYP-06 | Bypass (value) | Variable with empty name or value via API | 400 |
| TC-BYP-07 | Bypass (parameter) | Sign-up with injected `is_superuser`/`is_active` | Ignored: user is inactive and not a superuser |
| TC-BYP-08 | Bypass (parameter) | Create flow with another user's `user_id` | Flow owned by the caller |
| TC-BYP-09 | Bypass (control flow) | Read, patch or delete another user's flow (IDOR) | 404, DB unchanged, not listed |
| TC-BYP-10 | Bypass (control flow) | Deep link to another user's flow in the browser | Flow not revealed |
| TC-BYP-11 | Unauthorised access | Normal user calls administrator endpoints | 403, no privilege change |
| TC-BYP-12 | Unauthorised access | Anonymous calls to protected endpoints | 401/403 |
| TC-SESS-01 | Session data | No session, protected routes | Redirect to /login |
| TC-SESS-02 | Session data | Cookie flags | Refresh cookie HttpOnly, not SameSite=None, invisible to `document.cookie` |
| TC-SESS-03 | Session data | Corrupted access token, no refresh token | Forced re-login |
| TC-SESS-04 | Session data | Access cookie expired, refresh cookie valid, then reload | Session renewed from refresh token |
| TC-SESS-04b | Session data | Corrupted access token, valid refresh token | Silent refresh or clean redirect, never a half-rendered app |
| TC-SESS-05 | Session data | Forged JWT (`alg=none`, tampered payload) | 401 |
| TC-SESS-06 | Session data | Expired JWT | 401 |
| TC-SESS-07 | Session data | Replay access token after logout | 401 |
| TC-SESS-08 | Session data | Replay refresh token after logout | Rejected |
| TC-SESS-09 | Session data | Administrator deactivates a logged-in user | API returns 401 at once, UI stops showing data |
| TC-SESS-10 | Session data | Two users in separate browser contexts | Each sees only their own data |
| TC-NET-01 | Network failure | Login request dropped, then retry | Error shown, retry logs in |
| TC-NET-02 | Network failure | Sign-up returns 500 | Error shown, no redirect, no row |
| TC-NET-03 | Network failure | Flow rename request dropped | Error toast after retries, DB unchanged |
| TC-NET-03b | Network failure | Rename while offline, then back online | Nothing written offline; change applied once online |
| TC-NET-04 | Network failure | 4 s latency on list APIs | List renders, no error |
| TC-NET-05 | Network failure | Variable save returns 503 | Error, no phantom row, nothing in DB |
| TC-NET-06 | Network failure | API key request aborted | Inline "Network Error", no key shown, nothing in DB |
| TC-NET-07 | Network failure | Backend unreachable | User-facing message, not a blank page |
| TC-NET-08 | Network failure | Flow delete returns 500 | Error, flow still listed and in DB |

---

## 6. Test execution summary

<!-- RESULTS -->

**Interpretation.** Every failing execution is caused by a confirmed product defect (BUG-01 to BUG-05 and BUG-07 below). There are no false failures. The failing cases are concentrated in **bypass testing** (server-side input validation) and **session-data testing** (token lifecycle). This is the expected shape: those two techniques exist to find exactly what UI-driven tests cannot.

Artefacts per run are in `e2e/reports/`: an HTML report with traces, screenshots and video of every failure (`reports/html/index.html`), `results.json`, `junit.xml` and `summary.md`.

---

## 7. Bug reports

Severity scale: **High** = security or data loss, **Medium** = integrity or functional defect with a workaround, **Low** = cosmetic or UX. Source references are to tag `v1.13.4`.

### BUG-01: Server accepts sign-up with an empty password (Medium)
* **Found by:** TC-BYP-01 (in-flight request rewrite). Fails in Chromium and Firefox.
* **Steps:** Fill the Sign Up form validly. Rewrite the `POST /api/v1/users/` body so that `password` is `""` (or call the API directly with `{"username":"x","password":""}`).
* **Expected:** 422 or 400. **Actual:** `201 Created`, and a `user` row with the hash of an empty string.
* **Impact:** The login form requires a password (it returns 422 for an empty one), so the account can never be used. Anyone can create unusable accounts in bulk and squat on usernames. Server-side validation is inconsistent with the UI.
* **Root cause:** `UserCreate` in `src/backend/base/langflow/services/database/models/user/model.py:126` declares `password: str = Field()` with no constraints.
* **Suggested fix:** `Field(min_length=…)` plus a strip-and-non-empty validator (similar to `validate_project_name` in `models/folder/model.py:20`).

### BUG-02: Server accepts a whitespace-only username (Medium)
* **Found by:** TC-BYP-02. The UI blocks this (TC-VAL-03 passes) but the API does not.
* **Steps:** `POST /api/v1/users/ {"username":"   ","password":"Valid@1234"}`. **Expected:** 4xx. **Actual:** 201.
* **Impact:** Invisible or blank usernames appear in the administrator's user list, and different numbers of spaces are distinct users that cannot be told apart.
* **Root cause and fix:** Same model, `username: str = Field()`. Strip the value, require at least one visible character, and add a character allow-list.

### BUG-03: No maximum length for usernames (Low)
* **Found by:** TC-BYP-03. **Steps:** Sign up with a 500-character username. **Expected:** 4xx. **Actual:** 201.
* **Impact:** Unbounded strings reach the database, admin tables and JWT `sub` lookups, which breaks layouts and opens a minor abuse vector. **Fix:** `max_length` on `UserCreate.username`.

### BUG-04: Server accepts empty or blank flow names (Medium)
* **Found by:** TC-BYP-04 (Flow Details save rewritten in flight). The UI's own guard passes (TC-VAL-06).
* **Steps:** `PATCH /api/v1/flows/{id} {"name":"   "}` (also `POST /flows/` with `name:""`). **Expected:** 422, as projects already do. **Actual:** 200 or 201, and the name is stored blank.
* **Impact:** The flow appears in the list with no title, can't be found by search, and is easy to delete by mistake. Projects reject the same input (TC-BYP-05), so validation is inconsistent across resources.
* **Root cause:** `FlowBase.name: str = Field(index=True)` (`models/flow/model.py:85`) and `FlowUpdate.name` (`:358`) have no validator.

### BUG-05: Access token stays valid after logout (Medium, security)
* **Found by:** TC-SESS-07.
* **Steps:** Log in, copy `access_token_lf`, log out, then call `GET /api/v1/users/whoami` with `Authorization: Bearer <token>`.
* **Expected:** 401. **Actual:** 200, for up to 1 h (the token lifetime).
* **Impact:** A stolen or cached access token survives the user's logout. Logout revokes only the refresh token (`api/v1/login.py:263`). TC-SESS-08 confirms that the refresh token *is* revoked.
* **Suggested fix:** Bump the existing `user.session_version` claim on logout and check it in `get_current_user`, or keep a short-lived deny-list of `jti` values.

### BUG-07: Session is not restored from a valid refresh token when the access cookie has expired (Medium)
* **Found by:** TC-SESS-04.
* **Steps:** Log in. Remove `access_token_lf` but keep `refresh_token_lf`; this is what the browser does once the 1-hour cookie expires. Open any protected page.
* **Expected:** The app calls `/refresh` and continues. **Actual:** It redirects to `/login`.
* **Root cause:** On load, the frontend asks `GET /api/v1/session`, which returns `200 {authenticated:false}` for a missing or invalid access token (`api/v1/login.py:224`). That is not a 401, so the axios refresh-and-retry interceptor never runs. `ProtectedRoute` only starts its refresh timer when `isAuthenticated` is already true (`frontend/src/components/authorization/authGuard/index.tsx:44`).
* **Impact:** The 7-day refresh token is effectively a 1-hour session for anyone who closes the tab: users are logged out far more often than the configuration intends.
* **Suggested fix:** When `/session` reports unauthenticated and a refresh cookie may exist, attempt `/refresh` once before redirecting.

### BUG-06: A non-base64 `LANGFLOW_SECRET_KEY` makes every credential write fail with HTTP 500 (Low, configuration robustness)
* **Found by:** Exploratory testing while setting up the environment (manual, reproducible).
* **Steps:** Start Langflow with `LANGFLOW_SECRET_KEY` set to any string of 32 or more characters that is not url-safe base64 of 32 bytes (for example a readable passphrase). Create a global variable or API key.
* **Expected:** The key is rejected or derived at startup. **Actual:** Startup succeeds; later, `POST /api/v1/variables/` returns `500 {"detail":"Fernet key must be 32 url-safe base64-encoded bytes."}`.
* **Root cause:** `ensure_fernet_key` (`services/auth/utils.py:461`) hashes keys shorter than 32 characters but uses longer keys verbatim. No settings validator checks the result.
* **Fix:** Validate at startup, or always derive the key with SHA-256 (keeping the legacy key only for decryption).

### OBS-01: "Create Variable" silently overwrites an existing variable with the same name (Low, UX)
* **Found by:** TC-VAL-08 (passes; the behaviour is intentional).
* The frontend upserts by name (`useGlobalVariableUpsert`), so creating `OPENAI_API_KEY` a second time **replaces the stored credential without warning**. The API itself returns `400 Variable name already exists`. A confirmation dialog would prevent accidental loss of a credential.

### Bug summary

| ID | Title | Severity | Technique | Test |
|---|---|---|---|---|
| BUG-01 | Empty password accepted at sign-up | Medium | Bypass (value) | TC-BYP-01 |
| BUG-02 | Whitespace-only username accepted | Medium | Bypass (value) | TC-BYP-02 |
| BUG-03 | No username length limit | Low | Bypass (value) | TC-BYP-03 |
| BUG-04 | Blank flow names accepted | Medium | Bypass (value) | TC-BYP-04 |
| BUG-05 | Access token valid after logout | Medium | Session data | TC-SESS-07 |
| BUG-06 | Bad SECRET_KEY causes HTTP 500 at runtime | Low | Exploratory | manual |
| BUG-07 | Refresh token not used on page load | Medium | Session data | TC-SESS-04 |
| OBS-01 | Silent overwrite of a variable | Low | Form validation / edge | TC-VAL-08 |

**Verified as correct** (security properties that held): passwords are hashed with bcrypt; credentials are encrypted and API keys hashed at rest; there is no username enumeration; mass assignment is ignored; ownership cannot be spoofed; there is no IDOR on flows; administrator endpoints are protected; forged, `alg=none` and expired JWTs are rejected; the refresh token is revoked on logout; deactivation takes effect immediately; cookies are HttpOnly; flow names are rendered without XSS; and network faults never left partial or phantom records.

---

## 8. Repository and reproduction

Repository: **https://github.com/pkelotra/ST_finalProject**

```
ST_finalProject/
├── langflow/          git submodule: application source, pinned to tag v1.13.4
├── app/               setup.sh, start-langflow.sh, reset-db.sh, langflow.env.example, requirements.txt
├── e2e/               Playwright project
│   ├── tests/         01-auth … 08-network-failures (*.spec.ts)
│   ├── utils/         api.ts, db.ts, ui.ts (page helpers)
│   ├── fixtures.ts    admin / fresh user / db fixtures
│   ├── scripts/       summarize.mjs, build-report.mjs
│   └── reports/       generated: html/, results.json, junit.xml, summary.md
└── docs/              report.md, architecture.svg, report.pdf
```

```bash
git clone --recurse-submodules https://github.com/pkelotra/ST_finalProject.git && cd ST_finalProject
app/setup.sh                       # venv + Langflow 1.13.4, Postgres role/db, env file
cd e2e && npm ci && npx playwright install chromium firefox
cp .env.example .env
npm test                           # starts Langflow automatically if it is not running
npm run summary                    # reports/summary.md
npm run report                     # opens the HTML report
INCLUDE_WEBKIT=1 npm test          # after: sudo npx playwright install-deps webkit
```

---

## 9. Licensing and contribution plan

* **Langflow** is MIT-licensed: use, modification and redistribution are allowed, including for academic work, provided the copyright notice is kept. No CLA is required. Pull requests target the current `release-X.Y.Z` branch and use conventional-commit titles.
* **This test suite** is released under the MIT License (`LICENSE`).
* **Upstream contribution candidates** (search the issue tracker for duplicates first):
  1. BUG-01, BUG-02, BUG-03: add constraints to `UserCreate`, with backend unit tests. This is a small, self-contained first PR.
  2. BUG-04: add a flow-name validator mirroring `validate_project_name`.
  3. BUG-07: try `/refresh` before redirecting to login, with a Playwright regression test in Langflow's own suite (`src/frontend/tests`).
  4. BUG-05 and BUG-06: open issues first, because both involve design decisions (token revocation strategy, key derivation compatibility).
