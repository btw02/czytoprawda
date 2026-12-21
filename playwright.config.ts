import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running instance that uses the synthetic test provider
 * (RESEARCH_PROVIDER=fixture). See README "Tests". The global setup RESETS the database named in
 * E2E_DATABASE_URL, so it refuses anything that is not a local test database.
 */
export default defineConfig({
  testDir: "tests/e2e",
  outputDir: process.env.PW_OUTPUT_DIR ?? "test-results",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    locale: "pl-PL",
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
  ],
});
