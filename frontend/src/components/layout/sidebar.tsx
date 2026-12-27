import { useEffect, useRef } from "react";
import { ChevronRight, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";

import { KantorLogo } from "@/components/layout/kantor-logo";
import { LitWindows } from "@/components/layout/lit-windows";
import { Tooltip } from "@/components/ui/tooltip";
import { useNavigation } from "@/hooks/use-navigation";
import { isNavItemActive, todayNavItem, type NavItem, type NavSection, type NavSectionId } from "@/lib/navigation";
import { shortcutLabel } from "@/lib/shortcut";
import { cn } from "@/lib/utils";
import { useSidebarStore } from "@/stores/sidebar-store";

interface SidebarProps {
  collapsed?: boolean;
  mobile?: boolean;
  onNavigate?: () => void;
  onToggleCollapse?: () => void;
}

const accentClassNames: Record<NavSectionId, string> = {
  ops: "text-ops",
  hr: "text-hr",
  mkt: "text-mkt",
  admin: "text-text-secondary",
};

// The page you are on, in the colour of its module.
const activeClassNames: Record<NavSectionId, string> = {
  ops: "border-ops/25 bg-ops-light text-ops-dark",
  hr: "border-hr/25 bg-hr-light text-hr-dark",
  mkt: "border-mkt/25 bg-mkt-light text-mkt-dark",
  admin: "border-border-strong bg-surface text-text-primary",
};

// Each group is named in its own colour.
const sectionLabelClassNames: Record<NavSectionId, string> = {
  ops: "text-ops",
  hr: "text-hr",
  mkt: "text-mkt-dark dark:text-mkt",
  admin: "text-text-secondary",
};

export function Sidebar({ collapsed = false, mobile = false, onNavigate, onToggleCollapse }: SidebarProps) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const sections = useNavigation();
  const sectionOpen = useSidebarStore((state) => state.sectionOpen);
  const setSectionOpen = useSidebarStore((state) => state.setSectionOpen);
  const setPaletteOpen = useSidebarStore((state) => state.setPaletteOpen);
  const highlightedPage = useSidebarStore((state) => state.highlightedPage);

  // With every group open the menu is longer than most screens: keep the page
  // you are on in sight.
  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current) {
      return;
    }
    const frame = nav.getBoundingClientRect();
    const link = current.getBoundingClientRect();
    if (link.top < frame.top) {
      nav.scrollTop -= frame.top - link.top + 48;
    } else if (link.bottom > frame.bottom) {
      nav.scrollTop += link.bottom - frame.bottom + 48;
    }
  }, [pathname, collapsed, sections.length]);

  return (
    <aside
      aria-label="Menu utama"
      className={cn(
        "flex h-full w-full flex-col",
        !mobile && "rounded-2xl border border-border bg-surface shadow-card",
        !mobile && !collapsed && "px-1.5",
      )}
    >
      <div
        className={cn(
          "flex h-14 shrink-0 items-center",
          collapsed ? "justify-center" : "justify-between pl-3 pr-1.5",
        )}
      >
        <KantorLogo compact={collapsed} />
        {mobile ? (
          <button
            aria-label="Tutup menu"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-muted hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
            onClick={onNavigate}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        ) : null}
        {!mobile && !collapsed && onToggleCollapse ? (
          <button
            aria-label="Ciutkan menu"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-tertiary transition-colors hover:bg-text-primary/[0.06] hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
            onClick={onToggleCollapse}
            type="button"
          >
            <PanelLeftClose className="h-[18px] w-[18px]" />
          </button>
        ) : null}
      </div>

      <div className={cn("shrink-0 space-y-2 pb-2", collapsed ? "flex flex-col items-center" : "px-1.5")}>
        {sections.length > 0 ? (
          <Tooltip content={todayNavItem.label} disabled={!collapsed} wrapperClassName={collapsed ? "justify-center" : "w-full"}>
            <SidebarLink
              active={isNavItemActive(pathname, todayNavItem.to)}
              collapsed={collapsed}
              item={todayNavItem}
              mobile={mobile}
              onNavigate={onNavigate}
              sectionId="admin"
            />
          </Tooltip>
        ) : null}
        <Tooltip content={`Cari (${shortcutLabel("K")})`} disabled={!collapsed} wrapperClassName={collapsed ? undefined : "w-full"}>
          <button
            aria-label="Cari halaman atau data"
            className={cn(
              "flex items-center rounded-lg border border-border bg-surface text-sm text-text-tertiary transition-colors hover:border-border-strong hover:text-text-secondary focus-visible:shadow-focus focus-visible:outline-none",
              collapsed ? "h-10 w-10 justify-center" : mobile ? "h-11 w-full gap-2.5 px-3" : "h-9 w-full gap-2.5 px-2.5",
            )}
            data-spot="search"
            onClick={() => {
              onNavigate?.();
              setPaletteOpen(true);
            }}
            type="button"
          >
            <Search className="h-4 w-4 shrink-0" />
            {!collapsed ? (
              <>
                <span className="flex-1 text-left">Cari…</span>
                {!mobile ? (
                  <kbd className="rounded-xs border border-border px-1.5 font-sans text-xs text-text-tertiary">
                    {shortcutLabel("K")}
                  </kbd>
                ) : null}
              </>
            ) : null}
          </button>
        </Tooltip>
      </div>

      <nav
        ref={navRef}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-4",
          collapsed ? "space-y-2 px-2" : "space-y-1 px-1.5 pt-1",
        )}
      >
        {sections.map((section) => {
          const sectionActive = section.items.some((item) => isNavItemActive(pathname, item.to));

          if (collapsed) {
            return (
              <div
                aria-label={section.label}
                className="space-y-0.5 border-t border-border pt-2"
                key={section.id}
                role="group"
              >
                {section.items.map((item) => (
                  <Tooltip content={`${section.label} · ${item.label}`} key={item.to} wrapperClassName="justify-center">
                    <SidebarLink
                      active={isNavItemActive(pathname, item.to)}
                      collapsed
                      item={item}
                      onNavigate={onNavigate}
                      sectionId={section.id}
                    />
                  </Tooltip>
                ))}
              </div>
            );
          }

          return (
            <SidebarSection
              active={sectionActive}
              key={section.id}
              mobile={mobile}
              onNavigate={onNavigate}
              onToggle={(value) => setSectionOpen(section.id, value)}
              open={
                section.items.some((item) => item.to === highlightedPage) ||
                (sectionOpen[section.id] ?? true)
              }
              pathname={pathname}
              section={section}
            />
          );
        })}
      </nav>

      {!mobile && collapsed && onToggleCollapse ? (
        <div className="flex shrink-0 justify-center pb-3">
          <Tooltip content="Lebarkan menu">
            <button
              aria-label="Lebarkan menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-tertiary transition-colors hover:bg-text-primary/[0.06] hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
              onClick={onToggleCollapse}
              type="button"
            >
              <PanelLeftOpen className="h-[18px] w-[18px]" />
            </button>
          </Tooltip>
        </div>
      ) : null}
    </aside>
  );
}

