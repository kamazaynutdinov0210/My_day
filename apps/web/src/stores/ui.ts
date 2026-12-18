import { create } from "zustand";

export const THEMES = ["cream", "midnight", "mist", "porcelain", "graphite"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_LABELS: Record<Theme, string> = {
  cream: "Cream",
  midnight: "Midnight",
  mist: "Mist",
  porcelain: "Porcelain",
  graphite: "Graphite",
};

export const ACCENTS = ["sage", "lavender", "ocean", "terracotta", "amber", "rose"] as const;
export type Accent = "none" | (typeof ACCENTS)[number];
export const ACCENT_LABELS: Record<Accent, string> = {
  none: "Default",
  sage: "Sage",
  lavender: "Lavender",
  ocean: "Ocean",
  terracotta: "Terracotta",
  amber: "Amber",
  rose: "Rose",
};

const THEME_KEY = "my-day:theme";
const ACCENT_KEY = "my-day:accent";

const isTheme = (value: unknown): value is Theme => typeof value === "string" && (THEMES as readonly string[]).includes(value);
const isAccentChoice = (value: unknown): value is Exclude<Accent, "none"> =>
  typeof value === "string" && (ACCENTS as readonly string[]).includes(value);

function systemTheme(): Theme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "graphite";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "graphite" : "porcelain";
}

function readTheme(): Theme {
  if (typeof window === "undefined") return "graphite";
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isTheme(stored) ? stored : systemTheme();
  } catch {
    return systemTheme();
  }
}

function readAccent(): Accent {
  if (typeof window === "undefined") return "none";
  try {
    const stored = window.localStorage.getItem(ACCENT_KEY);
    return isAccentChoice(stored) ? stored : "none";
  } catch {
    return "none";
  }
}

function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
}

function applyAccent(accent: Accent) {
  if (typeof document === "undefined") return;
  if (accent === "none") document.documentElement.removeAttribute("data-accent");
  else document.documentElement.dataset.accent = accent;
}

/** Purely client-side UI state. Server data lives in TanStack Query; theme/accent prefs are stored locally. */
interface UiState {
  /** Mobile navigation drawer. */
  navOpen: boolean;
  setNavOpen: (open: boolean) => void;
  /** Desktop sidebar collapsed to icon rail (session only; theme persists in localStorage). */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** Command palette (⌘K) visibility. */
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** Theme (5 themes) and accent (6 + theme default), persisted offline in localStorage. */
  theme: Theme;
  setTheme: (theme: Theme) => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** Re-apply stored theme + accent to <html> after mount. */
  hydratePreferences: () => void;
}
export const useUi = create<UiState>((set) => ({
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  // Initialized to the SSR defaults; hydratePreferences() applies the stored
  // values after mount. The inline <head> script already paints the right theme.
  theme: "graphite",
  setTheme: (theme) => {
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Storage can be unavailable in hardened/private contexts — still apply in memory.
    }
    applyTheme(theme);
    set({ theme });
  },
  accent: "none",
  setAccent: (accent) => {
    try {
      if (accent === "none") window.localStorage.removeItem(ACCENT_KEY);
      else window.localStorage.setItem(ACCENT_KEY, accent);
    } catch {
      // Storage can be unavailable in hardened/private contexts — still apply in memory.
    }
    applyAccent(accent);
    set({ accent });
  },
  hydratePreferences: () => {
    const theme = readTheme();
    const accent = readAccent();
    applyTheme(theme);
    applyAccent(accent);
    set({ theme, accent });
  },
}));
