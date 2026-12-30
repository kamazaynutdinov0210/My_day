import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCENTS, THEMES, useUi } from "./ui";

const systemIs = (dark: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: dark && query.includes("dark") }));

const html = document.documentElement;

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  useUi.getState().hydratePreferences();
});

describe("theme preference", () => {
  it.each([
    [false, "cream"],
    [true, "midnight"],
  ])("with nothing saved and system dark = %s, uses %s", (dark, theme) => {
    systemIs(dark);
    useUi.getState().hydratePreferences();
    expect(useUi.getState().theme).toBe(theme);
    expect(html.dataset.theme).toBe(theme);
  });

  it.each(THEMES)("keeps a saved %s, whatever the system prefers", (saved) => {
    window.localStorage.setItem("my-day:theme", saved);
    for (const dark of [false, true]) {
      systemIs(dark);
      useUi.getState().hydratePreferences();
      expect(useUi.getState().theme).toBe(saved);
    }
  });

  it("saves and applies a new choice", () => {
    useUi.getState().setTheme("graphite");
    expect(window.localStorage.getItem("my-day:theme")).toBe("graphite");
    expect(html.dataset.theme).toBe("graphite");
    expect(useUi.getState().theme).toBe("graphite");
  });
});

describe("accent preference", () => {
  it.each(ACCENTS)("keeps a saved %s", (saved) => {
    window.localStorage.setItem("my-day:accent", saved);
    useUi.getState().hydratePreferences();
    expect(html.dataset.accent).toBe(saved);
  });

  it("going back to the colour of the theme removes the saved accent", () => {
    useUi.getState().setAccent("ocean");
    useUi.getState().setAccent("none");
    expect(window.localStorage.getItem("my-day:accent")).toBeNull();
    expect(html.dataset.accent).toBeUndefined();
  });
});

describe("moving background", () => {
  it("moves unless the person switched it off, and remembers that", () => {
    useUi.getState().hydratePreferences();
    expect(useUi.getState().sceneMoves).toBe(true);
    expect(html.dataset.scene).toBeUndefined();

    useUi.getState().setSceneMoves(false);
    expect(html.dataset.scene).toBe("still");

    delete html.dataset.scene;
    useUi.getState().hydratePreferences();
    expect(useUi.getState().sceneMoves).toBe(false);
    expect(html.dataset.scene).toBe("still");

    useUi.getState().setSceneMoves(true);
    expect(window.localStorage.getItem("my-day:scene")).toBeNull();
    expect(html.dataset.scene).toBeUndefined();
  });
});