function SidebarSection({
  section,
  active,
  open,
  mobile,
  pathname,
  onToggle,
  onNavigate,
}: {
  section: NavSection;
  active: boolean;
  open: boolean;
  mobile: boolean;
  pathname: string;
  onToggle: (value: boolean) => void;
  onNavigate?: () => void;
}) {
  const listId = `nav-${mobile ? "mobile-" : ""}${section.id}`;
  // A closed group still shows the page you are on.
  const items = open ? section.items : section.items.filter((item) => isNavItemActive(pathname, item.to));

  return (
    <div>
      <button
        aria-controls={listId}
        aria-expanded={open}
        className={cn(
          "group flex w-full items-center gap-2.5 rounded-lg px-2.5 text-left font-bold uppercase tracking-[0.08em] transition-colors hover:bg-text-primary/[0.05] focus-visible:shadow-focus focus-visible:outline-none",
          mobile ? "h-11 text-sm" : "h-9 text-xs",
          sectionLabelClassNames[section.id],
        )}
        onClick={() => onToggle(!open)}
        type="button"
      >
        <span className="flex w-[18px] shrink-0 justify-center">
          <LitWindows className={accentClassNames[section.id]} lit={active} />
        </span>
        <span className="flex-1">{section.label}</span>
        <ChevronRight
          className={cn(
            "h-4 w-4 text-text-tertiary transition-transform duration-150 ease-out motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      </button>
      <div className={cn("space-y-0.5", items.length > 0 && "pb-2 pt-0.5")} id={listId}>
        {items.map((item) => (
          <SidebarLink
            active={isNavItemActive(pathname, item.to)}
            item={item}
            key={item.to}
            mobile={mobile}
            onNavigate={onNavigate}
            sectionId={section.id}
          />
        ))}
      </div>
    </div>
  );
}

function SidebarLink({
  item,
  active,
  sectionId,
  collapsed = false,
  mobile = false,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  sectionId: NavSectionId;
  collapsed?: boolean;
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;

  return (
    <Link
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "flex w-full items-center rounded-lg border border-transparent transition-colors duration-100 focus-visible:shadow-focus focus-visible:outline-none",
        collapsed
          ? "h-10 w-10 justify-center"
          : mobile
            ? "h-11 gap-3 px-2.5 text-base"
            : "h-9 gap-2.5 px-2.5 text-sm",
        active
          ? cn("font-semibold", activeClassNames[sectionId])
          : "text-text-secondary hover:bg-text-primary/[0.05] hover:text-text-primary",
      )}
      data-spot={item.to}
      onClick={onNavigate}
      to={item.to}
    >
      <Icon
        className={cn("h-[18px] w-[18px] shrink-0", active ? accentClassNames[sectionId] : "text-text-tertiary")}
        strokeWidth={active ? 2 : 1.75}
      />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </Link>
  );
}
