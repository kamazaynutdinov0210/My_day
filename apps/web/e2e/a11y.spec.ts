import { expect, test } from "@playwright/test";
import { expectNoSeriousAxe } from "./axe";

/**
 * V2-18 (batch 4 follow-up): axe scan on the remaining public pages that
 * need no API — forgot-password, reset-password and verify-email (the login
 * page is covered in real-api.spec.ts, the authenticated calendar in the
 * gated real-API flow). Critical/serious violations must be empty.
 *
 * The heading locators below assert the English copy, so pin the interface
 * locale to `en` via the locale cookie (the app's default is Russian).
 */
test.beforeEach(async ({ page }) => {
  await page.context().addCookies([{ name: "myday_locale", value: "en", domain: "localhost", path: "/" }]);
});

test("forgot-password page has no serious or critical axe violations", async ({ page }) => {
  await page.goto("/forgot-password");
  await expect(
    page.getByRole("heading", { name: /reset your password/i }),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoSeriousAxe(page);
});

test("reset-password page has no serious or critical axe violations", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(
    page.getByRole("heading", { name: /set new password/i }),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoSeriousAxe(page);
});

test("verify-email page has no serious or critical axe violations", async ({ page }) => {
  await page.goto("/verify-email");
  await expect(
    page.getByRole("heading", { name: /verify email/i }),
  ).toBeVisible({ timeout: 15_000 });
  await expectNoSeriousAxe(page);
});
