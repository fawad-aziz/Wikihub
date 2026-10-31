import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// E2E for M12 (create and edit UI). Runs against the scratch copy of the
// sample wiki (.wikihub-dev/sample-wiki) that src/lib/store.ts seeds. The dev
// server runs with WIKIHUB_DEV_ROLE=admin (playwright.config.ts), so the
// signed-in user is the dev-bypass user and commits are authored "Dev admin".

const specDir = dirname(fileURLToPath(import.meta.url));
const repoDir = resolve(specDir, "..", "..", "..", ".wikihub-dev", "sample-wiki");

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

async function createPage(page: import("@playwright/test").Page, title: string, content: string) {
  await page.goto("/wiki/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Markdown source").fill(content);
  await page.getByRole("button", { name: "Create page" }).click();
  await page.waitForURL("**/wiki/" + title.replace(/ /g, "%20"));
}

test("creates a page, edits it, and sees the change after reload", async ({ page }) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  await createPage(page, "M12 E2E Page", "# M12 E2E Page\n\nFirst version.");
  await expect(page.getByRole("heading", { name: "M12 E2E Page" })).toBeVisible();

  await page.goto("/wiki/M12%20E2E%20Page/edit");
  await page.getByLabel("Markdown source").fill("# M12 E2E Page\n\nSecond version.");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL("**/wiki/M12%20E2E%20Page");
  await expect(page.getByText("Second version.")).toBeVisible();

  const authors = git(["log", "--format=%an"]).split("\n");
  expect(authors.filter((author) => author === "Dev admin")).toHaveLength(2);
});

test("a second session saving with a stale SHA sees the conflict screen and loses nothing", async ({
  browser,
  page,
}) => {
  await page.goto("/wiki/Home");
  resetToSeed();

  await createPage(page, "M12 Conflict Page", "# M12 Conflict Page\n\nBaseline.");
  const editUrl = "/wiki/M12%20Conflict%20Page/edit";

  // Two sessions load the same (fresh) sha.
  await page.goto(editUrl);
  const second = await browser.newContext();
  const secondPage = await second.newPage();
  await secondPage.goto(editUrl);

  // Session two saves first.
  await secondPage
    .getByLabel("Markdown source")
    .fill("# M12 Conflict Page\n\nSaved by session two.");
  await secondPage.getByRole("button", { name: "Save" }).click();
  await secondPage.waitForURL("**/wiki/M12%20Conflict%20Page");
  await second.close();

  // Session one still holds the pre-save sha; its save must conflict.
  await page.getByLabel("Markdown source").fill("# M12 Conflict Page\n\nSaved by session one.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/newer version/i)).toBeVisible();
  await expect(page.getByText("Saved by session two.")).toBeVisible();
  await expect(page.getByLabel("Markdown source")).toHaveValue(
    "# M12 Conflict Page\n\nSaved by session one.",
  );
});
