import { defineConfig, devices } from "@playwright/test";

/**
 * E2E config for the color chart detector.
 *
 * Tests exercise in-browser inference. Timeouts should allow for model downloads.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  // line prints each test as it starts/finishes
  reporter: "line",
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    // Fast structural checks — run headless.
    {
      name: "ui",
      testMatch: /ui\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    // Detection runs in-browser ML and the stripped headless-shell was
    // choking on WASM/WebGPU init, so run headed.
    {
      name: "detection",
      testMatch: /detection\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], headless: false },
    },
    {
      name: "validator",
      testMatch: /iiif-validator\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
