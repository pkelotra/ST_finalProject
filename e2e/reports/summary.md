# Test execution summary

| Browser | Total | Passed | Failed | Pass rate |
|---|---|---|---|---|
| chromium | 64 | 58 | 6 | 90.6% |
| firefox | 64 | 58 | 6 | 90.6% |
| **All** | **128** | **116** | **12** | **90.6%** |

| Spec | chromium (pass/total) | firefox (pass/total) |
|---|---|---|
| 01-auth.spec.ts | 8/8 | 8/8 |
| 02-form-validation.spec.ts | 10/10 | 10/10 |
| 03-flows-crud.spec.ts | 7/7 | 7/7 |
| 04-settings-crud.spec.ts | 6/6 | 6/6 |
| 05-critical-workflow.spec.ts | 1/1 | 1/1 |
| 06-bypass-testing.spec.ts | 8/12 | 8/12 |
| 07-session-data.spec.ts | 9/11 | 9/11 |
| 08-network-failures.spec.ts | 9/9 | 9/9 |

### Results per test case

#### Authentication and registration

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-AUTH-01 | new user can sign up and an inactive DB record is created | PASS | PASS | - |
| TC-AUTH-02 | unapproved user cannot sign in | PASS | PASS | - |
| TC-AUTH-03 | admin approval then successful login updates last_login_at | PASS | PASS | - |
| TC-AUTH-04 | logout ends the session and protects private routes | PASS | PASS | - |
| TC-AUTH-05 | wrong password is rejected with a clear message | PASS | PASS | - |
| TC-AUTH-06 | unknown username is rejected with the same generic message | PASS | PASS | - |
| TC-AUTH-07 | duplicate username is rejected at sign up | PASS | PASS | - |
| TC-AUTH-08 | login session survives a page reload | PASS | PASS | - |

#### Form validation

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-VAL-01 | empty sign-up form shows required errors and sends nothing | PASS | PASS | - |
| TC-VAL-02 | password confirmation mismatch blocks sign-up | PASS | PASS | - |
| TC-VAL-03 | whitespace-only username is rejected by the sign-up form | PASS | PASS | - |
| TC-VAL-04 | empty login form shows required errors and sends nothing | PASS | PASS | - |
| TC-VAL-05 | sign-up trims surrounding spaces consistently with login | PASS | PASS | - |
| TC-VAL-06 | Flow Details cannot be saved with an empty name | PASS | PASS | - |
| TC-VAL-07 | Create Variable requires name and value | PASS | PASS | - |
| TC-VAL-08 | re-using a variable name updates it instead of creating a duplicate | PASS | PASS | OBS-01: Create Variable silently overwrites an existing variable with the same name (no warning) |
| TC-VAL-09 | HTML/script in a flow name is rendered as text (no XSS) | PASS | PASS | - |
| TC-VAL-10 | project name without letters or digits is rejected | PASS | PASS | - |

#### Flow management

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-FLOW-01 | create a blank flow from the UI persists a flow row | PASS | PASS | - |
| TC-FLOW-02 | adding a component on the canvas is saved to flow.data | PASS | PASS | - |
| TC-FLOW-03 | rename flow and edit description via Flow Details | PASS | PASS | - |
| TC-FLOW-04 | duplicate a flow creates a second DB row | PASS | PASS | - |
| TC-FLOW-05 | delete a flow removes the DB row | PASS | PASS | - |
| TC-FLOW-06 | search filters the flow list | PASS | PASS | - |
| TC-PROJ-01 | create and rename a project (folder) | PASS | PASS | - |

#### Projects, variables and API keys

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-VAR-01 | create a Credential variable: stored encrypted, masked in UI | PASS | PASS | - |
| TC-VAR-02 | create a Generic variable | PASS | PASS | - |
| TC-VAR-03 | edit a variable value updates the DB | PASS | PASS | - |
| TC-VAR-04 | delete a variable removes the DB row | PASS | PASS | - |
| TC-KEY-01 | generate an API key that authenticates API calls | PASS | PASS | - |
| TC-KEY-02 | deleting an API key revokes it | PASS | PASS | - |

