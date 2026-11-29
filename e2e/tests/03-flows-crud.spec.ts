import { expect, test } from "../fixtures";
import { authedClient, createFlow, getToken, uniqueName } from "../utils/api";
import { addComponent, apiLoginIntoBrowser, createBlankFlowViaUi } from "../utils/ui";

/** Adding / editing / deleting records (flows & projects) with DB verification. */
test.describe("Flows & projects CRUD", () => {
  test.beforeEach(async ({ page, user }) => {
    await apiLoginIntoBrowser(page, user.username, user.password);
  });

  test("TC-FLOW-01 create a blank flow from the UI persists a flow row", async ({ page, db, user }) => {
    const before = await db.flowsByUser(user.id);
    const flowId = await createBlankFlowViaUi(page);

    const row = await db.flowById(flowId);
    expect(row, "flow persisted").toBeDefined();
    expect(row!.user_id).toBe(user.id);
    expect((await db.flowsByUser(user.id)).length).toBe(before.length + 1);
    await expect(page.getByRole("button", { name: new RegExp(`Edit flow details.*${row!.name}`) })).toBeVisible();
  });

  test("TC-FLOW-02 adding a component on the canvas is saved to flow.data", async ({ page, db }) => {
    const flowId = await createBlankFlowViaUi(page);
    await addComponent(page, "chat input", "input_outputChat Input", "add-component-button-chat-input");
    await expect(page.locator(".react-flow__node")).toHaveCount(1);

    await expect
      .poll(async () => ((await db.flowById(flowId))!.data?.nodes ?? []).length, {
        message: "node autosaved to DB",
        timeout: 20_000,
      })
      .toBe(1);
    const node = (await db.flowById(flowId))!.data.nodes[0];
    expect(node.data.type).toBe("ChatInput");
  });

  test("TC-FLOW-03 rename flow and edit description via Flow Details", async ({ page, db, user }) => {
    const token = await getToken(user.username, user.password);
    const api = await authedClient(token);
    const flow = await createFlow(api, uniqueName("orig"));
    const newName = uniqueName("renamed");

    await page.goto("/flows");
    await page.getByRole("button", { name: `More options for ${flow.name}` }).click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog", { name: "Flow Details" });
    await dialog.getByRole("textbox", { name: "Flow name" }).fill(newName);
    await dialog.getByRole("textbox", { name: "Flow description" }).fill("Updated by E2E test");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole("button", { name: `Open flow ${newName}` })).toBeVisible();
    const row = await db.flowById(flow.id);
    expect(row!.name).toBe(newName);
    expect(row!.description).toBe("Updated by E2E test");
    await api.dispose();
  });

  test("TC-FLOW-04 duplicate a flow creates a second DB row", async ({ page, db, user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    const flow = await createFlow(api, uniqueName("dup"));
    await page.goto("/flows");
    await page.getByRole("button", { name: `More options for ${flow.name}` }).click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();

    await expect
      .poll(async () => (await db.flowsByUser(user.id)).filter((f) => f.name.startsWith(flow.name)).length)
      .toBe(2);
    await expect(page.getByRole("button", { name: new RegExp(`^Open flow ${flow.name} \\(1\\)`) })).toBeVisible();
    await api.dispose();
  });

  test("TC-FLOW-05 delete a flow removes the DB row", async ({ page, db, user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    const keep = await createFlow(api, uniqueName("keep"));
    const doomed = await createFlow(api, uniqueName("doomed"));
    await page.goto("/flows");
    await page.getByRole("button", { name: `More options for ${doomed.name}` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /delete/i }).click();

    await expect(page.getByRole("button", { name: `Open flow ${doomed.name}` })).toBeHidden();
    await expect.poll(async () => await db.flowById(doomed.id)).toBeUndefined();
    expect(await db.flowById(keep.id), "other flows untouched").toBeDefined();
    await api.dispose();
  });

  test("TC-FLOW-06 search filters the flow list", async ({ page, user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    const alpha = await createFlow(api, uniqueName("alpha"));
    const beta = await createFlow(api, uniqueName("beta"));
    await page.goto("/flows");
    await page.getByRole("textbox", { name: "Search flows..." }).fill(alpha.name);
    await expect(page.getByRole("button", { name: `Open flow ${alpha.name}` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Open flow ${beta.name}` })).toBeHidden();
    await api.dispose();
  });

  test("TC-PROJ-01 create and rename a project (folder)", async ({ page, db, user }) => {
    const api = await authedClient(await getToken(user.username, user.password));
    await createFlow(api, uniqueName("seed")); // home page shows the Projects sidebar once a flow exists
    await page.goto("/flows");
    const before = await db.foldersByUser(user.id);

    await page.getByRole("button", { name: "Create new project" }).click();
    await expect.poll(async () => (await db.foldersByUser(user.id)).length).toBe(before.length + 1);
    const created = (await db.foldersByUser(user.id)).find((f) => !before.some((b) => b.id === f.id))!;

    const newName = uniqueName("proj");
    await page.getByRole("button", { name: `Options for ${created.name}` }).click();
    await page.getByRole("menuitem", { name: /rename/i }).click();
    const input = page.getByRole("complementary", { name: "Projects" }).getByRole("textbox");
    await input.fill(newName);
    await input.press("Enter");

    await expect(page.getByRole("button", { name: newName, exact: true })).toBeVisible();
    await expect.poll(async () => (await db.foldersByUser(user.id)).find((f) => f.id === created.id)?.name).toBe(newName);
    await api.dispose();
  });
});
