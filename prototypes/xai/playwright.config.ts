import { defineConfig, devices } from "@playwright/test";

const previewPort = 4325;
const previewURL = `http://127.0.0.1:${previewPort}`;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  reporter: "list",
  outputDir: "./test-results",
  use: {
    baseURL: previewURL,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: `npx astro build && ASTRO_PREVIEW_BACKGROUND=0 npx astro preview --host 127.0.0.1 --port ${previewPort} --strictPort`,
    url: previewURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
