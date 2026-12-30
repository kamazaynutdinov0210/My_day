import { expect, test } from "@playwright/test";
import { expectNoSeriousAxe } from "./axe";

/**
 * V2-04 (batch 4): accessibility scan on the login page (always runs — no
 * API needed) plus a REAL end-to-end flow against a running API
 * (register → neutral notice → sign in → create calendar event → every
 * page on a desktop and on a phone → axe). The real flow is gated by E2E_REAL_API=1 because the
 * default Playwright harness only boots the Next.js dev server:
 *
 *   set E2E_REAL_API=1 (and API_URL pointing at a migrated API)
 *   pnpm --filter @my-day/web exec playwright test e2e/real-api.spec.ts
 */

const PAGES = ["/", "/focus", "/tasks", "/projects", "/calendar", "/habits", "/notes", "/analytics", "/ai", "/settings", "/reminders", "/notifications", "/integrations", "/plans", "/more"];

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

  test("register → sign in → calendar event → every page, axe clean", async ({ page }) => {
    // Thirty page views; a development server also compiles each page first.
    test.setTimeout(300_000);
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

    await page.getByRole("button", { name: /новое событие|new event|yangi tadbir/i }).click();
    const dialog = page.getByRole("dialog", { name: /новое событие|new event|yangi tadbir/i });
    await dialog.getByLabel(/название события|event title|tadbir nomi/i).fill("E2E planning");
    await dialog.locator('input[type="datetime-local"]').nth(0).fill(fmtLocal(start));
    await dialog.locator('input[type="datetime-local"]').nth(1).fill(fmtLocal(end));
    await dialog.getByRole("button", { name: /создать событие|create event|tadbir yaratish/i }).click();
    await expect(dialog).toBeHidden();

    // The event is two days away. When that is in the next week, the calendar turns there by itself.
    await expect(page.getByRole("button", { name: /неделя|^week$|hafta/i })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /E2E planning/ })).toBeVisible({ timeout: 15_000 });
    await expectNoSeriousAxe(page);

    for (const [device, size] of Object.entries({ desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } })) {
      await page.setViewportSize(size);
      for (const path of PAGES) {
        await test.step(`${path} on a ${device}`, async () => {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 30_000 });
          await expect(page.locator("[aria-busy=true]")).toHaveCount(0, { timeout: 30_000 });
          await expectNoSeriousAxe(page);
        });
      }
    }
  });
});
