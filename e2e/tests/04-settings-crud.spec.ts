import { expect, test } from "../fixtures";
import { anonymousClient, API, uniqueName } from "../utils/api";
import { apiLoginIntoBrowser } from "../utils/ui";

/** Global variables & API keys: create/edit/delete with DB verification. */
test.describe("Settings records CRUD", () => {
  test.beforeEach(async ({ page, user }) => {
    await apiLoginIntoBrowser(page, user.username, user.password);
  });

  async function createVariable(page: import("@playwright/test").Page, name: string, value: string, type: "Credential" | "Generic") {
    await page.goto("/settings/global-variables");
    await page.getByRole("button", { name: "Add New" }).click();
    const dialog = page.getByRole("dialog", { name: "Create Variable" });
    await dialog.getByRole("tab", { name: type }).click();
    await dialog.getByRole("textbox", { name: "Name*" }).fill(name);
    await dialog.getByRole("textbox", { name: "Value*" }).fill(value);
    await dialog.getByRole("button", { name: "Save Variable" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  }

  test("TC-VAR-01 create a Credential variable: stored encrypted, masked in UI", async ({ page, db, user }) => {
    const name = uniqueName("CRED").toUpperCase();
    await createVariable(page, name, "super-secret-value", "Credential");

    const row = page.getByRole("row", { name: new RegExp(name) });
    await expect(row).toContainText("*****");
    await expect(row).not.toContainText("super-secret-value");

    const dbRow = await db.variable(user.id, name);
    expect(dbRow, "variable persisted").toBeDefined();
    expect(dbRow!.type).toBe("Credential");
    expect(dbRow!.value, "credential must be encrypted at rest").not.toContain("super-secret-value");
  });

  test("TC-VAR-02 create a Generic variable", async ({ page, db, user }) => {
    const name = uniqueName("GEN").toUpperCase();
    await createVariable(page, name, "plain-value", "Generic");
    const dbRow = await db.variable(user.id, name);
    expect(dbRow!.type).toBe("Generic");
  });

  test("TC-VAR-03 edit a variable value updates the DB", async ({ page, db, user }) => {
    const name = uniqueName("EDIT").toUpperCase();
    await createVariable(page, name, "first-value", "Generic");
    const before = (await db.variable(user.id, name))!.value;

    await page.getByRole("row", { name: new RegExp(name) }).getByRole("gridcell").nth(1).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("textbox", { name: "Value*" }).fill("second-value");
    await dialog.getByRole("button", { name: /save|update/i }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await db.variable(user.id, name))!.value).not.toBe(before);
  });

  test("TC-VAR-04 delete a variable removes the DB row", async ({ page, db, user }) => {
    const name = uniqueName("DEL").toUpperCase();
    await createVariable(page, name, "to-delete", "Generic");

    await page.getByRole("row", { name: new RegExp(name) }).getByRole("checkbox").check();
    await page.getByRole("button", { name: "Delete selected items" }).click();
    await expect(page.getByRole("row", { name: new RegExp(name) })).toBeHidden();
    await expect.poll(async () => await db.variable(user.id, name)).toBeUndefined();
  });

  test("TC-KEY-01 generate an API key that authenticates API calls", async ({ page, db, user }) => {
    await page.goto("/settings/api-keys");
    await page.getByRole("button", { name: "Add New" }).click();
    const dialog = page.getByRole("dialog", { name: "Create API Key" });
    const keyName = uniqueName("key");
    await dialog.getByRole("textbox", { name: "Description (optional)" }).fill(keyName);
    await dialog.getByRole("button", { name: "Generate API Key" }).click();

    // The key is shown exactly once, in the dialog.
    const keyInput = page.getByRole("dialog").locator('input[value^="sk-"]');
    await expect(keyInput).toBeVisible();
    const apiKey = await keyInput.inputValue();

    const keys = await db.apiKeys(user.id);
    const row = keys.find((k) => k.name === keyName);
    expect(row, "api key persisted").toBeDefined();
    expect(row!.api_key, "API key must not be stored in plain text").not.toBe(apiKey);

    const anon = await anonymousClient();
    const res = await anon.get(`${API}/flows/`, { headers: { "x-api-key": apiKey } });
    expect(res.status()).toBe(200);
    await anon.dispose();
  });

  test("TC-KEY-02 deleting an API key revokes it", async ({ page, db, user }) => {
    // Create through the same endpoint the UI uses, then delete through the UI.
    const res = await page.request.post(`${API}/api_key/`, { data: { name: uniqueName("revoke") } });
    expect(res.status()).toBe(200);
    const { api_key: apiKey, name } = await res.json();

    await page.goto("/settings/api-keys");
    const row = page.getByRole("row", { name: new RegExp(name) });
    await row.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Delete selected items" }).click();
    await expect(row).toBeHidden();
    await expect.poll(async () => (await db.apiKeys(user.id)).some((k) => k.name === name)).toBe(false);

    const anon = await anonymousClient();
    const after = await anon.get(`${API}/flows/`, { headers: { "x-api-key": apiKey } });
    expect(after.status()).toBeGreaterThanOrEqual(401);
    await anon.dispose();
  });
});
