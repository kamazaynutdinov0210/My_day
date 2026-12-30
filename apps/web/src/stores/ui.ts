import { create } from "zustand";

export const THEMES = ["cream", "midnight", "mist", "porcelain", "graphite"] as const;
export type Theme = (typeof THEMES)[number];
export const DARK_THEMES: readonly Theme[] = ["midnight", "graphite"];

export const ACCENTS = ["sage", "lavender", "ocean", "terracotta", "amber", "rose"] as const;
export type Accent = "none" | (typeof ACCENTS)[number];

const THEME_KEY = "my-day:theme";
const ACCENT_KEY = "my-day:accent";
/** Holds "still" when the person switched the moving background off. The boot script in layout.tsx reads it too. */
const SCENE_KEY = "my-day:scene";

const isTheme = (value: unknown): value is Theme => typeof value === "string" && (THEMES as readonly string[]).includes(value);
const isAccentChoice = (value: unknown): value is Exclude<Accent, "none"> =>
  typeof value === "string" && (ACCENTS as readonly string[]).includes(value);

function systemTheme(): Theme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "midnight";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "midnight" : "cream";
}

/** A choice that was stored on this device, or null. */
export function readChoice(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Storage can be unavailable in hardened or private contexts: the choice then lasts for this session only. */
export function saveChoice(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Nothing to do: the value is still applied in memory.
  }
}

/** Set or clear a data attribute on <html>; the tokens in globals.css hang on these. */
function mark(name: "theme" | "accent" | "scene", value: string | null) {
  if (typeof document === "undefined") return;
  if (value === null) delete document.documentElement.dataset[name];
  else document.documentElement.dataset[name] = value;
}

/** Change colours as one soft blend where the browser can do it and the person has not asked for less motion. */
function blend(apply: () => void) {
  const still = typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof document.startViewTransition !== "function" || still || document.hidden) return apply();
  // `ready` rejects when the window is hidden in between; the colours are applied anyway.
  document.startViewTransition(apply).ready.catch(() => undefined);
}

export interface PageRequest {
  href: string;
  /** An item id, or "new" for an empty form. */
  open: string;
  /** Start of the event, so the calendar can go to that day. */
  at?: string;
  /** Text for the empty form, when something was already typed. */
  title?: string;
}

/** Purely client-side UI state. Server data lives in TanStack Query; look preferences are stored locally. */
interface UiState {
  /** Desktop sidebar folded to icons (session only). */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** Command palette (Ctrl K) visibility. */
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** The quick "new task" sheet. */
  addOpen: boolean;
  setAddOpen: (open: boolean) => void;
  /** What the page at `href` should open on arrival. Set by the palette and the "+" sheet, taken once by the page (lib/use-request.ts). */
  request: PageRequest | null;
  ask: (request: PageRequest) => void;
  /** An open form holds something typed that is not saved: nothing may take the page away. Kept by EditDialog. */
  unsaved: boolean;
  /** Everything except the current page is hidden (focus page). Never stored. */
  quiet: boolean;
  setQuiet: (quiet: boolean) => void;
  /** Theme (5) and accent (6 + the colour of the theme), persisted offline in localStorage. */
  theme: Theme;
  setTheme: (theme: Theme) => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** The scene behind the pages moves. The system's "less motion" setting stops it as well. */
  sceneMoves: boolean;
  setSceneMoves: (moves: boolean) => void;
  /** Re-apply the stored preferences to <html> after mount. */
  hydratePreferences: () => void;
}
export const useUi = create<UiState>((set) => ({
  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  addOpen: false,
  setAddOpen: (addOpen) => set({ addOpen }),
  request: null,
  ask: (request) => set({ request }),
  unsaved: false,
  quiet: false,
  setQuiet: (quiet) => set({ quiet }),
  // Initialized to the SSR defaults; hydratePreferences() applies the stored
  // values after mount. The inline <head> script already paints the right theme.
  theme: "midnight",
  setTheme: (theme) => {
    saveChoice(THEME_KEY, theme);
    blend(() => {
      mark("theme", theme);
      set({ theme });
    });
  },
  accent: "none",
  setAccent: (accent) => {
    saveChoice(ACCENT_KEY, accent === "none" ? null : accent);
    mark("accent", accent === "none" ? null : accent);
    set({ accent });
  },
  sceneMoves: true,
  setSceneMoves: (sceneMoves) => {
    saveChoice(SCENE_KEY, sceneMoves ? null : "still");
    mark("scene", sceneMoves ? null : "still");
    set({ sceneMoves });
  },
  hydratePreferences: () => {
    const savedTheme = readChoice(THEME_KEY);
    const savedAccent = readChoice(ACCENT_KEY);
    const theme = isTheme(savedTheme) ? savedTheme : systemTheme();
    const accent: Accent = isAccentChoice(savedAccent) ? savedAccent : "none";
    const sceneMoves = readChoice(SCENE_KEY) !== "still";
    mark("theme", theme);
    mark("accent", accent === "none" ? null : accent);
    mark("scene", sceneMoves ? null : "still");
    set({ theme, accent, sceneMoves });
  },
}));
