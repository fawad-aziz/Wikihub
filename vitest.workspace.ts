import { defineWorkspace } from "vitest/config";

export default defineWorkspace([
  "packages/core",
  "packages/storage",
  "packages/markdown",
  "packages/cli",
  "packages/impact",
  "apps/web",
]);
