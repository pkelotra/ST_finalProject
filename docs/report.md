# Breaking the Flow: Testing Langflow

| Item | Detail |
|---|---|
| **Team** | Pranay Kelotra (IMT2023563) · Siddharth Anil (IMT2023503) |
| **Application under test** | Langflow 1.13.4, <https://github.com/langflow-ai/langflow> (tag `v1.13.4`, commit `d4565c3`) |
| **Test repository** | https://github.com/pkelotra/ST_finalProject |
| **Tools** | Playwright Test 1.65.1 (TypeScript), node-postgres, PostgreSQL 16 |
| **Report date** | <!-- DATE --> |

---

## 1. Application under test

### 1.1 What is Langflow

Langflow is an open-source, low-code web application for building AI workflows ("flows"). Users drag components such as inputs, prompts, language models and outputs onto a canvas, connect them, and run the result in a built-in chat Playground. Flows, projects, credentials and chat history are saved per user, and every flow can also be called as a REST API. It is used to prototype chatbots, RAG pipelines and agents without writing much code.

This project tests Langflow as a web application, not its AI features. The flow under test uses only non-AI components (*Chat Input → Chat Output*), so no external LLM or API key is needed and the tests are deterministic.

### 1.2 Why Langflow

Langflow meets the project brief:

| Requirement in brief | How Langflow meets it |
|---|---|
| Full web application with web UI, application server and database | React 19 SPA, FastAPI/Uvicorn server, PostgreSQL (or SQLite) via SQLModel + Alembic |
| User registration and/or authentication | Public sign-up page, **administrator approval** of new accounts, JWT sessions in HttpOnly cookies, logout and refresh tokens |
| Adding / editing records that update the database | Flows, projects (folders), global variables (encrypted credentials), API keys, chat messages |
| Critical workflow | Register → approval → login → build a flow on the canvas → run it in the Playground → messages saved → rename → logout |

Langflow is configured in **multi-user mode** (`LANGFLOW_AUTO_LOGIN=false`, `LANGFLOW_NEW_USER_IS_ACTIVE=false`) on **PostgreSQL**, so every authentication path and every database write is exercised.

<div class="page-break"></div>

### 1.3 Architecture

![Architecture of the system under test and the test harness](architecture.svg)

* **Browser tier.** A React single-page app with a drag-and-drop canvas. The login session is kept in HttpOnly cookies.
* **Application tier.** One FastAPI server provides the REST API and serves the web UI. Its services:
  * **JWT auth**: signs the login tokens that identify the user on every request.
  * **bcrypt**: hashes passwords so they are never stored in plain text.
  * **Fernet**: encrypts saved credentials (global variables) in the database.
  * **Rate limiter**: limits login attempts per minute to slow down password guessing.
  * **casbin**: decides which user may access which resource.
  * **lfx flow engine**: runs a flow component by component.
* **Data tier.** PostgreSQL 16 database `langflow_test`. The tests read the tables `user`, `flow`, `folder`, `variable`, `apikey` and `message`.
* **Test harness.** Playwright drives real browsers and can drop, delay or rewrite network requests. An API client calls the server directly. A read-only database client is the **test oracle**: every change made in the UI is also checked in the database.

---

## 2. Testing problems considered

1. **Registration and authentication.** Sign-up, the inactive-until-approved rule, login and logout, generic error messages (no username enumeration), password hashing at rest, session persistence across reloads.
2. **Record management with database side effects.** Create, edit, duplicate, delete and search flows. Create and rename projects. Global variables (Credential values encrypted and masked, Generic values plain). API keys (shown once, hashed at rest, usable for API calls, revoked on delete). Canvas edits auto-saved to `flow.data`.
3. **Critical workflow.** One continuous journey across the whole application, with a database check after each step.
4. **Client-side form validation (negative and edge cases).** Required fields, password confirmation, whitespace-only and padded input, disabled Save buttons, duplicate names, script injection in names.
5. **Client-side bypass testing.** Every rule the UI enforces is circumvented, either by rewriting the request after the browser's own validation has passed or by calling the server directly. This is done at three levels:
   * *value level*: empty password, blank username, oversized username, blank flow name, invalid project or variable names;
   * *parameter level*: mass assignment of `is_superuser`/`is_active`, a tampered `user_id`;
   * *control-flow level*: IDOR on another user's flow, administrator-only endpoints, anonymous access, deep links.

![Bypass testing: three ways the client-side rules are circumvented](bypass-testing.svg)

