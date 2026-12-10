import { expect, test } from "./fixtures";

for (const path of ["/", "/login", "/register", "/forgot-password"]) {
  test(`layout on ${path}: header, main, footer, no horizontal scroll`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("main")).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("protected pages redirect to login", async ({ page }) => {
  await page.goto("/library");
  await expect(page).toHaveURL(/\/login\?next=%2Flibrary$/);
});

test("OAuth buttons are offered on the login page", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByTestId("oauth-42")).toBeVisible();
  await expect(page.getByTestId("oauth-github")).toBeVisible();
});
