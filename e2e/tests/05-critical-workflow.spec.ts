import { expect, test } from "../fixtures";
import { activateUser, uniqueName } from "../utils/api";
import { addComponent, createBlankFlowViaUi, logout, signUpPage, uiLogin } from "../utils/ui";

/**
 * The single most important user journey, end to end, with DB checks after
 * every state-changing step:
 *   register -> admin approval -> login -> build a flow -> run it in the
 *   Playground -> messages persisted -> rename -> logout.
 * Chat Input -> Chat Output is used so no external LLM / API key is needed.
 */
test("TC-E2E-01 register, build, run and persist a chat flow", async ({ page, db, admin }) => {
  test.slow();
  const username = uniqueName("e2e");
  const password = "E2e@Pass123";

  await test.step("register through the Sign Up page", async () => {
    await signUpPage.open(page);
    await signUpPage.fill(page, username, password);
    await signUpPage.submit(page).click();
    await expect(page).toHaveURL(/\/login$/);
    expect((await db.userByName(username))!.is_active).toBe(false);
  });

  const userId = (await db.userByName(username))!.id;

  await test.step("administrator approves the account", async () => {
    await activateUser(admin, userId);
  });

  await test.step("login through the UI", async () => {
    await uiLogin(page, username, password);
    expect((await db.userByName(username))!.last_login_at).not.toBeNull();
  });

  const flowId = await test.step("create a blank flow", async () => {
    const id = await createBlankFlowViaUi(page);
    expect((await db.flowById(id))!.user_id).toBe(userId);
    return id;
  });

  await test.step("add Chat Input and Chat Output and connect them", async () => {
    await addComponent(page, "chat input", "input_outputChat Input", "add-component-button-chat-input");
    await addComponent(page, "chat output", "input_outputChat Output", "add-component-button-chat-output");
    await expect(page.locator(".react-flow__node")).toHaveCount(2);

    // New nodes are dropped at the same spot; drag Chat Output away so both handles are reachable.
    const output = page.locator(".react-flow__node").filter({ hasText: "Chat Output" });
    const box = (await output.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 250, { steps: 10 });
    await page.mouse.up();

    await page.getByTestId("handle-chatinput-noshownode-chat message-source").click();
    await page.getByTestId("handle-chatoutput-noshownode-inputs-target").click();
    await expect(page.locator(".react-flow__edge")).toHaveCount(1);

    await expect
      .poll(async () => (await db.flowById(flowId))!.data?.edges?.length ?? 0, { timeout: 20_000 })
      .toBe(1);
  });

  const message = `hello from e2e ${Date.now()}`;
  await test.step("run the flow in the Playground", async () => {
    await page.getByRole("button", { name: "Playground", exact: true }).click();
    const input = page.getByTestId("input-chat-playground");
    await expect(input).toBeVisible();
    await input.fill(message);
    await page.getByTestId("button-send").click();
    await expect(page.getByTestId(`chat-message-User-${message}`)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId(`chat-message-AI-${message}`)).toBeVisible({ timeout: 60_000 });
  });

  await test.step("both chat messages are persisted", async () => {
    await expect
      .poll(async () => (await db.messagesForFlow(flowId)).map((m) => `${m.sender}:${m.text}`), { timeout: 20_000 })
      .toEqual(expect.arrayContaining([`User:${message}`, `Machine:${message}`]));
  });

  await test.step("rename the flow from the canvas header", async () => {
    await page.keyboard.press("Escape");
    await page.goto(`/flows`);
    const flowName = (await db.flowById(flowId))!.name;
    const newName = uniqueName("echo-bot");
    await page.getByRole("button", { name: `More options for ${flowName}` }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog", { name: "Flow Details" });
    await dialog.getByRole("textbox", { name: "Flow name" }).fill(newName);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect.poll(async () => (await db.flowById(flowId))!.name).toBe(newName);
  });

  await test.step("logout", async () => {
    await logout(page);
    await page.goto(`/flow/${flowId}`);
    await expect(page).toHaveURL(/\/login/);
  });
});
