import { defineConfig, devices } from "@playwright/test";
import * as dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, ".env") });

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:7860";

/**
 * CSE731 E2E suite for Langflow.
 *
 * Browsers: Chromium and Firefox run by default. WebKit needs extra OS
 * libraries (`sudo npx playwright install-deps webkit`), so it is opt-in with
 * INCLUDE_WEBKIT=1.
 */
const browsers = [
  { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ...(process.env.INCLUDE_WEBKIT
    ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }]
    : []),
];

export default defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: process.env.WORKERS ? Number(process.env.WORKERS) : 2,
  retries: 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "reports/html", open: "never" }],
    ["json", { outputFile: "reports/results.json" }],
    ["junit", { outputFile: "reports/junit.xml" }],
  ],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: browsers,
  // Starts Langflow automatically if it is not already running.
  webServer: {
    command: "../app/start-langflow.sh",
    url: `${BASE_URL}/health_check`,
    reuseExistingServer: true,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
