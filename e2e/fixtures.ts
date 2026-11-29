import { APIRequestContext, test as base } from "@playwright/test";
import { adminClient, createActiveUser, TestUser } from "./utils/api";
import { Db } from "./utils/db";

type WorkerFixtures = {
  db: Db;
  admin: APIRequestContext;
};

type TestFixtures = {
  /** A freshly registered and admin-approved user, unique to the test. */
  user: TestUser;
  /** Records the bug id a test is guarding, shown in the HTML report. */
  bug: (id: string, title: string) => void;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  db: [
    async ({}, use) => {
      const db = new Db();
      await use(db);
      await db.close();
    },
    { scope: "worker" },
  ],
  admin: [
    async ({}, use) => {
      const client = await adminClient();
      await use(client);
      await client.dispose();
    },
    { scope: "worker" },
  ],
  user: async ({ admin }, use) => {
    await use(await createActiveUser(admin));
  },
  bug: async ({}, use, testInfo) => {
    await use((id, title) => testInfo.annotations.push({ type: "bug", description: `${id}: ${title}` }));
  },
});

export { expect } from "@playwright/test";
