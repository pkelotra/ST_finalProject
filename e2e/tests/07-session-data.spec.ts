import { BrowserContext } from "@playwright/test";
import { expect, test } from "../fixtures";
import { anonymousClient, API, authedClient, createActiveUser, createFlow, getToken, uniqueName } from "../utils/api";
import { apiLoginIntoBrowser, logout, uiLogin } from "../utils/ui";

/**
 * Session-data based testing: the client-side session state (auth cookies)
 * is removed, corrupted, forged, replayed or invalidated server side, and the
 * application's reaction is checked.
 */
async function cookie(context: BrowserContext, name: string) {
  return (await context.cookies()).find((c) => c.name === name);
}

async function setCookie(context: BrowserContext, name: string, value: string) {
  const existing = await cookie(context, name);
  await context.addCookies([{ ...existing!, value }]);
}

function b64url(obj: object) {
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
}

test.describe("Session data manipulation", () => {
  test("TC-SESS-01 protected pages redirect to login without a session", async ({ page }) => {
    for (const path of ["/flows", "/settings/global-variables", "/settings/api-keys", "/flow/00000000-0000-0000-0000-000000000000"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test("TC-SESS-02 auth cookies are HttpOnly and not readable by page scripts", async ({ page, user }) => {
    await uiLogin(page, user.username, user.password);
    const refresh = await cookie(page.context(), "refresh_token_lf");
    expect(refresh, "refresh cookie set").toBeDefined();
    expect(refresh!.httpOnly).toBe(true);
    expect(refresh!.sameSite).not.toBe("None");
    const visible = await page.evaluate(() => document.cookie);
    expect(visible).not.toContain(refresh!.value);
  });

  test("TC-SESS-03 corrupted access token and no refresh token forces re-login", async ({ page, user }) => {
    await apiLoginIntoBrowser(page, user.username, user.password);
    await setCookie(page.context(), "access_token_lf", "corrupted.token.value");
    await page.context().clearCookies({ name: "refresh_token_lf" });
    await page.goto("/flows");
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
  });

  test("TC-SESS-04 expired access cookie is renewed from the refresh token on reload", async ({ page, user, bug }) => {
    bug("BUG-07", "Session is not restored from a valid refresh token when the access cookie has expired");
    await apiLoginIntoBrowser(page, user.username, user.password);
    // The access cookie's lifetime equals the access-token lifetime (1 h), the
    // refresh cookie lives much longer; removing the access cookie simulates
    // coming back after the access token expired.
    await page.context().clearCookies({ name: "access_token_lf" });
    expect(await cookie(page.context(), "refresh_token_lf")).toBeDefined();
    await page.goto("/settings/global-variables");
    await expect(page.getByRole("heading", { name: "Global Variables" })).toBeVisible({ timeout: 20_000 });
  });

  test("TC-SESS-04b corrupted access token with a valid refresh token", async ({ page, user }) => {
    await apiLoginIntoBrowser(page, user.username, user.password);
    await setCookie(page.context(), "access_token_lf", "corrupted.token.value");
    await page.goto("/settings/global-variables");
    // Either a silent refresh or a clean redirect to login is acceptable; an
    // error page or a half-rendered authenticated shell is not.
    const heading = page.getByRole("heading", { name: "Global Variables" });
    const login = page.getByRole("heading", { name: "Sign in to Langflow" });
    await expect(heading.or(login)).toBeVisible({ timeout: 20_000 });
    if (await login.isVisible()) {
      await expect(page.getByRole("button", { name: "User" })).toHaveCount(0);
    }
  });

  test("TC-SESS-05 forged JWTs (alg=none / wrong signature) are rejected", async ({ user, db }) => {
    const me = await db.userByName(user.username);
    const payload = { sub: me!.id, type: "access", exp: Math.floor(Date.now() / 1000) + 3600 };
    const none = `${b64url({ alg: "none", typ: "JWT" })}.${b64url(payload)}.`;
    const real = await getToken(user.username, user.password);
    const [h, , sig] = real.split(".");
    const tamperedPayload = `${h}.${b64url({ ...payload, sub: (await db.userByName(process.env.LANGFLOW_ADMIN_USER ?? "admin"))!.id })}.${sig}`;
    const anon = await anonymousClient();
    for (const token of [none, tamperedPayload]) {
      const res = await anon.get(`${API}/users/whoami`, { headers: { Authorization: `Bearer ${token}` } });
      expect(res.status()).toBe(401);
    }
    await anon.dispose();
  });

  test("TC-SESS-06 expired access token is rejected", async ({ user }) => {
    const real = await getToken(user.username, user.password);
    const [h, p, s] = real.split(".");
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    const expired = `${h}.${b64url({ ...claims, exp: 1_000_000_000 })}.${s}`;
    const anon = await anonymousClient();
    const res = await anon.get(`${API}/users/whoami`, { headers: { Authorization: `Bearer ${expired}` } });
    expect(res.status()).toBe(401);
    await anon.dispose();
  });

  test("TC-SESS-07 access token is no longer accepted after logout", async ({ page, user, bug }) => {
    bug("BUG-05", "Access token stays valid after logout (only the refresh token is revoked)");
    await uiLogin(page, user.username, user.password);
    const access = (await cookie(page.context(), "access_token_lf"))!.value;
    await logout(page);

    const replay = await authedClient(access);
    const res = await replay.get(`${API}/users/whoami`);
    expect(res.status(), "replayed access token after logout").toBe(401);
    await replay.dispose();
  });

  test("TC-SESS-08 refresh token is revoked on logout", async ({ page, user }) => {
    await uiLogin(page, user.username, user.password);
    const refresh = (await cookie(page.context(), "refresh_token_lf"))!.value;
    await logout(page);

    const anon = await anonymousClient();
    const res = await anon.post(`${API}/refresh`, { headers: { Cookie: `refresh_token_lf=${refresh}` } });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    await anon.dispose();
  });

  test("TC-SESS-09 deactivating a user ends their live session", async ({ page, user, admin }) => {
    await apiLoginIntoBrowser(page, user.username, user.password);
    const api = await authedClient(await getToken(user.username, user.password));
    const flow = await createFlow(api, uniqueName("live"));
    await page.goto("/flows");
    await expect(page.getByRole("button", { name: `Open flow ${flow.name}` })).toBeVisible();

    await admin.patch(`${API}/users/${user.id}`, { data: { is_active: false } });
    expect((await api.get(`${API}/flows/`)).status()).toBe(401);
    await page.reload();
    await expect(page.getByRole("button", { name: `Open flow ${flow.name}` })).toBeHidden({ timeout: 20_000 });
    await api.dispose();
  });

  test("TC-SESS-10 two users in separate browser contexts see only their own data", async ({ browser, admin }) => {
    const a = await createActiveUser(admin, "ctxA");
    const b = await createActiveUser(admin, "ctxB");
    const flowA = await createFlow(await authedClient(await getToken(a.username, a.password)), uniqueName("onlyA"));

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    await apiLoginIntoBrowser(pageA, a.username, a.password);
    await apiLoginIntoBrowser(pageB, b.username, b.password);
    await pageA.goto("/flows");
    await expect(pageA.getByRole("button", { name: `Open flow ${flowA.name}` })).toBeVisible();
    await pageB.goto("/");
    await expect(pageB.getByText(flowA.name)).toHaveCount(0);
    await ctxA.close();
    await ctxB.close();
  });
});
