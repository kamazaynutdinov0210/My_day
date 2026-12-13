import { expect, test } from "@playwright/test";

// The app is localized (DEFAULT_LOCALE=ru); the login h1 renders the
// "auth.welcomeBack" copy in the active locale, so match every shipped
// translation instead of assuming English-only.
test("login page renders", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: /welcome back|с возвращением|xush kelibsiz/i }),
  ).toBeVisible();
});

// Habits smoke: an unauthenticated visit to /habits must bounce to /login
// (AppShell redirects when /auth/me answers 401). We stub that endpoint here
// because the Playwright webServer boots only the Next.js app, not the API;
// without the stub the "me" query would fail with a network error instead of
// a 401 and no redirect would happen. The authenticated matrix flow (create
// habit, toggle today's cell, month navigation) is covered by the Vitest
// component test in src/features/habits/habits-page.test.tsx; a full browser
// run needs a seeded session and is not wired up in CI yet.
test("habits page requires authentication", async ({ page }) => {
  await page.route(/\/auth\/me(\?.*)?$/, (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ success: false, error: { code: "UNAUTHORIZED", message: "Unauthorized" } }),
    }),
  );
  await page.goto("/habits");
  // Dev-mode first compile of /habits is slow (several seconds), so allow
  // well beyond the 5s default for hydration + the /auth/me round-trip.
  await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: /welcome back|с возвращением|xush kelibsiz/i }),
  ).toBeVisible({ timeout: 30_000 });
});

