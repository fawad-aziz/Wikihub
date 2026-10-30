import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// M23: accessibility pass (NF-09, WCAG 2.1 AA). Axe must report no serious or
// critical violations on the main screens, and every main screen must be
// operable with the keyboard alone (tab order, Enter to activate, Escape to
// dismiss dialogs, visible focus).

const SCREENS: Array<{ name: string; path: string }> = [
  { name: "home", path: "/" },
  { name: "page view", path: "/wiki/Setup%20Guide" },
  { name: "edit view", path: "/wiki/Setup%20Guide/edit" },
  { name: "history view", path: "/wiki/Setup%20Guide/history" },
  { name: "new page", path: "/wiki/new" },
  { name: "not found", path: "/wiki/Setup-Guidx" },
];

function seriousOrCritical(violations: Array<{ impact?: string | null }>): unknown[] {
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical");
}

async function expectCleanA11y(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const bad = seriousOrCritical(results.violations);
  expect(bad, `${label}: ${JSON.stringify(bad, null, 2)}`).toEqual([]);
}

for (const screen of SCREENS) {
  test(`axe: no serious or critical violations on ${screen.name}`, async ({ page }) => {
    await page.goto(screen.path);
    await expect(page.locator("body")).not.toBeEmpty();
    await expectCleanA11y(page, screen.name);
  });
}

test("axe: no serious or critical violations with search results open", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Search the wiki").fill("pipeline");
  await page.getByLabel("Search the wiki").press("Enter");
  await expect(page.getByRole("search").getByRole("link", { name: "CI - Pipeline" })).toBeVisible();
  await expectCleanA11y(page, "search results");
});

/** Accessible text of the focused element (run in the page context). */
function activeText(): string | null {
  const el = document.activeElement;
  if (el === null) return null;
  return el.textContent ?? el.getAttribute("aria-label");
}

/** Presses Tab until the focused element matches the predicate (with a bound). */
async function tabTo(page: Page, matches: () => Promise<boolean>, maxStops = 60): Promise<void> {
  for (let i = 0; i < maxStops; i += 1) {
    if (await matches()) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("tabbing did not reach the expected control");
}

/** Accessible label (aria-label) of the focused element (page context). */
function activeLabel(): string | null {
  return document.activeElement === null ? null : document.activeElement.getAttribute("aria-label");
}
const labelIs =
  (expected: string) =>
  (page: Page): (() => Promise<boolean>) =>
  async () =>
    (await page.evaluate(activeLabel)) === expected;

const textIs =
  (expected: string) =>
  (page: Page): (() => Promise<boolean>) =>
  async () =>
    (await page.evaluate(activeText)) === expected;

test("keyboard only: tab from home reaches the sidebar, enter follows the link", async ({
  page,
}) => {
  await page.goto("/");
  await tabTo(page, textIs("Setup Guide")(page));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/wiki\/Setup%20Guide$/);
});

test("keyboard only: tab reaches the page toolbar and opens the move dialog", async ({ page }) => {
  await page.goto("/wiki/Setup%20Guide");
  await tabTo(page, textIs("Move")(page));
  await page.keyboard.press("Enter");
  const dialog = page.getByLabel("Move page");
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
});

test("keyboard only: escape dismisses the move dialog", async ({ page }) => {
  await page.goto("/wiki/Setup%20Guide");
  await tabTo(page, textIs("Move")(page));
  await page.keyboard.press("Enter");
  const dialog = page.getByLabel("Move page");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("keyboard only: the editor's textarea and save button are reachable", async ({ page }) => {
  await page.goto("/wiki/Setup%20Guide/edit");
  await tabTo(page, labelIs("Markdown source")(page));
  await page.keyboard.type(" keyboard");
  await tabTo(page, textIs("Save")(page));
  await expect(page.getByRole("button", { name: "Save" })).toBeFocused();
});
