import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// E2E for M29 (impact check in the editor). Runs against the scratch copy of
// the sample wiki (.wikihub-dev/sample-wiki) that src/lib/store.ts seeds. The
// dev server runs with WIKIHUB_DEV_ROLE=admin outside production, so the
// default impact mode is "on" and feedback lands in .wikihub-dev/impact/.

const specDir = dirname(fileURLToPath(import.meta.url));
const repoDir = resolve(specDir, "..", "..", "..", ".wikihub-dev", "sample-wiki");
const feedbackFile = resolve(specDir, "..", "..", "..", ".wikihub-dev", "impact", "feedback.jsonl");

const PERF_BASELINE = [
  "# Perf Baseline",
  "",
  "## Load",
  "",
  "Deploys are gated on `ci.load.rps`; the baseline is 200.",
  "",
].join("\n");

function git(args: string[]): string {
  return execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" });
}

/** Resets the scratch wiki to the seeded sample so the spec is hermetic. */
function resetToSeed(): void {
  const seed = git(["log", "--format=%H", "--grep=dev: seed sample wiki"]).trim().split("\n")[0]!;
  git(["reset", "--hard", seed]);
}

test("editor impact check shows the planted page and records feedback", async ({ page }) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  // Plant a page that shares the config key the edit will introduce.
  writeFileSync(resolve(repoDir, "Perf-Baseline.md"), PERF_BASELINE, "utf8");
  git(["add", "-A"]);
  git([
    "-c",
    "user.name=E2E",
    "-c",
    "user.email=e2e@wikihub.local",
    "commit",
    "-m",
    "dev: plant perf baseline",
  ]);

  await page.goto("/wiki/CI%20-%20Pipeline/edit");
  const source = page.getByLabel("Markdown source");
  const original = await source.inputValue();
  await source.fill(
    `${original}\n## Load Baseline\n\nThe pipeline gates deploys on \`ci.load.rps\`.\n`,
  );

  await page.getByRole("button", { name: "Check impact" }).click();
  const panel = page.locator("section.wikihub-impact");
  await expect(panel.getByRole("link", { name: "Perf Baseline" })).toBeVisible();
  await expect(panel.getByText("ci.load.rps").first()).toBeVisible();

  const perfItem = page.locator("li.wikihub-impact-item", { hasText: "Perf Baseline" });
  await perfItem.getByRole("button", { name: "Useful", exact: true }).click();
  await expect(perfItem.getByText("Thanks - marked useful")).toBeVisible();

  const lines = readFileSync(feedbackFile, "utf8").trim().split("\n");
  const last = JSON.parse(lines[lines.length - 1]!) as { candidate: string; useful: boolean };
  expect(last.candidate).toBe("Perf-Baseline.md");
  expect(last.useful).toBe(true);
});

test.afterAll(() => {
  resetToSeed();
});
