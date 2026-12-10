import { defineConfig, devices } from "@playwright/test";

// Runs against the real stack (`make up`), in the official Playwright image (see Makefile: test-e2e).
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: process.env.HT_BASE_URL ?? "http://localhost:3000", trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /layout\.spec/ },
  ],
});
