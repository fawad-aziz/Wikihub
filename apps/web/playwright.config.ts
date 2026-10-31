import { defineConfig } from "@playwright/test";

// E2E runs against a dev server backed by the scratch copy of the sample wiki
// created by src/lib/store.ts (.wikihub-dev/sample-wiki). WIKIHUB_DEV_ROLE lets
// the dev-bypass user through the M11 auth gate, so the specs can sign in
// without Entra (refused automatically in production builds).
export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  // Both write-heavy spec files mutate the same scratch repo
  // (.wikihub-dev/sample-wiki), so files must run in a single worker.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
  },
  webServer: {
    command: "pnpm exec next dev -p 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      WIKIHUB_DEV_ROLE: "admin",
      WIKIHUB_AUTHOR_NAME: "Wikihub E2E",
      WIKIHUB_AUTHOR_EMAIL: "e2e@wikihub.local",
    },
  },
});
