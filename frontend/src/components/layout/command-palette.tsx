import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { CornerDownLeft, FolderKanban, Moon, Search, Sun, User, UserPlus, Users, type LucideIcon } from "lucide-react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useNavigation } from "@/hooks/use-navigation";
import { todayNavItem, type NavItem } from "@/lib/navigation";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { listEmployees } from "@/services/hris-employees";
import { listLeads } from "@/services/marketing-leads";
import { listProjects } from "@/services/operational-projects";
import { useSidebarStore } from "@/stores/sidebar-store";
import { useThemeStore } from "@/stores/theme-store";

interface PaletteEntry {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

interface PaletteGroup {
  label: string;
  entries: PaletteEntry[];
}

const MIN_DATA_QUERY = 2;
const DATA_DEBOUNCE_MS = 200;
const DATA_LIMIT = 5;

/** ⌘K / Ctrl K: go to any page, person, project or lead you have access to. */
export function CommandPalette() {
  const isOpen = useSidebarStore((state) => state.isPaletteOpen);
  const setOpen = useSidebarStore((state) => state.setPaletteOpen);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      const { isPaletteOpen } = useSidebarStore.getState();
      // Leave an open form alone: jumping away would drop what was typed.
      if (!isPaletteOpen && document.querySelector('[aria-modal="true"][data-state="open"]')) {
        return;
      }
      setOpen(!isPaletteOpen);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [setOpen]);

