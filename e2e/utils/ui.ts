import { expect, Page } from "@playwright/test";
import { API } from "./api";

/** Page-object style helpers built on accessible roles/labels of the Langflow UI. */
export const loginPage = {
  async open(page: Page) {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in to Langflow" })).toBeVisible();
  },
  username: (page: Page) => page.getByRole("textbox", { name: "Username *" }),
  password: (page: Page) => page.getByRole("textbox", { name: "Password *" }),
  submit: (page: Page) => page.getByRole("button", { name: "Sign In" }),
  async login(page: Page, username: string, password: string) {
    await this.open(page);
    await this.username(page).fill(username);
    await this.password(page).fill(password);
    await this.submit(page).click();
  },
};

export const signUpPage = {
  async open(page: Page) {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: "Sign up for Langflow" })).toBeVisible();
  },
  username: (page: Page) => page.getByRole("textbox", { name: "Username *" }),
  password: (page: Page) => page.getByRole("textbox", { name: "Password *", exact: true }),
  confirm: (page: Page) => page.getByRole("textbox", { name: "Confirm your password *" }),
  submit: (page: Page) => page.getByRole("button", { name: "Sign Up" }),
  async fill(page: Page, username: string, password: string, confirm = password) {
    await this.username(page).fill(username);
    await this.password(page).fill(password);
    await this.confirm(page).fill(confirm);
  },
};

/** Logs in through the UI and waits until the authenticated shell is visible. */
export async function uiLogin(page: Page, username: string, password: string) {
  await loginPage.login(page, username, password);
  await expect(page.getByRole("button", { name: "User" })).toBeVisible({ timeout: 30_000 });
}

/**
 * Faster login for tests whose subject is not the login form: authenticate
 * through the same endpoint, sharing the browser context's cookie jar.
 */
export async function apiLoginIntoBrowser(page: Page, username: string, password: string) {
  const res = await page.request.post(`${API}/login`, { form: { username, password } });
  expect(res.status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "User" })).toBeVisible({ timeout: 30_000 });
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "User" }).click();
  await page.getByRole("menuitem", { name: "Logout" }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** The notification region Langflow uses for success/error toasts. */
export const toasts = (page: Page) => page.getByRole("region", { name: "Notifications" });

/** Creates a blank flow from the home page and returns its id (from the URL). */
export async function createBlankFlowViaUi(page: Page): Promise<string> {
  await page.goto("/");
  const firstFlow = page.getByRole("button", { name: "Create first flow" });
  const newFlow = page.getByRole("button", { name: "New Flow", exact: true });
  await expect(firstFlow.or(newFlow)).toBeVisible();
  if (await firstFlow.isVisible()) await firstFlow.click();
  else await newFlow.click();
  await page.waitForURL(/\/flow\/[0-9a-f-]{36}/);
  await expect(page.getByRole("application", { name: "Flow canvas" })).toBeVisible();
  return page.url().match(/\/flow\/([0-9a-f-]{36})/)![1];
}

/** Opens the Components panel (collapsed on a blank flow) and adds a component via its hover "+" button. */
export async function addComponent(page: Page, search: string, itemTestId: string, addButtonTestId: string) {
  const searchBox = page.getByTestId("sidebar-search-input");
  if (!(await searchBox.isVisible())) {
    // A blank flow shows a welcome overlay with the panel collapsed; the
    // "Components" rail button opens it.
    await page.getByRole("button", { name: "Components", exact: true }).first().click();
  }
  await expect(searchBox).toBeVisible();
  await searchBox.fill(search);
  await page.getByTestId(itemTestId).hover();
  await page.getByTestId(addButtonTestId).click();
}