6. **Session-data based testing.** The client-side session state is manipulated: missing cookies, corrupted tokens, forged JWTs (`alg=none`, tampered payload), expired tokens, tokens replayed after logout, refresh-token revocation, deactivating a user mid-session, cookie flags, isolation between two browser contexts.
7. **Network failures.** Dropped requests, synthetic 500 and 503 responses, a 4-second latency, the browser going offline and back online, and a completely unreachable backend. For each, the tests check the message shown to the user, that recovery works, and that no partial or phantom data is written.
8. **Cross-browser behaviour.** Chromium and Firefox. WebKit is wired in but opt-in (see §8).

Out of scope: LLM-backed components (non-deterministic and need paid keys), load and performance testing, and the third-party marketplace and integrations.

---

## 3. Choice of tools

| Need | Tool | Reason |
|---|---|---|
| Browser automation | **Playwright Test** (TypeScript) | One API for Chromium, Firefox and WebKit. Auto-waiting, role-based locators, and built-in **network interception** (`page.route`: abort, fulfill, rewrite). **Offline emulation**, isolated browser contexts (two users at once), cookie access for session tests, plus traces, video and HTML/JSON/JUnit reports. Cypress cannot drive two origins or contexts as easily and has no Firefox offline mode. Selenium would need a separate proxy for interception. |
| API-level steps | Playwright `APIRequestContext` | Covers what Postman would do (administrator approval, direct bypass requests, token replay) in the same runner, report and CI job. A separate Postman collection would have duplicated these tests. |
| Database oracle | `pg` (node-postgres) | Lets the tests check persistence independently of the UI, which is how they detect writes that are silently lost or that should never have happened. |
| Application runtime | Python 3.12 venv + `uv`, PostgreSQL 16 | The Langflow release is pinned through PyPI, and a real database server is used rather than embedded SQLite. |

**No AI agents or agentic testing frameworks are used to run or generate tests at run time.** All tests are deterministic Playwright scripts.

---

## 4. Test design

* **Independent tests.** Every test signs up its own new user, so tests never affect each other and can run in parallel.
* **Finding elements.** Tests find fields and buttons by their visible label, the way a user would (for example the "Username" box). On the canvas, they use fixed test IDs built into Langflow.
* **Tests expect correct behaviour.** If the app has a bug, the test fails and is tagged with the bug's ID (see §6).
* **Two checks per step.** Each test checks what the screen shows *and* what was saved in the database. Saving happens in the background, so the test re-checks the database for a few seconds before giving up.

![Anatomy of one test: UI assertions plus an independent database check](oracle-sequence.svg)

### 4.1 Test case list

#### Authentication and registration

| ID | Test case | Expected result |
|---|---|---|
| TC-AUTH-01 | Sign up a new user through the UI | Redirect to login with success toast; `user` row with `is_active=false`, bcrypt hash |
| TC-AUTH-02 | Unapproved user tries to log in | "Waiting for approval", stays on /login, `last_login_at` null |
| TC-AUTH-03 | Administrator approves, user logs in | Login succeeds, `last_login_at` set |
| TC-AUTH-04 | Logout | Auth cookies removed, /flows redirects to /login |
| TC-AUTH-05 | Wrong password | "Incorrect username or password" |
| TC-AUTH-06 | Unknown username | Same generic message (no enumeration) |
| TC-AUTH-07 | Duplicate username at sign-up | Inline "unavailable" error, still one DB row |
| TC-AUTH-08 | Reload while logged in | Still authenticated |

#### Form validation

| ID | Test case | Expected result |
|---|---|---|
| TC-VAL-01 | Submit empty sign-up form | 3 required-field errors, `aria-invalid`, **no request sent** |
| TC-VAL-02 | Password confirmation mismatch | Mismatch error, no request, no row |
| TC-VAL-03 | Whitespace-only username | Blocked client side |
| TC-VAL-04 | Submit empty login form | Required errors, no request |
| TC-VAL-05 | Username and password padded with spaces | Trimmed consistently by sign-up and login |
| TC-VAL-06 | Flow Details with empty name | Cannot be saved, DB unchanged |
| TC-VAL-07 | Create Variable without name or value | Save disabled |
| TC-VAL-08 | Create a variable with an existing name | Existing variable updated, no duplicate row (see OBS-01) |
| TC-VAL-09 | HTML or script in a flow name | Rendered as text, no script runs |
| TC-VAL-10 | Rename project to "!!!" | Rejected, DB keeps old name |

#### Flow management

