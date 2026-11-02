import { defineConfig } from "vitest/config";

// The suite is developed and verified on Node 22 (see .nvmrc). Newer
// runtimes expose native Web Storage globals (localStorage) that shadow
// the jsdom ones and break the component tests, so fail fast on those.
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor > 22) {
  throw new Error(
    `Wikihub web tests require Node 22 (see .nvmrc); running on Node ${process.version}. ` +
      "Newer runtimes expose native Web Storage globals that break the jsdom test environment.",
  );
}

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    testTimeout: 20000,
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
});
