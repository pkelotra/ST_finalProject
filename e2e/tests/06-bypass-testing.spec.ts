import { APIRequestContext } from "@playwright/test";
import { expect, test } from "../fixtures";
import {
  anonymousClient,
  API,
  authedClient,
  createActiveUser,
  createFlow,
  getToken,
  signUp,
  uniqueName,
} from "../utils/api";
import { apiLoginIntoBrowser, signUpPage } from "../utils/ui";

/**
 * Client-side BYPASS testing (Offutt et al.): every constraint the UI enforces
 * is deliberately circumvented, either by rewriting the request after the
 * browser's validation has passed (page.route) or by calling the server
 * directly. A robust server must enforce the same rules on its own.
 *
 *   value level        – values the UI would never send (empty, blank, oversized)
 *   parameter level    – extra / tampered parameters (mass assignment, owner id)
 *   control-flow level – skipping the intended navigation (IDOR, admin-only calls)
 */

test.describe("Bypass testing – value level", () => {
  test("TC-BYP-01 empty password injected into a valid sign-up request is rejected", async ({ page, db, bug }) => {
    bug("BUG-01", "Server accepts sign-up with an empty password");
    const username = uniqueName("emptypw");
    // Let the form pass its client-side checks, then strip the password in flight.
    await page.route(/\/api\/v1\/users\/?$/, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const body = route.request().postDataJSON();
      await route.continue({ postData: JSON.stringify({ ...body, password: "" }) });
    });
    const response = page.waitForResponse((r) => /\/api\/v1\/users\/?$/.test(r.url()) && r.request().method() === "POST");
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Valid@1234");
    await signUpPage.submit(page).click();

    expect((await response).status(), "server must reject an empty password").toBeGreaterThanOrEqual(400);
    expect(await db.userByName(username), "no account with empty password").toBeUndefined();
  });

  test("TC-BYP-02 whitespace-only username sent directly to the API is rejected", async ({ db, bug }) => {
    bug("BUG-02", "Server accepts a whitespace-only username (UI blocks it)");
    const username = " ".repeat(3 + Math.floor(Math.random() * 20));
    const { status } = await signUp(username, "Valid@1234");
    expect(status).toBeGreaterThanOrEqual(400);
    expect(await db.userByName(username)).toBeUndefined();
  });

  test("TC-BYP-03 oversized username (500 chars) is rejected", async ({ bug }) => {
    bug("BUG-03", "No maximum length on username");
    const { status } = await signUp("u" + uniqueName("x") + "a".repeat(480), "Valid@1234");
    expect(status).toBeGreaterThanOrEqual(400);
  });

  test("TC-BYP-04 empty flow name injected into the Flow Details save is rejected", async ({ page, user, db, bug }) => {
    bug("BUG-04", "Server accepts empty / blank flow names (UI disables Save)");
    await apiLoginIntoBrowser(page, user.username, user.password);
    const api = await authedClient(await getToken(user.username, user.password));
    const flow = await createFlow(api, uniqueName("victim"));

    await page.route(new RegExp(`/api/v1/flows/${flow.id}$`), async (route) => {
      const req = route.request();
      if (!["PATCH", "PUT"].includes(req.method())) return route.continue();
      await route.continue({ postData: JSON.stringify({ ...req.postDataJSON(), name: "   " }) });
    });
    await page.goto("/flows");
    await page.getByRole("button", { name: `More options for ${flow.name}` }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog", { name: "Flow Details" });
    await dialog.getByRole("textbox", { name: "Flow name" }).fill(uniqueName("legit"));
    await dialog.getByRole("button", { name: "Save" }).click();

    await page.waitForTimeout(1500);
    expect((await db.flowById(flow.id))!.name.trim(), "blank name must not be persisted").not.toBe("");
    await api.dispose();
  });

  test("TC-BYP-05 project name without letters/digits is rejected by the server", async ({ user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    const res = await api.post(`${API}/projects/`, { data: { name: "!!!", description: "" } });
    expect(res.status()).toBe(422);
    await api.dispose();
  });

  test("TC-BYP-06 variable with empty name or value is rejected by the server", async ({ user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    for (const data of [
      { name: "", value: "x", type: "Generic", default_fields: [] },
      { name: uniqueName("EMPTY"), value: "", type: "Generic", default_fields: [] },
    ]) {
      const res = await api.post(`${API}/variables/`, { data });
      expect(res.status(), JSON.stringify(data)).toBe(400);
    }
    await api.dispose();
  });
});

test.describe("Bypass testing – parameter level", () => {
  test("TC-BYP-07 sign-up ignores injected is_superuser / is_active", async ({ page, db }) => {
    const username = uniqueName("mass");
    await page.route(/\/api\/v1\/users\/?$/, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const body = route.request().postDataJSON();
      await route.continue({ postData: JSON.stringify({ ...body, is_superuser: true, is_active: true }) });
    });
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Valid@1234");
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/login$/);

    const row = await db.userByName(username);
    expect(row!.is_superuser).toBe(false);
    expect(row!.is_active).toBe(false);
  });

  test("TC-BYP-08 creating a flow with someone else's user_id assigns it to the caller", async ({ user, admin, db }) => {
    const victim = await createActiveUser(admin, "victim");
    const api = await authedClient(await getToken(user.username, user.password));
    const res = await api.post(`${API}/flows/`, {
      data: { name: uniqueName("planted"), user_id: victim.id, data: { nodes: [], edges: [] } },
    });
    expect(res.status()).toBe(201);
    const { id } = await res.json();
    expect((await db.flowById(id))!.user_id).toBe(user.id);
    await api.dispose();
  });
});

