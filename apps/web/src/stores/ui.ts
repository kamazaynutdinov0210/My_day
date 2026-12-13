import { create } from "zustand";

/** Purely client-side UI state. Server data lives in TanStack Query; nothing persistent is stored here. */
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
}
export const useUi = create<UiState>((set) => ({
  navOpen: false,
  setNavOpen: (navOpen) => set({ navOpen }),
  sidebarCollapsed: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
}));