| ID | Test case | Expected result |
|---|---|---|
| TC-FLOW-01 | Create blank flow from UI | `flow` row owned by the user |
| TC-FLOW-02 | Add Chat Input to the canvas | Node auto-saved into `flow.data.nodes` |
| TC-FLOW-03 | Rename flow and edit description | DB name and description updated, list refreshed |
| TC-FLOW-04 | Duplicate flow | Second row "name (1)" |
| TC-FLOW-05 | Delete flow | Row removed, other flows untouched |
| TC-FLOW-06 | Search flows | List filtered |

#### Projects, variables and API keys

| ID | Test case | Expected result |
|---|---|---|
| TC-PROJ-01 | Create and rename a project | `folder` row created and renamed |
| TC-VAR-01 | Create Credential variable | Masked in UI, **encrypted at rest** |
| TC-VAR-02 | Create Generic variable | Row with type Generic |
| TC-VAR-03 | Edit variable value | DB value changes |
| TC-VAR-04 | Delete variable | Row removed |
| TC-KEY-01 | Generate API key | Shown once (`sk-…`), not stored in plain text, authenticates `x-api-key` calls |
| TC-KEY-02 | Delete API key | Row removed, key no longer authenticates |

#### Critical workflow

| ID | Test case | Expected result |
|---|---|---|
| TC-E2E-01 | Register → approve → login → create flow → add and connect Chat Input/Output → run in Playground → messages in `message` table → rename → logout → deep link redirects to login | Every step succeeds and is confirmed in the DB |

#### Bypass testing

| ID | Level | Test case | Expected result |
|---|---|---|---|
| TC-BYP-01 | Value | Valid sign-up form, password rewritten to `""` in flight | Server rejects (4xx), no account |
| TC-BYP-02 | Value | Whitespace-only username sent directly to API | Server rejects |
| TC-BYP-03 | Value | 500-character username | Server rejects |
| TC-BYP-04 | Value | Flow Details save rewritten to name `"   "` | Server rejects, name not blank |
| TC-BYP-05 | Value | Project name "!!!" via API | 422 |
| TC-BYP-06 | Value | Variable with empty name or value via API | 400 |
| TC-BYP-07 | Parameter | Sign-up with injected `is_superuser`/`is_active` | Ignored: user is inactive and not a superuser |
| TC-BYP-08 | Parameter | Create flow with another user's `user_id` | Flow owned by the caller |
| TC-BYP-09 | Control flow | Read, patch or delete another user's flow (IDOR) | 404, DB unchanged, not listed |
| TC-BYP-10 | Control flow | Deep link to another user's flow in the browser | Flow not revealed |
| TC-BYP-11 | Control flow | Normal user calls administrator endpoints | 403, no privilege change |
| TC-BYP-12 | Control flow | Anonymous calls to protected endpoints | 401/403 |

#### Session-data testing

| ID | Test case | Expected result |
|---|---|---|
| TC-SESS-01 | No session, protected routes | Redirect to /login |
| TC-SESS-02 | Cookie flags | Refresh cookie HttpOnly, not SameSite=None, invisible to `document.cookie` |
| TC-SESS-03 | Corrupted access token, no refresh token | Forced re-login |
| TC-SESS-04 | Access cookie expired, refresh cookie valid, then reload | Session renewed from refresh token |
| TC-SESS-04b | Corrupted access token, valid refresh token | Silent refresh or clean redirect, never a half-rendered app |
| TC-SESS-05 | Forged JWT (`alg=none`, tampered payload) | 401 |
| TC-SESS-06 | Expired JWT | 401 |
| TC-SESS-07 | Replay access token after logout | 401 |
| TC-SESS-08 | Replay refresh token after logout | Rejected |
| TC-SESS-09 | Administrator deactivates a logged-in user | API returns 401 at once, UI stops showing data |
| TC-SESS-10 | Two users in separate browser contexts | Each sees only their own data |

#### Network failures

| ID | Test case | Expected result |
|---|---|---|
| TC-NET-01 | Login request dropped, then retry | Error shown, retry logs in |
| TC-NET-02 | Sign-up returns 500 | Error shown, no redirect, no row |
| TC-NET-03 | Flow rename request dropped | Error toast after retries, DB unchanged |
| TC-NET-03b | Rename while offline, then back online | Nothing written offline; change applied once online |
| TC-NET-04 | 4 s latency on list APIs | List renders, no error |
| TC-NET-05 | Variable save returns 503 | Error, no phantom row, nothing in DB |
| TC-NET-06 | API key request aborted | Inline "Network Error", no key shown, nothing in DB |
| TC-NET-07 | Backend unreachable | User-facing message, not a blank page |
| TC-NET-08 | Flow delete returns 500 | Error, flow still listed and in DB |

### 4.2 Critical workflow

