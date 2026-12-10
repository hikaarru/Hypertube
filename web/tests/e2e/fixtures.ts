import { randomBytes } from "node:crypto";
import { test as base, expect, type Page } from "@playwright/test";
import postgres from "postgres";

// The suite registers many accounts from one address: clear that per-IP counter first.
const db = process.env.DATABASE_URL ? postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} }) : null;

/** Every test fails on ANY browser console message or uncaught page error (subject: zero warnings). */
export const test = base.extend<{ consoleGuard: void }>({
  consoleGuard: [
    async ({ page }, use) => {
      const messages: string[] = [];
      page.on("console", (m) => messages.push(`[console.${m.type()}] ${m.text()}`));
      page.on("pageerror", (e) => messages.push(`[pageerror] ${e.message}`));
      await use();
      expect(messages, "browser console must stay clean").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function register(page: Page): Promise<{ id: string; username: string; password: string }> {
  const username = `e2e_${randomBytes(4).toString("hex")}`;
  const password = "Play1ngNow!";
  if (db) await db`DELETE FROM rate_limits WHERE key LIKE 'register:%' OR key LIKE 'login:%'`;
  await page.goto("/register");
  await page.fill('input[name="email"]', `${username}@example.com`);
  await page.fill('input[name="username"]', username);
  await page.fill('input[name="first_name"]', "Edith");
  await page.fill('input[name="last_name"]', "Tester");
  await page.fill('input[name="password"]', password);
  const created = page.waitForResponse((r) => r.url().endsWith("/api/auth/register") && r.status() === 201);
  await page.click('button[type="submit"]');
  const { id } = await (await created).json();
  await page.waitForURL("**/library");
  await page.waitForLoadState("networkidle");
  return { id, username, password };
}
