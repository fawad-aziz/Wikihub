import { defineConfig } from "@playwright/test";

// E2E runs against a dev server backed by the scratch copy of the sample wiki
// created by src/lib/store.ts (.wikihub-dev/sample-wiki).
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  use: {
    baseURL: "http://127.0.0.1:3100",
  },
  webServer: {
    command: "pnpm exec next dev -p 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      WIKIHUB_DEV_USER: "e2e-admin",
      WIKIHUB_AUTHOR_NAME: "Wikihub E2E",
      WIKIHUB_AUTHOR_EMAIL: "e2e@wikihub.local",
    },
  },
});