TC-E2E-01 walks one user through the whole application in a single test. Each step is confirmed before the next one starts.

![The critical workflow TC-E2E-01, with the check made after each step](critical-workflow.svg)

---

## 5. Test execution summary

![Results per spec file](results-chart.svg)

<!-- RESULTS -->

### Interpretation

* **Failures are real bugs.** Every failing execution is caused by a confirmed product defect (BUG-01 to BUG-05 and BUG-07, §6). There are no false failures. The failures are concentrated in **bypass testing** (server-side input validation) and **session-data testing** (token lifecycle). This is the expected shape: those two techniques exist to find exactly what UI-driven tests cannot.
* **Browser compatibility.** All 64 test cases produced the **same verdict in Chromium and Firefox**. No browser-specific defect was found, and no test was flaky (0 retries are configured).
* **Verified as correct** (security properties that held): passwords are hashed with bcrypt; credentials are encrypted and API keys hashed at rest; there is no username enumeration; mass assignment is ignored; ownership cannot be spoofed; there is no IDOR on flows; administrator endpoints are protected; forged, `alg=none` and expired JWTs are rejected; the refresh token is revoked on logout; deactivation takes effect immediately; cookies are HttpOnly; flow names are rendered without XSS; and network faults never left partial or phantom records.

---

## 6. Bug reports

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

Severity scale: **High** = security or data loss, **Medium** = integrity or functional defect with a workaround, **Low** = cosmetic or UX.

### BUG-01: Server accepts sign-up with an empty password (Medium)
* **Found by:** TC-BYP-01 (in-flight request rewrite). Fails in Chromium and Firefox.
* **Steps:** Fill the Sign Up form validly. Rewrite the `POST /api/v1/users/` body so that `password` is `""` (or call the API directly with `{"username":"x","password":""}`).
* **Expected:** 422 or 400. **Actual:** `201 Created`, and a `user` row with the hash of an empty string.
* **Impact:** The login form requires a password (it returns 422 for an empty one), so the account can never be used. Anyone can create unusable accounts in bulk and squat on usernames. Server-side validation is inconsistent with the UI.
* **Root cause:** The server's sign-up model accepts any string as the password, with no length or emptiness check.
* **Suggested fix:** Require a minimum password length and reject values that are empty after trimming, as the server already does for project names.

### BUG-02: Server accepts a whitespace-only username (Medium)
* **Found by:** TC-BYP-02. The UI blocks this (TC-VAL-03 passes) but the API does not.
* **Steps:** `POST /api/v1/users/ {"username":"   ","password":"Valid@1234"}`. **Expected:** 4xx. **Actual:** 201.
* **Impact:** Invisible or blank usernames appear in the administrator's user list, and different numbers of spaces are distinct users that cannot be told apart.
* **Root cause and fix:** The same sign-up model has no rule on the username either. Trim the value, require at least one visible character, and allow only a fixed set of characters.

### BUG-03: No maximum length for usernames (Low)
* **Found by:** TC-BYP-03. **Steps:** Sign up with a 500-character username. **Expected:** 4xx. **Actual:** 201.
* **Impact:** Unbounded strings reach the database, admin tables and token lookups, which breaks layouts and opens a minor abuse vector.
* **Fix:** Set a maximum length for usernames on the server.

### BUG-04: Server accepts empty or blank flow names (Medium)
* **Found by:** TC-BYP-04 (Flow Details save rewritten in flight). The UI's own guard passes (TC-VAL-06).
* **Steps:** `PATCH /api/v1/flows/{id} {"name":"   "}` (also `POST /flows/` with `name:""`). **Expected:** 422, as projects already do. **Actual:** 200 or 201, and the name is stored blank.
* **Impact:** The flow appears in the list with no title, can't be found by search, and is easy to delete by mistake. Projects reject the same input (TC-BYP-05), so validation is inconsistent across resources.
* **Root cause:** The flow name has no validation rule on the server, either when a flow is created or when it is updated.
* **Suggested fix:** Apply the same name check that projects already use.

### BUG-05: Access token stays valid after logout (Medium, security)
* **Found by:** TC-SESS-07.
* **Steps:** Log in, copy `access_token_lf`, log out, then call `GET /api/v1/users/whoami` with `Authorization: Bearer <token>`.
* **Expected:** 401. **Actual:** 200, for up to 1 h (the token lifetime).
* **Impact:** A stolen or cached access token survives the user's logout. TC-SESS-08 confirms that the refresh token *is* revoked.
* **Root cause:** Logout revokes only the refresh token. The access token is never checked against the logout.
* **Suggested fix:** Keep a session version per user, increase it on logout, and reject tokens issued with an older version. Alternatively, keep a short-lived list of revoked tokens.