#### Critical workflow

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-E2E-01 | register, build, run and persist a chat flow | PASS | PASS | - |

#### Bypass testing

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-BYP-01 | empty password injected into a valid sign-up request is rejected | **FAIL** | **FAIL** | BUG-01: Server accepts sign-up with an empty password |
| TC-BYP-02 | whitespace-only username sent directly to the API is rejected | **FAIL** | **FAIL** | BUG-02: Server accepts a whitespace-only username (UI blocks it) |
| TC-BYP-03 | oversized username (500 chars) is rejected | **FAIL** | **FAIL** | BUG-03: No maximum length on username |
| TC-BYP-04 | empty flow name injected into the Flow Details save is rejected | **FAIL** | **FAIL** | BUG-04: Server accepts empty / blank flow names (UI disables Save) |
| TC-BYP-05 | project name without letters/digits is rejected by the server | PASS | PASS | - |
| TC-BYP-06 | variable with empty name or value is rejected by the server | PASS | PASS | - |
| TC-BYP-07 | sign-up ignores injected is_superuser / is_active | PASS | PASS | - |
| TC-BYP-08 | creating a flow with someone else's user_id assigns it to the caller | PASS | PASS | - |
| TC-BYP-09 | another user's flow cannot be read, modified or deleted (IDOR) | PASS | PASS | - |
| TC-BYP-10 | opening another user's flow URL in the browser does not reveal it | PASS | PASS | - |
| TC-BYP-11 | regular user cannot call administrator endpoints | PASS | PASS | - |
| TC-BYP-12 | anonymous requests to protected endpoints are refused | PASS | PASS | - |

#### Session-data testing

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-SESS-01 | protected pages redirect to login without a session | PASS | PASS | - |
| TC-SESS-02 | auth cookies are HttpOnly and not readable by page scripts | PASS | PASS | - |
| TC-SESS-03 | corrupted access token and no refresh token forces re-login | PASS | PASS | - |
| TC-SESS-04 | expired access cookie is renewed from the refresh token on reload | **FAIL** | **FAIL** | BUG-07: Session is not restored from a valid refresh token when the access cookie has expired |
| TC-SESS-04b | corrupted access token with a valid refresh token | PASS | PASS | - |
| TC-SESS-05 | forged JWTs (alg=none / wrong signature) are rejected | PASS | PASS | - |
| TC-SESS-06 | expired access token is rejected | PASS | PASS | - |
| TC-SESS-07 | access token is no longer accepted after logout | **FAIL** | **FAIL** | BUG-05: Access token stays valid after logout (only the refresh token is revoked) |
| TC-SESS-08 | refresh token is revoked on logout | PASS | PASS | - |
| TC-SESS-09 | deactivating a user ends their live session | PASS | PASS | - |
| TC-SESS-10 | two users in separate browser contexts see only their own data | PASS | PASS | - |

#### Network failures

| ID | Test case | chromium | firefox | Bug |
|---|---|---|---|---|
| TC-NET-01 | login request dropped: error shown, retry succeeds | PASS | PASS | - |
| TC-NET-02 | sign-up hits a 500: error shown, no redirect, no account | PASS | PASS | - |
| TC-NET-03 | flow rename whose request is dropped reports an error | PASS | PASS | - |
| TC-NET-03b | rename made while offline is applied once back online | PASS | PASS | - |
| TC-NET-04 | slow API (4 s latency) still renders the flow list | PASS | PASS | - |
| TC-NET-05 | variable save gets 503: error shown, no phantom row, nothing in DB | PASS | PASS | - |
| TC-NET-06 | API key generation aborted: no key shown, error reported | PASS | PASS | - |
| TC-NET-07 | backend unreachable: the app tells the user instead of a blank page | PASS | PASS | - |
| TC-NET-08 | flow deletion fails: the flow stays listed and in the DB | PASS | PASS | - |
