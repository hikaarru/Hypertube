import { expect, register, test } from "./fixtures";

test("register, browse the library with infinite scroll, search, comment, logout", async ({ page }) => {
  const { username, password } = await register(page);
  const cards = page.getByTestId("movie-card");
  await expect(cards.first()).toBeVisible();
  const first = await cards.count();
  expect(first).toBeGreaterThanOrEqual(12);
  // Each thumbnail has a name, a year and a cover.
  await expect(cards.first().locator("img")).toHaveAttribute("src", /.+/);
  // Infinite scroll: no pagination link, more cards after scrolling.
  await expect(page.locator('a[rel="next"], nav[aria-label*="agination"]')).toHaveCount(0);
  await cards.last().scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 4000);
  await expect.poll(() => cards.count()).toBeGreaterThan(first);

  // Search (sorted by name).
  await page.getByTestId("search").fill("chaplin");
  await expect.poll(async () => (await cards.allInnerTexts()).every((t) => /chaplin/i.test(t))).toBe(true);
  const titles = (await cards.locator(".title").allInnerTexts()).map((t) => t.toLowerCase());
  expect(titles.length).toBeGreaterThan(0);
  expect(titles).toEqual([...titles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

  // Details page + comment (rendered as text, never as HTML).
  await cards.first().click();
  await expect(page).toHaveURL(/\/movies\/[0-9a-f-]{36}$/);
  await expect(page.locator("h1")).toBeVisible();
  const xss = `<img src=x onerror="window.__pwned=1"> nice ${Date.now()}`;
  await page.getByTestId("comment-input").fill(xss);
  await page.locator('section[aria-labelledby="comments-title"] button[type="submit"]').click();
  await expect(page.getByTestId("comment").filter({ hasText: xss })).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  // The author's profile page, reached from the comment.
  await page.getByTestId("comment").filter({ hasText: xss }).getByRole("link", { name: username }).first().click();
  await expect(page.locator("main")).toContainText(`@${username}`);
  await expect(page.getByTestId("own-email")).toBeVisible();

  // One-click logout, from any page.
  await page.getByTestId("logout").click();
  await expect(page).toHaveURL(/\/login$/);
  await page.waitForLoadState("networkidle"); // Firefox warns about scripts cut off by a navigation
  await page.goto("/library");
  await expect(page).toHaveURL(/\/login/);

  // And back in with the username.
  await page.fill('input[name="username"]', username);
  await page.fill('input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL("**/library");
});

test("other users' profiles never show their email", async ({ page, browser }) => {
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  const { id, username } = await register(otherPage);
  await other.close();

  await register(page);
  await page.waitForLoadState("networkidle");
  await page.goto(`/users/${id}`);
  await expect(page.locator("main")).toContainText(`@${username}`);
  await expect(page.getByTestId("own-email")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("@example.com");
});

test("language preference switches the interface", async ({ page }) => {
  await register(page);
  const before = await page.getByTestId("logout").innerText();
  await page.getByTestId("lang-select").selectOption("fr");
  await expect(page.getByTestId("logout")).not.toHaveText(before);
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByTestId("logout")).not.toHaveText(before);
  await page.getByTestId("lang-select").selectOption("en");
  await expect(page.getByTestId("logout")).toHaveText(before);
});

test("a downloaded film plays in the browser and is marked as watched", async ({ page }) => {
  test.setTimeout(180_000); // includes a live re-encode for the quality switch
  await register(page);
  const lib = await page.request.get("/api/library?q=chaplin%20champion").then((r) => r.json());
  const movie = lib.items.find((m: { title: string }) => /champion/i.test(m.title));
  test.skip(!movie, "film not in catalog");
  await page.waitForLoadState("networkidle");
  await page.goto(`/movies/${movie.id}`);
  await page.getByTestId("play").click();
  const video = page.getByTestId("video");
  await expect(video).toBeVisible({ timeout: 120_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 120_000 }).toBeGreaterThanOrEqual(2);
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(0.5);
  // Seek far ahead: served by range requests on our own server.
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 1200; });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 30_000 }).toBeGreaterThan(1200);
  // Bonus: pick a lower resolution, the worker re-encodes from the current position.
  const quality = page.getByTestId("quality");
  if (await quality.count()) {
    await quality.selectOption({ index: 1 });
    await expect.poll(() => page.getByTestId("video").evaluate((v: HTMLVideoElement) => v.src), { timeout: 15_000 }).toMatch(/[?&]h=\d+/);
    await page.getByTestId("video").evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
    await expect.poll(() => page.getByTestId("video").evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  }
  // Bonus: MediaStream mode (captureStream → srcObject on a second element).
  await page.getByRole("checkbox", { name: /MediaStream/ }).check();
  const mirror = page.getByTestId("mediastream-video");
  await expect.poll(() => mirror.evaluate((v: HTMLVideoElement) => v.srcObject instanceof MediaStream), { timeout: 15_000 }).toBe(true);
  await page.getByRole("checkbox", { name: /MediaStream/ }).uncheck();
  await expect(mirror).toHaveCount(0);
  await page.getByTestId("video").evaluate((v: HTMLVideoElement) => v.pause()); // the stream keeps the network busy, so no "networkidle" here
  await page.goto("/library");
  await page.getByTestId("search").fill("chaplin champion");
  await expect(page.locator(`[data-testid="movie-card"][href="/movies/${movie.id}"]`)).toHaveAttribute("data-watched", "true");
});
