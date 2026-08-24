import { expect, test } from "@playwright/test";

test("public duels page exposes the complete anonymous setup", async ({ page }) => {
  await page.goto("/duels");
  await expect(page.getByRole("heading", { name: "Settle it with a duel." })).toBeVisible();
  await expect(page.getByLabel("Your name")).toBeVisible();
  await expect(page.getByLabel("Challenged player")).toBeVisible();
  await expect(page.getByLabel("Matches")).toHaveValue("3");
  await expect(page.getByText("Each player brings 3 decks.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Create duel/ })).toBeVisible();
});

test("anonymous players can create a duel from the form", async ({ page }) => {
  const suffix = Date.now().toString();
  await page.goto("/duels");
  await page.getByLabel("Your name").fill(`Browser Challenger ${suffix}`);
  await page.getByLabel("Challenged player").fill(`Browser Challenged ${suffix}`);
  await page.getByRole("button", { name: "Create duel" }).click();

  await expect(page).toHaveURL(/\/duels\/[A-Za-z0-9_-]+#token=/);
  await expect(page.getByRole("heading", { name: `Browser Challenger ${suffix}`, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: `Browser Challenged ${suffix}`, exact: true })).toBeVisible();
});

test("duels layout does not create horizontal page scrolling", async ({ page }) => {
  await page.goto("/duels");
  const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, content: document.documentElement.scrollWidth }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});
