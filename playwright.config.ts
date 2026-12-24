import { defineConfig, devices } from "@playwright/test";
import { PORT } from "./e2e/ports";

const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 15_000,
  reporter: [
    ["dot"],
    ["html", { open: "never" }],
    ["json", { outputFile: "test-results/results.json" }],
    ...(process.env.GITHUB_ACTIONS ? ([["github"]] as const) : []),
  ],
  outputDir: "test-results",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // These interactions (masonry fade-in, theme toggle, back-to-top scroll)
    // all honor prefers-reduced-motion; forcing it keeps assertions from
    // racing an in-flight CSS transition/animation.
    reducedMotion: "reduce",
  },
  // A single Chromium project: this is a content blog with a handful of
  // small vanilla-JS behaviors, not an app — one engine is enough signal
  // without adding a cross-browser matrix's runtime/flake surface.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  globalSetup: "./e2e/global-setup.ts",
});