### BUG-07: Session is not restored from a valid refresh token when the access cookie has expired (Medium)
* **Found by:** TC-SESS-04.
* **Steps:** Log in. Remove `access_token_lf` but keep `refresh_token_lf`; this is what the browser does once the 1-hour cookie expires. Open any protected page.
* **Expected:** The app calls `/refresh` and continues. **Actual:** It redirects to `/login`.
* **Root cause:** On load, the frontend asks `GET /api/v1/session`, which answers `200 {authenticated:false}` when the access token is missing. Because this is not a 401, the frontend's automatic refresh-and-retry never runs, and the route guard only refreshes a session that is already marked as logged in.
* **Impact:** The 7-day refresh token is effectively a 1-hour session for anyone who closes the tab: users are logged out far more often than the configuration intends.
* **Suggested fix:** When `/session` reports unauthenticated and a refresh cookie may exist, attempt `/refresh` once before redirecting.

![The two session defects: BUG-05 and BUG-07](session-bugs.svg)

### BUG-06: A non-base64 `LANGFLOW_SECRET_KEY` makes every credential write fail with HTTP 500 (Low, configuration robustness)
* **Found by:** Exploratory testing while setting up the environment (manual, reproducible).
* **Steps:** Start Langflow with `LANGFLOW_SECRET_KEY` set to any string of 32 or more characters that is not url-safe base64 of 32 bytes (for example a readable passphrase). Create a global variable or API key.
* **Expected:** The key is rejected or derived at startup. **Actual:** Startup succeeds; later, `POST /api/v1/variables/` returns `500 {"detail":"Fernet key must be 32 url-safe base64-encoded bytes."}`.
* **Root cause:** Keys shorter than 32 characters are hashed into a valid encryption key, but longer keys are used as they are, and nothing checks them at startup.
* **Fix:** Validate the key at startup, or always derive the encryption key by hashing (keeping the old key only to decrypt existing data).

### OBS-01: "Create Variable" silently overwrites an existing variable with the same name (Low, UX)
* **Found by:** TC-VAL-08 (passes; the behaviour is intentional).
* The frontend creates-or-updates by name, so creating `OPENAI_API_KEY` a second time **replaces the stored credential without warning**. The API itself returns `400 Variable name already exists`. A confirmation dialog would prevent accidental loss of a credential.

---

## 7. Repository and reproduction

Repository: **https://github.com/pkelotra/ST_finalProject**. It contains the application source, the dependency installation scripts and the test cases. Setup and run instructions are in the repository's README.

### 7.1 Folder structure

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
└── docs/              report.md, diagrams (*.svg), report.pdf
```

Artefacts per run are in `e2e/reports/`: an HTML report with traces, screenshots and video of every failure (`reports/html/index.html`), `results.json`, `junit.xml` and `summary.md`.

---

## 8. Test environment and browser compatibility

| Item | Version |
|---|---|
| OS | Ubuntu 24.04.3 LTS on WSL2 (kernel 6.6.87.2) |
| Langflow | 1.13.4 (PyPI), Python 3.12.3 |
| PostgreSQL | 16.15 |
| Node.js / Playwright | 22.21.1 / 1.65.1 |
| Chromium | 159.0.8154.6 (Playwright build 1255), "Desktop Chrome" profile |
| Firefox | 159.0 (Playwright build 1572), "Desktop Firefox" profile |
| WebKit | Playwright build 2388. **Opt-in** (`INCLUDE_WEBKIT=1`): it needs OS libraries (`sudo npx playwright install-deps webkit`) that require administrator rights on the test machine. |

Test-environment configuration (`app/langflow.env`):

* `LANGFLOW_AUTO_LOGIN=false`: users must log in; no automatic superuser session.
* `LANGFLOW_NEW_USER_IS_ACTIVE=false`: new accounts stay inactive until an administrator approves them.
* `LANGFLOW_ENABLE_SIGNUP=true`: the public sign-up page is available.
* `LANGFLOW_SUPERUSER` / `LANGFLOW_SUPERUSER_PASSWORD`: the administrator account the tests use to approve users.
* `LANGFLOW_DATABASE_URL`: points to the PostgreSQL database `langflow_test`.
* `LANGFLOW_SECRET_KEY`: a generated Fernet-compatible key (see BUG-06).
* `LANGFLOW_RATE_LIMIT_PER_MINUTE=1000`: the default of 5 login attempts per minute per IP would throttle a suite that logs in roughly 100 times from 127.0.0.1. This is a deliberate deviation for the test environment.
