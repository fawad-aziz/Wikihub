import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

// E2E for M13 (move, delete, reorder). Runs against the scratch copy of the
// sample wiki (.wikihub-dev/sample-wiki) that src/lib/store.ts seeds. The dev
// server runs with WIKIHUB_DEV_ROLE=admin (playwright.config.ts), so the
// signed-in user is the dev-bypass user "Dev admin".

const repoDir = resolve(__dirname, "..", "..", ".wikihub-dev", "sample-wiki");
const tsxCli = resolve(
  __dirname,
  "..",
  "..",
  "..",
  "packages",
  "cli",
  "node_modules",
  "tsx",
  "dist",
  "cli.mjs",
);
const cliBin = resolve(__dirname, "..", "..", "..", "packages", "cli", "bin", "wikihub.ts");

function git(args: string[]): string {
  return execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" });
}

/** Resets the scratch wiki to the seeded sample so the specs are hermetic. */
function resetToSeed(): void {
  const seed = git(["log", "--format=%H", "--grep=dev: seed sample wiki"]).trim().split("\n")[0]!;
  git(["reset", "--hard", seed]);
}

/** Runs `wikihub lint` against the scratch wiki; true when the exit code is 0. */
function lintOk(): boolean {
  try {
    execFileSync(process.execPath, [tsxCli, cliBin, "lint"], {
      encoding: "utf8",
      env: { ...process.env, WIKIHUB_REPO: repoDir },
      stdio: "pipe",
    });
    return true;
  } catch (err) {
    return (err as { status?: number }).status === 0;
  }
}

test("renaming a page rewrites inbound links, which still resolve", async ({ page }) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  await page.goto("/wiki/Setup-Guide");
  await page.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText(/pages? with inbound links will be updated/)).toBeVisible();
  await page.getByLabel("New title").fill("Getting Started");
  await page.getByRole("button", { name: "Move page" }).click();
  await page.waitForURL("**/wiki/Getting-Started");
  await expect(page.getByRole("heading", { name: "Setup Guide" })).toBeVisible();

  // The rewritten link on Home lands on the renamed page.
  await page.goto("/wiki/Home");
  await page.getByRole("link", { name: "Setup Guide" }).first().click();
  await page.waitForURL("**/wiki/Getting-Started");

  // The rewritten link on a nested page resolves too.
  await page.goto("/wiki/Team-Handbook/Onboarding");
  await page.getByRole("link", { name: "Setup Guide" }).click();
  await page.waitForURL("**/wiki/Getting-Started");

  // Child pages moved with the parent.
  await page.goto("/wiki/Getting-Started/Windows");
  await expect(page.getByRole("heading", { name: "Windows Setup" })).toBeVisible();

  expect(lintOk()).toBe(true);
});

test("drag-and-drop reorder commits only the .order file", async ({ page }) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  // HTML5 drag-and-drop is driven with real DragEvents (Playwright's mouse
  // dragTo does not fire HTML5 DnD handlers).
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    const rowOf = (href: string) =>
      document.querySelector(`a[href="${href}"]`)!.closest(".wikihub-tree-row")!;
    const source = rowOf("/wiki/Home");
    const target = rowOf("/wiki/FAQ");
    source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
    target.dispatchEvent(new DragEvent("dragover", { bubbles: true, dataTransfer }));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
  });

  await expect
    .poll(() => git(["rev-list", "--count", "HEAD"]).trim(), { timeout: 15000 })
    .toBe("2");
  const changed = git(["show", "--name-only", "--format=", "HEAD"])
    .trim()
    .split("\n")
    .filter((line) => line !== "");
  expect(changed).toEqual([".order"]);
  const order = git(["show", "HEAD:.order"]).trim().split("\n");
  expect(order).toEqual([
    "Setup-Guide",
    "CI-%2D-Pipeline",
    "Team-Handbook",
    "Release-Notes",
    "Architecture-Overview",
    "QA-Checklist",
    "Home",
    "FAQ",
    "Tips-%26-Tricks",
  ]);
  expect(lintOk()).toBe(true);
});

test("deleting a page lists its sub-pages and removes them", async ({ page }) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  await page.goto("/wiki/Setup-Guide");
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Windows", { exact: true })).toBeVisible();
  await expect(page.getByText("Linux", { exact: true })).toBeVisible();
  await expect(page.getByText("Tools", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete page" }).click();
  await page.waitForURL("**/wiki/");

  await page.goto("/wiki/Setup-Guide");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