  return (
    <Dialog onOpenChange={setOpen} open={isOpen}>
      <DialogContent
        className="mt-[8vh] self-start !animate-none sm:mt-[12vh] sm:max-w-[600px]"
        size="lg"
      >
        <DialogTitle className="sr-only">Cari di KANTOR</DialogTitle>
        <DialogDescription className="sr-only">
          Ketik nama halaman, karyawan, project, atau lead, lalu tekan Enter.
        </DialogDescription>
        {isOpen ? <PaletteBody onClose={() => setOpen(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const sections = useNavigation();
  const { hasPermission } = useRBAC();
  const recentPages = useSidebarStore((state) => state.recentPages);
  const themeMode = useThemeStore((state) => state.mode);
  const toggleTheme = useThemeStore((state) => state.toggleMode);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const term = query.trim();
  const debouncedTerm = useDebounced(term, DATA_DEBOUNCE_MS);
  const canSearchData = debouncedTerm.length >= MIN_DATA_QUERY;

  const employeesQuery = useQuery({
    queryKey: ["palette", "employees", debouncedTerm],
    queryFn: () => listEmployees({ page: 1, perPage: DATA_LIMIT, search: debouncedTerm, department: "", status: "" }),
    enabled: canSearchData && hasPermission(permissions.hrisEmployeeView),
    staleTime: 30_000,
    retry: false,
  });
  const projectsQuery = useQuery({
    queryKey: ["palette", "projects", debouncedTerm],
    queryFn: () => listProjects({ page: 1, perPage: DATA_LIMIT, search: debouncedTerm, status: "", priority: "" }),
    enabled: canSearchData && hasPermission(permissions.operationalProjectView),
    staleTime: 30_000,
    retry: false,
  });
  const leadsQuery = useQuery({
    queryKey: ["palette", "leads", debouncedTerm],
    queryFn: () =>
      listLeads({
        page: 1,
        perPage: DATA_LIMIT,
        search: debouncedTerm,
        pipelineStatus: "",
        sourceChannel: "",
        campaignId: "",
        assignedTo: "",
        dateFrom: "",
        dateTo: "",
      }),
    enabled: canSearchData && hasPermission(permissions.marketingLeadsView),
    staleTime: 30_000,
    retry: false,
  });

  const isSearchingData =
    term.length >= MIN_DATA_QUERY &&
    (term !== debouncedTerm || employeesQuery.isFetching || projectsQuery.isFetching || leadsQuery.isFetching);

  const groups = useMemo<PaletteGroup[]>(() => {
    const go = (href: string) => () => {
      onClose();
      const [path, hash] = href.split("#");
      // Already on that page: the page listens for the hash, not for a push.
      if (hash && path === window.location.pathname) {
        window.location.hash = hash;
        return;
      }
      router.history.push(href);
    };

    const toPage = (item: NavItem, section?: string) => ({
      id: `page:${item.to}`,
      to: item.to,
      label: item.label,
      hint: section,
      icon: item.icon,
      haystack: `${item.label} ${section ?? ""} ${item.keywords}`.toLowerCase(),
      run: go(item.to),
    });
    const pages = [
      ...(sections.length > 0 ? [toPage(todayNavItem)] : []),
      ...sections.flatMap((section) => section.items.map((item) => toPage(item, section.label))),
    ];
    const actions = [
      {
        id: "action:profile",
        label: "Profil Saya",
        icon: User,
        haystack: "profil saya akun avatar token",
        run: go("/profile"),
      },
      {
        id: "action:theme",
        label: themeMode === "dark" ? "Pakai tema terang" : "Pakai tema gelap",
        icon: themeMode === "dark" ? Sun : Moon,
        haystack: "tema gelap terang dark light mode theme",
        run: () => {
          onClose();
          toggleTheme();
        },
      },
    ];

    if (!term) {
      const recent = recentPages
        .filter((to) => to !== window.location.pathname)
        .flatMap((to) => pages.filter((page) => page.to === to))
        .slice(0, 4);
      const rest = pages.filter((page) => !recent.includes(page));
      return [
        { label: "Terakhir dibuka", entries: recent },
        { label: "Semua halaman", entries: rest },
        { label: "Lainnya", entries: actions },
      ].filter((group) => group.entries.length > 0);
    }

    const words = term.toLowerCase().split(/\s+/);
    const matches = (haystack: string) => words.every((word) => haystack.includes(word));
    // The page's own name counts more than its keywords: "gaji" opens Slip Gaji first.
    const rank = (label: string) => {
      const name = label.toLowerCase();
      return name.startsWith(words[0] ?? "") ? 0 : words.some((word) => name.includes(word)) ? 1 : 2;
    };

    return [
      {
        label: "Halaman",
        entries: pages.filter((page) => matches(page.haystack)).sort((left, right) => rank(left.label) - rank(right.label)),
      },
      {
        label: "Karyawan",
        entries: (canSearchData ? (employeesQuery.data?.items ?? []) : []).map((employee) => ({
          id: `employee:${employee.id}`,
          label: employee.full_name,
          hint: employee.department || employee.position || employee.email,
          icon: Users,
          run: go(`/hris/employees/${employee.id}`),
        })),
      },
      {
        label: "Project",
        entries: (canSearchData ? (projectsQuery.data?.items ?? []) : []).map((project) => ({
          id: `project:${project.id}`,
          label: project.name,
          icon: FolderKanban,
          run: go(`/operational/projects/${project.id}`),
        })),
      },
      {
        label: "Lead",
        entries: (canSearchData ? (leadsQuery.data?.items ?? []) : []).map((lead) => ({
          id: `lead:${lead.id}`,
          label: lead.name,
          hint: lead.company_name ?? undefined,
          icon: UserPlus,
          run: go(`/marketing/leads#lead:${encodeURIComponent(lead.id)}`),
        })),
      },
      { label: "Lainnya", entries: actions.filter((action) => matches(action.haystack)) },
    ].filter((group) => group.entries.length > 0);
  }, [
    canSearchData,
    employeesQuery.data,
    leadsQuery.data,
    onClose,
    projectsQuery.data,
    recentPages,
    router.history,
    sections,
    term,
    themeMode,
    toggleTheme,
  ]);

  const entries = groups.flatMap((group) => group.entries);
  const safeIndex = Math.min(activeIndex, Math.max(0, entries.length - 1));
  const activeEntry = entries[safeIndex];

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [safeIndex]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || entries.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((safeIndex + 1) % entries.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((safeIndex - 1 + entries.length) % entries.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      activeEntry?.run();
    }
  };

  const optionId = (id: string) => `${listId}-${id.replace(/[^\w-]/g, "_")}`;
  let position = -1;

  return (
    <>
      <div className="flex h-12 items-center gap-3 border-b border-border px-4">
        <Search className="h-4 w-4 shrink-0 text-text-tertiary" />
        <input
          aria-activedescendant={activeEntry ? optionId(activeEntry.id) : undefined}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded="true"
          aria-label="Cari halaman, karyawan, project, atau lead"
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-base text-text-primary outline-none placeholder:text-text-tertiary"
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Cari halaman, karyawan, project, lead…"
          role="combobox"
          spellCheck={false}
          value={query}
        />
        <kbd className="hidden rounded-xs border border-border px-1.5 font-sans text-xs text-text-tertiary sm:block">Esc</kbd>
      </div>

      <div
        aria-label="Hasil"
        className="h-[min(400px,56vh)] overflow-y-auto overscroll-contain p-1.5"
        id={listId}
        ref={listRef}
        role="listbox"
      >
        {groups.map((group) => (
          <div aria-label={group.label} key={group.label} role="group">
            <p aria-hidden="true" className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-text-tertiary">
              {group.label}
            </p>
            {group.entries.map((entry) => {
              position += 1;
              const index = position;
              const isActive = index === safeIndex;
              const Icon = entry.icon;
              return (
                <button
                  aria-selected={isActive}
                  className={cn(
                    "flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm text-text-primary outline-none",
                    isActive && "bg-surface-muted",
                  )}
                  id={optionId(entry.id)}
                  key={entry.id}
                  onClick={entry.run}
                  onMouseMove={() => setActiveIndex(index)}
                  role="option"
                  tabIndex={-1}
                  type="button"
                >
                  <Icon className={cn("h-4 w-4 shrink-0", isActive ? "text-text-primary" : "text-text-tertiary")} strokeWidth={1.75} />
                  <span className="truncate">{entry.label}</span>
                  {entry.hint ? <span className="truncate text-text-tertiary">{entry.hint}</span> : null}
                  {isActive ? <CornerDownLeft className="ml-auto h-3.5 w-3.5 shrink-0 text-text-tertiary" /> : null}
                </button>
              );
            })}
          </div>
        ))}

        {entries.length === 0 ? (
          <p className="px-4 py-14 text-center text-sm text-text-secondary">
            {isSearchingData ? "Mencari…" : `Tidak ada hasil untuk “${term}”. Coba kata lain.`}
          </p>
        ) : null}
      </div>
      <p aria-live="polite" className="sr-only">
        {isSearchingData ? "Mencari" : `${entries.length} hasil`}
      </p>
    </>
  );
}

function useDebounced(value: string, delay: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timeout);
  }, [delay, value]);
  return debounced;
}
