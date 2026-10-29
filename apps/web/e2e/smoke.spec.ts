import { expect, test } from "@playwright/test";

// M9 smoke: open home, follow the sidebar into a nested page, verify content.
test("browses the sample wiki from home to a nested page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/wiki\/Home$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome to the Sample Wiki");
  await expect(page.getByRole("table")).toBeVisible();

  const sidebar = page.getByRole("navigation", { name: "Wiki pages" });
  await sidebar.getByRole("link", { name: "Setup Guide" }).click();
  await expect(page).toHaveURL(/\/wiki\/Setup%20Guide$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Setup Guide");

  await sidebar.getByRole("link", { name: "Windows" }).click();
  await expect(page).toHaveURL(/\/wiki\/Setup%20Guide\/Windows$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Windows Setup");
  await expect(page.locator("img[alt='Setup flow']")).toHaveAttribute(
    "src",
    "/attachments/flow.png",
  );
  await expect(page.locator("img[alt='Setup flow']")).toHaveAttribute("width", "480");
});

test("unknown paths show a 404 with suggestions", async ({ page }) => {
  const response = await page.goto("/wiki/Setup%20Guid");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  await expect(page.getByRole("link", { name: "Setup Guide" })).toBeVisible();
});
