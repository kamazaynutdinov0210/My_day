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