test.describe("Bypass testing – control-flow level (unauthorized access)", () => {
  let owner: APIRequestContext;
  let intruder: APIRequestContext;

  test.beforeEach(async ({ admin }) => {
    const a = await createActiveUser(admin, "owner");
    const b = await createActiveUser(admin, "intruder");
    owner = await authedClient(await getToken(a.username, a.password));
    intruder = await authedClient(await getToken(b.username, b.password));
  });
  test.afterEach(async () => {
    await owner.dispose();
    await intruder.dispose();
  });

  test("TC-BYP-09 another user's flow cannot be read, modified or deleted (IDOR)", async ({ db }) => {
    const flow = await createFlow(owner, uniqueName("private"));
    expect((await intruder.get(`${API}/flows/${flow.id}`)).status()).toBe(404);
    expect((await intruder.patch(`${API}/flows/${flow.id}`, { data: { name: "pwned" } })).status()).toBe(404);
    expect((await intruder.delete(`${API}/flows/${flow.id}`)).status()).toBe(404);
    const row = await db.flowById(flow.id);
    expect(row!.name).toBe(flow.name);
    const list = await (await intruder.get(`${API}/flows/`)).json();
    expect(JSON.stringify(list)).not.toContain(flow.id);
  });

  test("TC-BYP-10 opening another user's flow URL in the browser does not reveal it", async ({ page, admin }) => {
    const flow = await createFlow(owner, uniqueName("secretflow"));
    const peeker = await createActiveUser(admin, "peeker");
    await apiLoginIntoBrowser(page, peeker.username, peeker.password);
    await page.goto(`/flow/${flow.id}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(flow.name)).toHaveCount(0);
  });

  test("TC-BYP-11 regular user cannot call administrator endpoints", async ({ db }) => {
    const me = await (await intruder.get(`${API}/users/whoami`)).json();
    expect((await intruder.get(`${API}/users/`)).status()).toBe(403);
    expect((await intruder.patch(`${API}/users/${me.id}`, { data: { is_superuser: true } })).status()).toBe(403);
    const adminRow = await db.userByName(process.env.LANGFLOW_ADMIN_USER ?? "admin");
    expect((await intruder.delete(`${API}/users/${adminRow!.id}`)).status()).toBe(403);
    expect((await db.userByName(me.username))!.is_superuser).toBe(false);
  });

  test("TC-BYP-12 anonymous requests to protected endpoints are refused", async () => {
    const anon = await anonymousClient();
    for (const path of ["/flows/", "/variables/", "/api_key/", "/users/whoami", "/projects/"]) {
      const status = (await anon.get(`${API}${path}`)).status();
      expect([401, 403], `${path} -> ${status}`).toContain(status);
    }
    await anon.dispose();
  });
});
