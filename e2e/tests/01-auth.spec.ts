import { expect, test } from "../fixtures";
import { activateUser, uniqueName } from "../utils/api";
import { loginPage, logout, signUpPage, toasts, uiLogin } from "../utils/ui";

/**
 * Registration & authentication workflow.
 * Langflow (multi-user mode) creates self-registered users as INACTIVE; an
 * administrator must approve them before they can sign in.
 */
test.describe("Registration & authentication", () => {
  test("TC-AUTH-01 new user can sign up and an inactive DB record is created", async ({ page, db }) => {
    const username = uniqueName("signup");
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Secret@123");
    await signUpPage.submit(page).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(toasts(page)).toContainText(/account created|success/i);

    const row = await db.userByName(username);
    expect(row, "user row persisted").toBeDefined();
    expect(row!.is_active).toBe(false);
    expect(row!.is_superuser).toBe(false);
    expect(row!.password, "password must be hashed, not stored in plain text").not.toBe("Secret@123");
    expect(row!.password).toMatch(/^\$2[aby]\$/); // bcrypt hash
  });

  test("TC-AUTH-02 unapproved user cannot sign in", async ({ page, db }) => {
    const username = uniqueName("pending");
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Secret@123");
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/login$/);

    await loginPage.login(page, username, "Secret@123");
    await expect(page.locator("#login-form-error")).toContainText(/waiting for approval/i);
    await expect(page).toHaveURL(/\/login$/);
    expect((await db.userByName(username))!.last_login_at).toBeNull();
  });

  test("TC-AUTH-03 admin approval then successful login updates last_login_at", async ({ page, db, admin }) => {
    const username = uniqueName("approved");
    await signUpPage.open(page);
    await signUpPage.fill(page, username, "Secret@123");
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/login$/);

    const row = await db.userByName(username);
    await activateUser(admin, row!.id);
    expect((await db.userByName(username))!.is_active).toBe(true);

    await uiLogin(page, username, "Secret@123");
    await expect(page).not.toHaveURL(/\/login/);
    expect((await db.userByName(username))!.last_login_at).not.toBeNull();
  });

  test("TC-AUTH-04 logout ends the session and protects private routes", async ({ page, user }) => {
    await uiLogin(page, user.username, user.password);
    await logout(page);

    const cookies = await page.context().cookies();
    expect(cookies.find((c) => c.name === "access_token_lf")).toBeUndefined();
    expect(cookies.find((c) => c.name === "refresh_token_lf")).toBeUndefined();

    await page.goto("/flows");
    await expect(page).toHaveURL(/\/login/);
  });

  test("TC-AUTH-05 wrong password is rejected with a clear message", async ({ page, user }) => {
    await loginPage.login(page, user.username, "not-the-password");
    await expect(page.locator("#login-form-error")).toContainText(/incorrect username or password/i);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("TC-AUTH-06 unknown username is rejected with the same generic message", async ({ page }) => {
    await loginPage.login(page, uniqueName("ghost"), "whatever123");
    // Same message as a wrong password => no username enumeration.
    await expect(page.locator("#login-form-error")).toContainText(/incorrect username or password/i);
  });

  test("TC-AUTH-07 duplicate username is rejected at sign up", async ({ page, user, db }) => {
    await signUpPage.open(page);
    await signUpPage.fill(page, user.username, "Another@123");
    await signUpPage.submit(page).click();

    await expect(page.locator("#signup-form-error")).toContainText(/unavailable/i);
    await expect(page).toHaveURL(/\/signup$/);
    const rows = await db.query(`SELECT 1 FROM "user" WHERE username = $1`, [user.username]);
    expect(rows).toHaveLength(1);
  });

  test("TC-AUTH-08 login session survives a page reload", async ({ page, user }) => {
    await uiLogin(page, user.username, user.password);
    await page.reload();
    await expect(page.getByRole("button", { name: "User" })).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/);
  });
});
