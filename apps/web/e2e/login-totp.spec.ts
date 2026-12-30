import { expect, test } from "@playwright/test";

// V2-05 UI step: a 2FA-enabled account gets a challenge instead of a session.
// The API is stubbed at the Next.js /api rewrite boundary (no API server in
// this harness, same approach as smoke.spec.ts).
test("login shows the verification-code step for 2FA accounts", async ({ page }) => {
  await page.route("**/api/auth/login", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: { requiresTotp: true, challengeId: "ch-e2e", challengeToken: "token-e2e" },
      }),
    }),
  );
  await page.route("**/api/auth/login/totp", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        error: { code: "UNAUTHORIZED", message: "Invalid verification code" },
      }),
    }),
  );

  await page.goto("/login");
  await page.locator('input[type="email"]').fill("two@example.com");
  await page.locator('input[type="password"]').first().fill("correct-password-1");
  await page.getByRole("button", { name: /войти|sign in|kirish/i }).click();

  await expect(
    page.getByRole("heading", { name: /подтверждение входа|confirm sign-in|kirishni tasdiqlash/i }),
  ).toBeVisible();
  await expect(
    page.getByLabel(/код подтверждения|verification code|tasdiqlash kodi/i),
  ).toBeVisible();

  await page.getByLabel(/код подтверждения|verification code|tasdiqlash kodi/i).fill("000000");
  await page.getByRole("button", { name: /подтвердить|verify|tasdiqlash/i }).click();

  // The page says it in the person's language, not with the server's English text.
  await expect(page.getByText(/код не подошёл|code is not right|kod to'g'ri kelmadi/i)).toBeVisible();
});
