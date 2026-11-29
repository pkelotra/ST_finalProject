import { expect, test } from "../fixtures";
import { authedClient, createFlow, getToken, uniqueName } from "../utils/api";
import { apiLoginIntoBrowser, loginPage, signUpPage, toasts } from "../utils/ui";

/**
 * Network-failure handling. Faults are injected on the client side with
 * Playwright request interception (abort / synthetic 5xx / latency) and with
 * the browser's offline mode, then the UI and DB state are checked.
 */
const ERROR_TEXT = /error|failed|unable|could not|network|try again|went wrong/i;

test.describe("Network failures", () => {
  test("TC-NET-01 login request dropped: error shown, retry succeeds", async ({ page, user }) => {
    await page.route(/\/api\/v1\/login$/, (route) => route.abort("internetdisconnected"));
    await loginPage.login(page, user.username, user.password);
    await expect(page.locator("#login-form-error")).toContainText(ERROR_TEXT);
    await expect(page).toHaveURL(/\/login/);

    await page.unroute(/\/api\/v1\/login$/);
    await loginPage.submit(page).click();
    await expect(page.getByRole("button", { name: "User" })).toBeVisible({ timeout: 30_000 });
  });

  test("TC-NET-02 sign-up hits a 500: error shown, no redirect, no account", async ({ page, db }) => {
    const username = uniqueName("srv500");
    await page.route(/\/api\/v1\/users\/?$/, (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "Internal Server Error" }) })
        : route.continue(),
    );
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Secret@123");
    await signUpPage.submit(page).click();
    await expect(page.locator("#signup-form-error")).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
    expect(await db.userByName(username)).toBeUndefined();
  });

  test.describe("authenticated", () => {
    test.beforeEach(async ({ page, user }) => {
      await apiLoginIntoBrowser(page, user.username, user.password);
    });

    async function openFlowDetails(page: import("@playwright/test").Page, flowName: string) {
      await page.getByRole("button", { name: `More options for ${flowName}` }).click();
      await page.getByRole("menuitem", { name: "Edit details" }).click();
      return page.getByRole("dialog", { name: "Flow Details" });
    }

    test("TC-NET-03 flow rename whose request is dropped reports an error", async ({ page, db, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const flow = await createFlow(api, uniqueName("dropped"));
      await page.goto("/flows");
      const dialog = await openFlowDetails(page, flow.name);
      await page.route(/\/api\/v1\/flows\//, (route) =>
        ["PATCH", "PUT"].includes(route.request().method()) ? route.abort("connectionreset") : route.continue(),
      );
      await dialog.getByRole("textbox", { name: "Flow name" }).fill("never-saved");
      await dialog.getByRole("button", { name: "Save" }).click();

      // react-query retries 3x with back-off (~7 s) before giving up.
      await expect(toasts(page).or(dialog.getByText(ERROR_TEXT))).toContainText(ERROR_TEXT, { timeout: 20_000 });
      expect((await db.flowById(flow.id))!.name).toBe(flow.name);
      await api.dispose();
    });

    test("TC-NET-03b rename made while offline is applied once back online", async ({ page, db, user, context }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const flow = await createFlow(api, uniqueName("offline"));
      await page.goto("/flows");
      const dialog = await openFlowDetails(page, flow.name);
      const finalName = uniqueName("resumed");
      await dialog.getByRole("textbox", { name: "Flow name" }).fill(finalName);

      await context.setOffline(true);
      await dialog.getByRole("button", { name: "Save" }).click();
      await page.waitForTimeout(3_000);
      expect((await db.flowById(flow.id))!.name, "nothing persisted while offline").toBe(flow.name);

      await context.setOffline(false);
      await expect.poll(async () => (await db.flowById(flow.id))!.name, { timeout: 30_000 }).toBe(finalName);
      await expect(dialog).toBeHidden();
      await api.dispose();
    });

    test("TC-NET-04 slow API (4 s latency) still renders the flow list", async ({ page, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const flow = await createFlow(api, uniqueName("slow"));
      await page.route(/\/api\/v1\/(flows|projects)\//, async (route) => {
        await new Promise((r) => setTimeout(r, 4_000));
        await route.continue();
      });
      await page.goto("/flows");
      await expect(page.getByRole("button", { name: `Open flow ${flow.name}` })).toBeVisible({ timeout: 30_000 });
      await expect(toasts(page)).not.toContainText(ERROR_TEXT);
      await api.dispose();
    });

    test("TC-NET-05 variable save gets 503: error shown, no phantom row, nothing in DB", async ({ page, db, user }) => {
      const name = uniqueName("NET").toUpperCase();
      await page.route(/\/api\/v1\/variables\/?$/, (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Service Unavailable" }) })
          : route.continue(),
      );
      await page.goto("/settings/global-variables");
      await page.getByRole("button", { name: "Add New" }).click();
      const dialog = page.getByRole("dialog", { name: "Create Variable" });
      await dialog.getByRole("tab", { name: "Generic" }).click();
      await dialog.getByRole("textbox", { name: "Name*" }).fill(name);
      await dialog.getByRole("textbox", { name: "Value*" }).fill("value");
      await dialog.getByRole("button", { name: "Save Variable" }).click();

      await expect(toasts(page)).toContainText(ERROR_TEXT);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("row", { name: new RegExp(name) })).toHaveCount(0);
      expect(await db.variable(user.id, name)).toBeUndefined();
    });

    test("TC-NET-06 API key generation aborted: no key shown, error reported", async ({ page, db, user }) => {
      await page.route(/\/api\/v1\/api_key\/?$/, (route) =>
        route.request().method() === "POST" ? route.abort("connectionreset") : route.continue(),
      );
      await page.goto("/settings/api-keys");
      await page.getByRole("button", { name: "Add New" }).click();
      const dialog = page.getByRole("dialog", { name: "Create API Key" });
      await dialog.getByRole("button", { name: "Generate API Key" }).click();
      await expect(dialog).toContainText(ERROR_TEXT);
      await expect(page.locator('input[value^="sk-"]')).toHaveCount(0);
      expect(await db.apiKeys(user.id)).toHaveLength(0);
    });

    test("TC-NET-07 backend unreachable: the app tells the user instead of a blank page", async ({ page }) => {
      await page.route(/\/(api\/v1|health)/, (route) => route.abort("connectionrefused"));
      await page.goto("/flows");
      await expect(page.locator("body")).toContainText(/server|connect|unavailable|error|try again|busy/i, { timeout: 30_000 });
    });

    test("TC-NET-08 flow deletion fails: the flow stays listed and in the DB", async ({ page, db, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const flow = await createFlow(api, uniqueName("undeletable"));
      await page.route(/\/api\/v1\/flows\//, (route) =>
        route.request().method() === "DELETE"
          ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "boom" }) })
          : route.continue(),
      );
      await page.goto("/flows");
      await page.getByRole("button", { name: `More options for ${flow.name}` }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      await page.getByRole("dialog").getByRole("button", { name: /delete/i }).click();

      await expect(toasts(page)).toContainText(ERROR_TEXT);
      await page.reload();
      await expect(page.getByRole("button", { name: `Open flow ${flow.name}` })).toBeVisible();
      expect(await db.flowById(flow.id)).toBeDefined();
      await api.dispose();
    });
  });
});
