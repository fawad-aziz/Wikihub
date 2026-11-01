import { expect, test } from "@playwright/test";

// The sidebar toggle collapses the page navigation, and the choice persists
// across reloads (localStorage).
test("hides the sidebar, remembers the choice, and restores it", async ({ page }) => {
  await page.goto("/");
  const sidebar = page.getByRole("navigation", { name: "Wiki pages" });
  await expect(sidebar).toBeVisible();

  await page.getByRole("button", { name: "Hide page navigation" }).click();
  await expect(sidebar).toBeHidden();
  await expect(page.getByRole("button", { name: "Show page navigation" })).toBeVisible();

  await page.reload();
  await expect(sidebar).toBeHidden();

  await page.getByRole("button", { name: "Show page navigation" }).click();
  await expect(sidebar).toBeVisible();
});
