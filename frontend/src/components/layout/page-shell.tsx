import { useEffect, useLayoutEffect, type PropsWithChildren } from "react";
import { useRouterState } from "@tanstack/react-router";

import { GuideOverlay } from "@/components/guide/guide-overlay";
import { CommandPalette } from "@/components/layout/command-palette";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { resolveModuleTheme } from "@/lib/module-theme";
import { findNavLocation } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useSidebarStore } from "@/stores/sidebar-store";

export function PageShell({ children }: PropsWithChildren) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const {
    isDesktopCollapsed,
    isMobileOpen,
    setMobileOpen,
    toggleDesktopCollapsed,
    addRecentPage,
  } = useSidebarStore();
  const module = resolveModuleTheme(pathname);

  // On <html>, not on a wrapper: dialogs, drawers and toasts are rendered in a
  // portal outside this tree and need the module colour as well.
  useLayoutEffect(() => {
    document.documentElement.dataset.module = module.key;
    return () => {
      delete document.documentElement.dataset.module;
    };
  }, [module.key]);

  useEffect(() => {
    const location = findNavLocation(pathname);
    if (location) {
      addRecentPage(location.item.to);
    }
  }, [addRecentPage, pathname]);

  useEffect(() => {
    if (!isMobileOpen) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isMobileOpen, setMobileOpen]);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-background">
      <a
        className="sr-only z-[130] rounded-lg bg-text-primary px-3 py-2 text-sm font-medium text-surface focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
        href="#konten"
      >
        Langsung ke konten
      </a>

      <div className={cn("hidden min-h-0 shrink-0 lg:block", isDesktopCollapsed ? "w-16" : "w-[260px] pl-1.5")}>
        <Sidebar collapsed={isDesktopCollapsed} onToggleCollapse={toggleDesktopCollapsed} />
      </div>

      <div
        aria-hidden="true"
        className={cn(
          "fixed inset-0 z-40 bg-[rgb(12_14_20/0.45)] transition-opacity duration-200 lg:hidden",
          isMobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setMobileOpen(false)}
      />
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[min(86vw,320px)] border-r border-border bg-background px-2 transition-transform duration-200 ease-out motion-reduce:transition-none lg:hidden",
          isMobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        inert={!isMobileOpen}
      >
        <Sidebar mobile onNavigate={() => setMobileOpen(false)} />
      </div>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:py-2 lg:pr-2">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface lg:rounded-2xl lg:border lg:border-border">
          <Topbar />
          <section
            className="page-transition min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 pt-5 outline-none sm:px-6 sm:pt-6"
            id="konten"
            key={pathname}
            tabIndex={-1}
          >
            <div className="mx-auto h-full w-full max-w-[1520px]">{children}</div>
          </section>
        </div>
      </main>

      <CommandPalette />
      <GuideOverlay />
    </div>
  );
}
