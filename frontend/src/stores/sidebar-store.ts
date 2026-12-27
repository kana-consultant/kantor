import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { NavSectionId } from "@/lib/navigation";

const RECENT_LIMIT = 5;

interface SidebarState {
  isDesktopCollapsed: boolean;
  isMobileOpen: boolean;
  isPaletteOpen: boolean;
  /** Groups the person opened or closed by hand; the rest are open. */
  sectionOpen: Partial<Record<NavSectionId, boolean>>;
  /** Menu pages opened last, newest first. */
  recentPages: string[];
  /** The page "Yang baru" points at; its group shows open meanwhile. */
  highlightedPage: string | null;
  toggleDesktopCollapsed: () => void;
  setDesktopCollapsed: (value: boolean) => void;
  toggleMobileOpen: () => void;
  setMobileOpen: (value: boolean) => void;
  setPaletteOpen: (value: boolean) => void;
  setSectionOpen: (section: NavSectionId, value: boolean) => void;
  addRecentPage: (to: string) => void;
  setHighlightedPage: (to: string | null) => void;
}

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      isDesktopCollapsed: false,
      isMobileOpen: false,
      isPaletteOpen: false,
      sectionOpen: {},
      recentPages: [],
      highlightedPage: null,
      toggleDesktopCollapsed: () =>
        set((state) => ({
          isDesktopCollapsed: !state.isDesktopCollapsed,
        })),
      setDesktopCollapsed: (value) => set({ isDesktopCollapsed: value }),
      toggleMobileOpen: () =>
        set((state) => ({
          isMobileOpen: !state.isMobileOpen,
        })),
      setMobileOpen: (value) => set({ isMobileOpen: value }),
      setPaletteOpen: (value) => set({ isPaletteOpen: value }),
      setSectionOpen: (section, value) =>
        set((state) => ({ sectionOpen: { ...state.sectionOpen, [section]: value } })),
      addRecentPage: (to) =>
        set((state) =>
          state.recentPages[0] === to
            ? state
            : { recentPages: [to, ...state.recentPages.filter((entry) => entry !== to)].slice(0, RECENT_LIMIT) },
        ),
      setHighlightedPage: (to) => set({ highlightedPage: to }),
    }),
    {
      name: "kantor-sidebar",
      // Version 1: every group starts open. Choices saved before that are
      // dropped once, so everyone starts with the full menu.
      version: 1,
      migrate: (persisted) => ({ ...(persisted as Partial<SidebarState>), sectionOpen: {} }) as SidebarState,
      partialize: (state) => ({
        isDesktopCollapsed: state.isDesktopCollapsed,
        sectionOpen: state.sectionOpen,
        recentPages: state.recentPages,
      }),
    },
  ),
);
