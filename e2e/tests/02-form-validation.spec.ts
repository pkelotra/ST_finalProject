import { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { authedClient, createFlow, getToken, uniqueName } from "../utils/api";
import { apiLoginIntoBrowser, loginPage, signUpPage } from "../utils/ui";

/** Counts requests matching a URL pattern + method, to prove client-side validation blocked the submit. */
function countRequests(page: Page, method: string, pattern: RegExp) {
  const hits: string[] = [];
  page.on("request", (r) => {
    if (r.method() === method && pattern.test(r.url())) hits.push(r.url());
  });
  return hits;
}

test.describe("Form validation (client side)", () => {
  test("TC-VAL-01 empty sign-up form shows required errors and sends nothing", async ({ page }) => {
    await signUpPage.open(page);
    const posts = countRequests(page, "POST", /\/api\/v1\/users\/?$/);
    await signUpPage.submit(page).click();

    await expect(page.locator("#signup-username-error")).toBeVisible();
    await expect(page.locator("#signup-password-error")).toBeVisible();
    await expect(page.locator("#signup-confirm-password-error")).toBeVisible();
    await expect(signUpPage.username(page)).toHaveAttribute("aria-invalid", "true");
    expect(posts).toHaveLength(0);
  });

  test("TC-VAL-02 password confirmation mismatch blocks sign-up", async ({ page, db }) => {
    const username = uniqueName("mismatch");
    await signUpPage.open(page);
    const posts = countRequests(page, "POST", /\/api\/v1\/users\/?$/);
    await signUpPage.fill(page, username, "Secret@123", "Secret@124");
    await signUpPage.submit(page).click();

    await expect(page.locator("#signup-confirm-password-error")).toContainText(/match/i);
    expect(posts).toHaveLength(0);
    expect(await db.userByName(username)).toBeUndefined();
  });

  test("TC-VAL-03 whitespace-only username is rejected by the sign-up form", async ({ page }) => {
    await signUpPage.open(page);
    const posts = countRequests(page, "POST", /\/api\/v1\/users\/?$/);
    await signUpPage.fill(page, "     ", "Secret@123");
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/signup$/);
    expect(posts).toHaveLength(0);
  });

  test("TC-VAL-04 empty login form shows required errors and sends nothing", async ({ page }) => {
    await loginPage.open(page);
    const posts = countRequests(page, "POST", /\/api\/v1\/login$/);
    await loginPage.submit(page).click();
    await expect(page.locator("#login-username-error")).toBeVisible();
    await expect(page.locator("#login-password-error")).toBeVisible();
    expect(posts).toHaveLength(0);
  });

  test("TC-VAL-05 sign-up trims surrounding spaces consistently with login", async ({ page, admin, db }) => {
    const username = uniqueName("trim");
    await signUpPage.open(page);
    await signUpPage.fill(page, `  ${username}  `, "  Secret@123  ");
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/login$/);
    const row = await db.userByName(username);
    expect(row, "username stored trimmed").toBeDefined();
    await admin.patch(`/api/v1/users/${row!.id}`, { data: { is_active: true } });

    await loginPage.login(page, username, "Secret@123");
    await expect(page.getByRole("button", { name: "User" })).toBeVisible();
  });

  test.describe("authenticated forms", () => {
    test.beforeEach(async ({ page, user }) => {
      await apiLoginIntoBrowser(page, user.username, user.password);
    });

    test("TC-VAL-06 Flow Details cannot be saved with an empty name", async ({ page, db, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const flow = await createFlow(api, uniqueName("named"));
      await page.goto("/flows");
      await page.getByRole("button", { name: `More options for ${flow.name}` }).click();
      await page.getByRole("menuitem", { name: "Edit details" }).click();
      const dialog = page.getByRole("dialog", { name: "Flow Details" });
      await dialog.getByRole("textbox", { name: "Flow name" }).fill("");

      const save = dialog.getByRole("button", { name: "Save" });
      if (await save.isEnabled()) await save.click();
      expect((await db.flowById(flow.id))!.name).toBe(flow.name);
      await api.dispose();
    });

    test("TC-VAL-07 Create Variable requires name and value", async ({ page }) => {
      await page.goto("/settings/global-variables");
      await page.getByRole("button", { name: "Add New" }).click();
      const dialog = page.getByRole("dialog", { name: "Create Variable" });
      const save = dialog.getByRole("button", { name: "Save Variable" });
      await expect(save).toBeDisabled();
      await dialog.getByRole("textbox", { name: "Name*" }).fill("ONLY_NAME");
      await expect(save).toBeDisabled();
      await dialog.getByRole("textbox", { name: "Name*" }).fill("");
      await dialog.getByRole("textbox", { name: "Value*" }).fill("only-value");
      await expect(save).toBeDisabled();
    });

    test("TC-VAL-08 re-using a variable name updates it instead of creating a duplicate", async ({ page, db, user, bug }) => {
      // The UI upserts by name (useGlobalVariableUpsert); the raw API returns 400.
      bug("OBS-01", "Create Variable silently overwrites an existing variable with the same name (no warning)");
      const name = uniqueName("DUPVAR").toUpperCase();
      for (let i = 0; i < 2; i++) {
        await page.goto("/settings/global-variables");
        await page.getByRole("button", { name: "Add New" }).click();
        const dialog = page.getByRole("dialog", { name: "Create Variable" });
        await dialog.getByRole("tab", { name: "Generic" }).click();
        await dialog.getByRole("textbox", { name: "Name*" }).fill(name);
        await dialog.getByRole("textbox", { name: "Value*" }).fill(`value-${i}`);
        await dialog.getByRole("button", { name: "Save Variable" }).click();
        if (i === 0) await expect(dialog).toBeHidden();
      }
      await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("value-1");
      const rows = await db.query(`SELECT value FROM variable WHERE user_id = $1 AND name = $2`, [user.id, name]);
      expect(rows, "no duplicate row").toHaveLength(1);
    });

    test("TC-VAL-09 HTML/script in a flow name is rendered as text (no XSS)", async ({ page, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      const payload = `<img src=x onerror="window.__xss=1">${Date.now()}`;
      await createFlow(api, payload);
      await page.goto("/flows");
      await expect(page.getByText(payload)).toBeVisible();
      expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();
      await api.dispose();
    });

    test("TC-VAL-10 project name without letters or digits is rejected", async ({ page, db, user }) => {
      const api = await authedClient(await getToken(user.username, user.password));
      await createFlow(api, uniqueName("seed"));
      await page.goto("/flows");
      const before = await db.foldersByUser(user.id);
      await page.getByRole("button", { name: "Create new project" }).click();
      await expect.poll(async () => (await db.foldersByUser(user.id)).length).toBe(before.length + 1);
      const created = (await db.foldersByUser(user.id)).find((f) => !before.some((b) => b.id === f.id))!;

      await page.getByRole("button", { name: `Options for ${created.name}` }).click();
      await page.getByRole("menuitem", { name: /rename/i }).click();
      const input = page.getByRole("complementary", { name: "Projects" }).getByRole("textbox");
      await input.fill("!!!");
      await input.press("Enter");

      await page.waitForTimeout(1500);
      expect((await db.foldersByUser(user.id)).find((f) => f.id === created.id)!.name).toBe(created.name);
      await api.dispose();
    });
  });
});
