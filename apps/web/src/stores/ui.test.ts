import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEMES, useUi } from "./ui";

const systemIs = (dark: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: dark && query.includes("dark") }));

describe("theme preference", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it.each([
    [false, "cream"],
    [true, "midnight"],
  ])("with nothing saved and system dark = %s, uses %s", (dark, theme) => {
    systemIs(dark);
    useUi.getState().hydratePreferences();
    expect(useUi.getState().theme).toBe(theme);
    expect(document.documentElement.dataset.theme).toBe(theme);
  });

  it.each(THEMES)("keeps a saved %s, whatever the system prefers", (saved) => {
    window.localStorage.setItem("my-day:theme", saved);
    for (const dark of [false, true]) {
      systemIs(dark);
      useUi.getState().hydratePreferences();
      expect(useUi.getState().theme).toBe(saved);
    }
  });
});
