import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "../tests/browser",
  // Tests run side by side, and CI splits them over several machines: a test keeps to its own
  // browser context and changes nothing on the server they share.
  fullyParallel: true,
  // Each worker's browser keeps more than one core busy.
  workers: ci ? 3 : "25%",
  timeout: 30_000,
  expect: { timeout: 7_000 },
  retries: ci ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5171",
    // CI keeps no traces, so it does not spend time recording them.
    trace: ci ? "off" : "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "bun scripts/serve-test-site.ts",
    cwd: "..",
    url: "http://127.0.0.1:5171/Tools/",
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
