import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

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
