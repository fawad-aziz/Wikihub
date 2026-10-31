import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// E2E for M13 (move, delete, reorder). Runs against the scratch copy of the
// sample wiki (.wikihub-dev/sample-wiki) that src/lib/store.ts seeds. The dev
// server runs with WIKIHUB_DEV_ROLE=admin (playwright.config.ts), so the
// signed-in user is the dev-bypass user "Dev admin".

const specDir = dirname(fileURLToPath(import.meta.url));
const repoDir = resolve(specDir, "..", "..", "..", ".wikihub-dev", "sample-wiki");
const tsxCli = resolve(
  specDir,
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
const cliBin = resolve(specDir, "..", "..", "..", "packages", "cli", "bin", "wikihub.ts");

function git(args: string[]): string {
  return execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" });
}

/** Resets the scratch wiki to the seeded sample so the specs are hermetic. */
function resetToSeed(): void {
  const seed = git(["log", "--format=%H", "--grep=dev: seed sample wiki"]).trim().split("\n")[0]!;
  git(["reset", "--hard", seed]);
}

/** Leaves the scratch wiki seeded for the next spec file. */
test.afterAll(() => {
  resetToSeed();
});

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
  await page.waitForURL("**/wiki/Getting%20Started");
  await expect(page.getByRole("heading", { name: "Setup Guide" })).toBeVisible();

  // The rewritten link on Home lands on the renamed page.
  await page.goto("/wiki/Home");
  await page.getByRole("link", { name: "Setup Guide" }).first().click();
  await page.waitForURL("**/wiki/Getting%20Started");

  // The rewritten link on a nested page resolves too.
  await page.goto("/wiki/Team-Handbook/Onboarding");
  await page.getByRole("link", { name: "Setup Guide" }).click();
  await page.waitForURL("**/wiki/Getting%20Started");

  // Child pages moved with the parent.
  await page.goto("/wiki/Getting-Started/Windows");
  await expect(page.getByRole("heading", { name: "Windows Setup" })).toBeVisible();

  expect(lintOk()).toBe(true);
});

test("drag-and-drop reorder commits only the .order file", async ({ page }) => {
  // Reset before the first load: the sidebar tree must come from the seed
  // commit, not from whatever the previous test left in the repo.
  resetToSeed();
  await page.goto("/wiki/Home");

  // HTML5 drag-and-drop is driven with real DragEvents (Playwright's mouse
  // dragTo does not fire HTML5 DnD handlers).
  await page.evaluate(() => {
    const row = document.querySelector('a[href="/wiki/Home"]')!.closest(".wikihub-tree-row")!;
    row.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }),
    );
  });
  // A real drag outlasts a React re-render, so let the drag-start state land
  // before the drop: the drop handler reads it from the latest render.
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    const target = document.querySelector('a[href="/wiki/FAQ"]')!.closest(".wikihub-tree-row")!;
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
  // Scope to the dialog: the same titles also occur as sidebar links.
  // Playwright 1.64 does not match listitem names from content, so assert
  // on the list text rather than the listitem role.
  const dialog = page.getByRole("dialog", { name: "Delete page" });
  await expect(dialog.getByText("Windows", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Linux", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Tools", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Delete page" }).click();
  // Deleting a root page sends the browser to "/", which redirects to the
  // first ordered page (Home in the seeded wiki).
  await page.waitForURL("**/wiki/Home");

  await page.goto("/wiki/Setup-Guide");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
