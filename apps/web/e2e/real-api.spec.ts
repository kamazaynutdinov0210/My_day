import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * V2-04 (batch 4): accessibility scan on the login page (always runs — no
 * API needed) plus a REAL end-to-end flow against a running API
 * (register → neutral notice → sign in → create calendar event → week
 * view → axe). The real flow is gated by E2E_REAL_API=1 because the
 * default Playwright harness only boots the Next.js dev server:
 *
 *   set E2E_REAL_API=1 (and API_URL pointing at a migrated API)
 *   pnpm --filter @my-day/web exec playwright test e2e/real-api.spec.ts
 */

async function expectNoSeriousAxe(page: import("@playwright/test").Page) {
  // fade-in animations start at opacity 0 — axe must sample the settled state
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState === "finished" || a.playState === "idle"),
  );
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  if (blocking.length) {
    console.log(
      "AXE_BLOCKING_DETAIL",
      JSON.stringify(
        blocking.flatMap((v) =>
          v.nodes.map((n) => ({
            id: v.id,
            html: n.html.slice(0, 160),
            data: n.any?.[0]?.data ?? null,
          })),
        ),
        null,
        2,
      ),
    );
  }
  expect(
    blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`),
  ).toEqual([]);
}

test("login page has no serious or critical axe violations", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: /welcome back|с возвращением|xush kelibsiz/i }),
  ).toBeVisible();
  await expectNoSeriousAxe(page);
});

test.describe("real API flow", () => {
  test.skip(
    process.env.E2E_REAL_API !== "1",
    "E2E_REAL_API=1 required (API_URL must point at a migrated API)",
  );

  test("register → sign in → calendar event → week view, axe clean", async ({ page }) => {
    const stamp = Date.now();
    const email = `e2e-${stamp}@example.com`;
    const password = "Str0ng!Passw0rd9";

    await page.goto("/login");
    await page.getByRole("button", { name: /зарегистрироваться|sign up|ro.yxatdan/i }).click();

    await page.locator('input[autocomplete="name"]').fill("E2E User");
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').nth(0).fill(password);
    await page.locator('input[type="password"]').nth(1).fill(password);
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole("button", { name: /создать аккаунт|create account|hisob yaratish/i }).click();

    // Neutral notice (batch 4): identical whether the email was free or taken.
    await expect(page.getByRole("status")).toContainText(
      /отправили|sent a confirmation|yubordik/i,
      { timeout: 15_000 },
    );

    // Switch back to sign-in and log in with the just-created credentials.
    await page.getByRole("button", { name: /войти|sign in/i }).first().click();
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: /войти|sign in|kirish/i }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });

    // Create an event on the calendar (real API round-trip).
    await page.goto("/calendar");
    await expect(
      page.getByRole("heading", { name: /календарь|calendar|taqvim/i }),
    ).toBeVisible({ timeout: 30_000 });

    const fmtLocal = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const start = new Date(Date.now() + 2 * 86_400_000);
    const end = new Date(start.getTime() + 3_600_000);

    await page.getByLabel(/название события|event title|tadbir nomi/i).fill("E2E planning");
    await page.locator('input[type="datetime-local"]').nth(0).fill(fmtLocal(start));
    await page.locator('input[type="datetime-local"]').nth(1).fill(fmtLocal(end));
    await page.getByRole("button", { name: /создать событие|create event|tadbir yaratish/i }).click();
    await expect(page.getByText("E2E planning")).toBeVisible({ timeout: 15_000 });

    // Week view renders the day columns. The event is +2 days out, which is
    // next week when today is Fri/Sat/Sun — step forward if not visible yet.
    await page.getByRole("button", { name: /неделя|^week$|hafta/i }).click();
    const weekEvent = page.getByText("E2E planning");
    try {
      await expect(weekEvent).toBeVisible({ timeout: 3_000 });
    } catch {
      await page.getByRole("button", { name: /вперёд|next|keyingi/i }).click();
      await expect(weekEvent).toBeVisible({ timeout: 15_000 });
    }

    await expectNoSeriousAxe(page);
  });
});
