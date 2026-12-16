import { create } from "zustand";

export type Accent = "cool" | "amber";

const ACCENT_KEY = "my-day:accent";

function readAccent(): Accent {
  if (typeof window === "undefined") return "cool";
  try {
    return window.localStorage.getItem(ACCENT_KEY) === "amber" ? "amber" : "cool";
  } catch {
    return "cool";
  }
}

function applyAccent(accent: Accent) {
  if (typeof document === "undefined") return;
  // Default cool = no override attribute; amber activates [data-accent="amber"].
  document.documentElement.dataset.accent = accent === "amber" ? "amber" : "";
}

/** Purely client-side UI state. Server data lives in TanStack Query; accent preference is stored locally. */
interface UiState {
  /** Mobile navigation drawer. */
  navOpen: boolean;
  setNavOpen: (open: boolean) => void;
  /** Desktop sidebar collapsed to icon rail (session only; theme persists server-side). */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  /** Command palette (⌘K) visibility. */
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** Accent palette (cool default / warm amber), persisted in localStorage for offline use. */
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** Re-apply the stored accent to <html data-accent>. */
  hydrateAccent: () => void;
}
export const useUi = create<UiState>((set) => ({
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  // Initialized cool to keep SSR/CSR markup identical; hydrateAccent() applies the stored value after mount.
  accent: "cool",
  setAccent: (accent) => {
    try {
      window.localStorage.setItem(ACCENT_KEY, accent);
    } catch {
      // Storage can be unavailable in hardened/private contexts — the in-memory toggle still applies.
    }
    applyAccent(accent);
    set({ accent });
  },
  hydrateAccent: () => {
    const accent = readAccent();
    applyAccent(accent);
    set({ accent });
  },
}));