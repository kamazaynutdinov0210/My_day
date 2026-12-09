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
// (AppShell redirects on 401). The authenticated matrix flow (create habit,
// toggle today's cell, month navigation) is covered by the Vitest component
// test in src/features/habits/habits-page.test.tsx; a full browser run needs
// a seeded session and is not wired up in CI yet.
test("habits page requires authentication", async ({ page }) => {
  await page.goto("/habits");
  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole("heading", { name: /welcome back|с возвращением|xush kelibsiz/i }),
  ).toBeVisible();
});

