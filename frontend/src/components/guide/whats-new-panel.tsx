import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";

import { SpotlightDialog, useSpotRect } from "@/components/guide/spotlight";
import { Button } from "@/components/ui/button";
import { guideForLocation } from "@/lib/guides";
import { shortcutLabel } from "@/lib/shortcut";
import { cn } from "@/lib/utils";
import type { WhatsNewPoint } from "@/lib/whats-new";
import { useGuideStore } from "@/stores/guide-store";
import { useSidebarStore } from "@/stores/sidebar-store";

// On a phone the menu is closed, so its button stands in for the page.
const MENU_BUTTON = '[data-spot="menu"]';

export function WhatsNewPanel({
  points,
  pathname,
  onClose,
}: {
  points: WhatsNewPoint[];
  pathname: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const isDesktopCollapsed = useSidebarStore((state) => state.isDesktopCollapsed);
  const setHighlightedPage = useSidebarStore((state) => state.setHighlightedPage);
  const setPaletteOpen = useSidebarStore((state) => state.setPaletteOpen);
  const start = useGuideStore((state) => state.start);
  const [activeIndex, setActiveIndex] = useState(0);
  const index = Math.min(activeIndex, points.length - 1);
  const { target } = points[index]!;
  const page = typeof target === "string" ? null : target.page;
  const rect = useSpotRect(`[data-spot="${page ?? target}"]`, { fallback: page ? MENU_BUTTON : undefined });
  const isLast = index === points.length - 1;

  // The page's menu group opens while the page is lit.
  useLayoutEffect(() => setHighlightedPage(page), [page, setHighlightedPage]);
  useEffect(() => () => setHighlightedPage(null), [setHighlightedPage]);

  const startGuide = (guidePage: string) => {
    onClose();
    const guide = guideForLocation(guidePage, undefined);
    if (guide) {
      start(guide);
    }
  };

  const openTarget = () => {
    if (target === "guide") {
      startGuide(pathname);
    } else if (target === "search") {
      onClose();
      setPaletteOpen(true);
    } else {
      onClose();
      void navigate({ to: target.page });
    }
  };

  return (
    <SpotlightDialog
      initialFocusRef={nextRef}
      labelledBy="whats-new-title"
      onClose={onClose}
      onSpotClick={openTarget}
      rect={rect}
      stepKey={index}
    >
      <div
        className={cn(
          "absolute inset-x-3 bottom-3 flex max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150 sm:left-auto sm:w-[420px] lg:bottom-auto lg:right-auto lg:top-16",
          isDesktopCollapsed ? "lg:left-[88px]" : "lg:left-[288px]",
        )}
      >
        <div className="flex items-start gap-3 border-b border-border py-4 pl-5 pr-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold" id="whats-new-title">
              Yang baru di KANTOR
            </h2>
            <p className="mt-0.5 text-sm text-text-secondary">Menunya berbahasa Indonesia, fiturnya nambah.</p>
          </div>
          <Button aria-label="Tutup" onClick={onClose} size="icon" variant="ghost">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {points.map((point, pointIndex) => {
            const isActive = pointIndex === index;
            const Icon = point.icon;

            return (
              <li className={cn("rounded-lg", isActive && "bg-surface-muted")} key={point.title}>
                <button
                  aria-expanded={isActive}
                  className={cn(
                    "flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:shadow-focus focus-visible:outline-none",
                    isActive ? "text-text-primary" : "text-text-secondary hover:text-text-primary",
                  )}
                  onClick={() => setActiveIndex(pointIndex)}
                  type="button"
                >
                  <Icon className={cn("h-[18px] w-[18px] shrink-0", isActive ? "text-lamp" : "text-text-tertiary")} />
                  {point.title}
                </button>
                {isActive ? (
                  <div className="space-y-3 pb-3 pl-[42px] pr-3">
                    <p className="text-pretty text-sm text-text-secondary">
                      {point.body}
                      {point.target === "search" ? (
                        <span className="hidden lg:inline"> Tekan {shortcutLabel("K")} dari halaman apa pun.</span>
                      ) : null}
                      {typeof point.target !== "string" && point.target.section ? (
                        <span className="lg:hidden"> Ada di menu {point.target.section}.</span>
                      ) : null}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {point.target === "search" ? (
                        <Button onClick={openTarget} size="sm" variant="outline">
                          Coba cari
                        </Button>
                      ) : (
                        <Button
                          onClick={() => startGuide(page ?? pathname)}
                          size="sm"
                          variant="outline"
                        >
                          {point.target === "guide" ? "Coba sekarang" : "Pandu saya"}
                        </Button>
                      )}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        <div className="flex items-center justify-between gap-3 border-t border-border py-3 pl-5 pr-3">
          <span className="text-xs text-text-secondary">Bisa dibuka lagi dari Panduan.</span>
          <Button onClick={() => (isLast ? onClose() : setActiveIndex(index + 1))} ref={nextRef}>
            {isLast ? "Selesai" : "Berikutnya"}
          </Button>
        </div>
      </div>
    </SpotlightDialog>
  );
}
