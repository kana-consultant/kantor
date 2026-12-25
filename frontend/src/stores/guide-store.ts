import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { Guide } from "@/lib/guides";
import { WHATS_NEW_VERSION } from "@/lib/whats-new";

type GuideView = { kind: "news" } | { kind: "list" } | { kind: "steps"; guide: Guide };

interface GuideState {
  view: GuideView | null;
  /** The "Yang baru" version each person closed last, by user id: an office
   *  computer may have more than one user. */
  seenNews: Record<string, string>;
  openNews: () => void;
  openList: () => void;
  start: (guide: Guide) => void;
  close: () => void;
  markNewsSeen: (userId: string) => void;
}

export const useGuideStore = create<GuideState>()(
  persist(
    (set) => ({
      view: null,
      seenNews: {},
      openNews: () => set({ view: { kind: "news" } }),
      openList: () => set({ view: { kind: "list" } }),
      start: (guide) => set({ view: { kind: "steps", guide } }),
      close: () => set({ view: null }),
      markNewsSeen: (userId) =>
        set((state) => ({ seenNews: { ...state.seenNews, [userId]: WHATS_NEW_VERSION } })),
    }),
    {
      name: "kantor-guide",
      partialize: (state) => ({ seenNews: state.seenNews }),
    },
  ),
);
