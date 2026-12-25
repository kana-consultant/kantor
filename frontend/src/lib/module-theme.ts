import { LayoutDashboard, User, type LucideIcon } from "lucide-react";

import { findNavLocation, isNavItemActive, todayNavItem, type NavSectionId } from "@/lib/navigation";

export type ModuleThemeKey = "ops" | "hr" | "mkt" | "base";

export interface ModuleThemeMeta {
  key: ModuleThemeKey;
  label: string;
}

export interface BreadcrumbMeta {
  module: ModuleThemeMeta;
  title: string;
  icon: LucideIcon;
  /** The page's own address, so a detail page can link back to its list. */
  to?: string;
}

const moduleThemes: Record<NavSectionId, ModuleThemeMeta> = {
  ops: { key: "ops", label: "Operasional" },
  hr: { key: "hr", label: "HRIS" },
  mkt: { key: "mkt", label: "Marketing" },
  admin: { key: "base", label: "Admin" },
};

const baseModule: ModuleThemeMeta = { key: "base", label: "KANTOR" };

export function resolveModuleTheme(pathname: string): ModuleThemeMeta {
  if (pathname.startsWith("/operational")) return moduleThemes.ops;
  if (pathname.startsWith("/hris")) return moduleThemes.hr;
  if (pathname.startsWith("/marketing")) return moduleThemes.mkt;
  if (pathname.startsWith("/admin")) return moduleThemes.admin;
  return baseModule;
}

export function resolveBreadcrumb(pathname: string): BreadcrumbMeta {
  const location = findNavLocation(pathname);
  if (location) {
    return {
      module: moduleThemes[location.section.id],
      title: location.item.label,
      icon: location.item.icon,
      to: location.item.to,
    };
  }

  if (isNavItemActive(pathname, todayNavItem.to)) {
    return { module: baseModule, title: todayNavItem.label, icon: todayNavItem.icon, to: todayNavItem.to };
  }

  return {
    module: resolveModuleTheme(pathname),
    title: pathname.startsWith("/profile") ? "Profil Saya" : "Workspace",
    icon: pathname.startsWith("/profile") ? User : LayoutDashboard,
  };
}
