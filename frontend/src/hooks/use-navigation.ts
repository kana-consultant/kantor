import { useMemo } from "react";

import { navSections, type NavSection } from "@/lib/navigation";
import { hasModuleAccess, hasPermission } from "@/lib/rbac";
import { useAuthStore } from "@/stores/auth-store";

/** The menu as the signed-in person may see it. */
export function useNavigation(): NavSection[] {
  const session = useAuthStore((state) => state.session);

  return useMemo(() => {
    const isSuperAdmin = session?.is_super_admin ?? false;

    return navSections
      .filter((section) => hasModuleAccess(session, section.module) || (section.id === "admin" && isSuperAdmin))
      .map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          item.superAdminOnly
            ? isSuperAdmin
            : hasPermission(session, item.permission) &&
              (item.requires ?? []).every((permission) => hasPermission(session, permission)),
        ),
      }))
      .filter((section) => section.items.length > 0);
  }, [session]);
}
