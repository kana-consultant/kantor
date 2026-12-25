import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Clock3,
  Download,
  Eye,
  Globe2,
  PieChart as PieChartIcon,
  ShieldAlert,
  ShieldCheck,
  Users2,
  Pencil,
  Trash2,
  PlugZap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BreakdownBars } from "@/components/shared/chart-parts";
import { ViewTabs } from "@/components/shared/view-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { Drawer, DrawerBody, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/shared/drawer";
import { EmptyState } from "@/components/shared/empty-state";
import { PermissionGate } from "@/components/shared/permission-gate";
import { ReminderSettingsCard } from "@/components/tracker-reminder/reminder-settings-card";
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { useRBAC } from "@/hooks/use-rbac";
import { chartAxis, chartBarCursor, chartBarSize, chartGrid, chartSeries, chartTooltip } from "@/lib/chart-theme";
import { env } from "@/lib/env";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/date";
import { humanizeValue } from "@/lib/status-label";
import {
  trackerKeys,
  bulkClassifyObservedTrackerDomains,
  createTrackerDomain,
  deleteTrackerDomain,
  downloadTrackerExtension,
  getTrackerExtensionStatus,
  getMyTrackerActivity,
  getTeamTrackerActivity,
  getTrackerConsent,
  getTrackerSummary,
  getTrackerUserActivity,
  listObservedTrackerDomains,
  listTrackerConsents,
  listTrackerDomains,
  revokeTrackerConsent,
  updateTrackerDomain,
} from "@/services/operational-tracker";
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
} from "@/services/personal-access-tokens";
import { toast } from "@/stores/toast-store";
import type {
  DomainCategory,
  TrackerActivityOverview,
  TrackerConsentAudit,
  TrackerDailySummary,
  TrackerObservedDomain,
  TrackerTeamOverview,
  TrackerUserSummary,
} from "@/types/tracker";
const TRACKER_WEB_SOURCE = "KANTOR_WEB_APP";

const EXTENSION_PAT_NAME = "Activity Tracker Extension";

// The browser extension authenticates with a long-lived Personal Access Token
// rather than the 15-minute web access JWT. The extension cannot renew a short
// token: its POST /auth/refresh runs cross-site from a chrome-extension context,
// so the SameSite=Lax, host-only refresh cookie is never attached and refresh
// always fails — which dropped the tracker offline every ~15 minutes. A PAT does
// not expire on that cadence, so the extension never hits the broken refresh
// path. We rotate (revoke any prior extension PAT) so each browser sync leaves
// exactly one active extension token.
async function issueExtensionToken(): Promise<string> {
  try {
    const existing = await listPersonalAccessTokens();
    await Promise.all(
      existing
        .filter((token) => token.name === EXTENSION_PAT_NAME)
        .map((token) => revokePersonalAccessToken(token.id).catch(() => undefined)),
    );
  } catch {
    // Listing/revoking is best-effort cleanup; never block issuing a fresh token.
  }

  const created = await createPersonalAccessToken({
    name: EXTENSION_PAT_NAME,
    expires_in_days: 365,
    scope: "tracker",
  });
  return created.token;
}

// A content script from a previous extension build keeps running in the page
// after the extension updates/reloads; its runtime handle is then dead, so calls
// throw either "Extension context invalidated" or "Cannot read properties of
// undefined (reading 'sendMessage')". Reframe both into an actionable message.
function describeExtensionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/context invalidated/i.test(message) || /sendMessage/i.test(message)) {
    return "Extension perlu dipasang ulang: hapus extension lama, download & pasang versi terbaru (Download Chrome/Firefox), refresh halaman ini, lalu klik Sinkronkan Browser.";
  }
  return message || "Gagal menghubungkan extension tracker";
}
const TRACKER_EXTENSION_SOURCE = "KANTOR_TRACKER_EXTENSION";
const DOMAIN_CATEGORY_OPTIONS = [
  { value: "development", label: "Pengembangan" },
  { value: "documentation", label: "Dokumentasi" },
  { value: "communication", label: "Komunikasi" },
  { value: "design", label: "Desain" },
  { value: "social_media", label: "Media sosial" },
  { value: "entertainment", label: "Hiburan" },
  { value: "other", label: "Lainnya" },
  { value: "uncategorized", label: "Tanpa kategori" },
];

export const Route = createFileRoute("/_authenticated/operational/tracker")({
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalTrackerView);
  },
  component: OperationalTrackerPage,
});

function OperationalTrackerPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { hasPermission } = useRBAC();
  const canViewTeam = hasPermission(permissions.operationalTrackerViewTeam);
  const canAuditConsent = hasPermission(permissions.operationalTrackerViewTeam);
  const canManageDomains = hasPermission(permissions.operationalTrackerDomainManage);
  const canManageReminder = hasPermission(permissions.operationalTrackerReminderManage);

  const today = formatDateInput(new Date());
  const [activeTab, setActiveTab] = useState<"setup" | "my" | "team">("setup");
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(today);
  const [teamUserFilter, setTeamUserFilter] = useState("");
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<DomainCategory | null>(null);
  const [deletingDomain, setDeletingDomain] = useState<DomainCategory | null>(null);
  const [selectedUser, setSelectedUser] = useState<TrackerUserSummary | null>(null);
  const [extensionInstalled, setExtensionInstalled] = useState<boolean | null>(null);
  const [isConnectingExtension, setIsConnectingExtension] = useState(false);
  const [isDownloadingExtension, setIsDownloadingExtension] = useState(false);
  const [domainForm, setDomainForm] = useState({
    domainPattern: "",
    category: "development",
    isProductive: true,
  });
  const [observedDomainSearch, setObservedDomainSearch] = useState("");
  const [selectedObservedDomains, setSelectedObservedDomains] = useState<string[]>([]);
  const [domainManagementTab, setDomainManagementTab] = useState<"observed" | "rules">("observed");
  const pendingExtensionRequests = useRef<
    Map<string, { resolve: (value: unknown) => void; reject: (reason?: unknown) => void; timeoutId: number }>
  >(new Map());

  const consentQuery = useQuery({
    queryKey: trackerKeys.consent(),
    queryFn: getTrackerConsent,
  });
  const extensionStatusQuery = useQuery({
    queryKey: trackerKeys.extensionStatus(),
    queryFn: getTrackerExtensionStatus,
  });
  const myActivityQuery = useQuery({
    queryKey: trackerKeys.myActivity(dateFrom, dateTo),
    queryFn: () => getMyTrackerActivity(dateFrom, dateTo),
  });
  const summaryQuery = useQuery({
    queryKey: trackerKeys.summary(today),
    queryFn: () => getTrackerSummary(today),
    enabled: canViewTeam,
  });
  const consentAuditQuery = useQuery({
    queryKey: trackerKeys.consents(),
    queryFn: listTrackerConsents,
    enabled: canAuditConsent && activeTab === "team",
    refetchInterval: (query) =>
      !query.state.error && canAuditConsent && activeTab === "team" ? 5_000 : false,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const teamActivityQuery = useQuery({
    queryKey: trackerKeys.teamActivity(dateFrom, dateTo, teamUserFilter || undefined),
    queryFn: () => getTeamTrackerActivity(dateFrom, dateTo, teamUserFilter || undefined),
    enabled: canViewTeam,
    refetchInterval: (query) =>
      !query.state.error && canViewTeam && activeTab === "team" ? 5_000 : false,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const userDetailQuery = useQuery({
    queryKey: trackerKeys.userActivity(selectedUser?.user_id ?? "", dateFrom, dateTo),
    queryFn: () => getTrackerUserActivity(selectedUser!.user_id, dateFrom, dateTo),
    enabled: Boolean(selectedUser),
  });
  const domainsQuery = useQuery({
    queryKey: trackerKeys.domains(),
    queryFn: listTrackerDomains,
    enabled: canManageDomains && domainModalOpen,
  });
  const observedDomainsQuery = useQuery({
    queryKey: trackerKeys.observedDomains(),
    queryFn: listObservedTrackerDomains,
    enabled: canManageDomains && domainModalOpen,
  });
  const filteredObservedDomains = useMemo(() => {
    const keyword = observedDomainSearch.trim().toLowerCase();
    const items = observedDomainsQuery.data ?? [];
    if (!keyword) {
      return items;
    }
    return items.filter((item) => {
      const searchable = [item.domain, item.category, item.rule_source, item.matched_pattern ?? ""]
        .join(" ")
        .toLowerCase();
      return searchable.includes(keyword);
    });
  }, [observedDomainSearch, observedDomainsQuery.data]);
  const selectedObservedDomainSet = useMemo(() => new Set(selectedObservedDomains), [selectedObservedDomains]);
  const allVisibleObservedDomainsSelected =
    filteredObservedDomains.length > 0 && filteredObservedDomains.every((item) => selectedObservedDomainSet.has(item.domain));

  useEffect(() => {
    if (!consentQuery.isLoading && consentQuery.data?.consented && extensionInstalled !== false) {
      setActiveTab((current) => (current === "setup" ? "my" : current));
    }
  }, [consentQuery.data?.consented, consentQuery.isLoading, extensionInstalled]);

  const revokeConsentMutation = useMutation({
    mutationFn: revokeTrackerConsent,
    onSuccess: async () => {
      toast.warning("Izin tracking dicabut", "Extension tracker harus meminta izin lagi sebelum mengirim heartbeat.");
      await queryClient.invalidateQueries({ queryKey: trackerKeys.consent() });
      await queryClient.invalidateQueries({ queryKey: trackerKeys.consents() });
    },
  });
  const saveDomainMutation = useMutation({
    mutationFn: () =>
      editingDomain
        ? updateTrackerDomain(editingDomain.id, {
            domain_pattern: domainForm.domainPattern,
            category: domainForm.category,
            is_productive: domainForm.isProductive,
          })
        : createTrackerDomain({
            domain_pattern: domainForm.domainPattern,
            category: domainForm.category,
            is_productive: domainForm.isProductive,
          }),
    onSuccess: async () => {
      toast.success(editingDomain ? "Rule domain diperbarui" : "Rule domain ditambahkan");
      setEditingDomain(null);
      resetDomainForm();
      await queryClient.invalidateQueries({ queryKey: ["operational", "tracker"] });
    },
    onError: () => {
      toast.error("Gagal menyimpan rule domain tracker");
    },
  });
  const deleteDomainMutation = useMutation({
    mutationFn: (domainId: string) => deleteTrackerDomain(domainId),
    onSuccess: async () => {
      toast.success("Rule domain dihapus");
      setDeletingDomain(null);
      await queryClient.invalidateQueries({ queryKey: ["operational", "tracker"] });
    },
    onError: () => {
      toast.error("Gagal menghapus rule domain tracker");
    },
  });
  const bulkClassifyObservedDomainsMutation = useMutation({
    mutationFn: ({ isProductive }: { isProductive: boolean }) =>
      bulkClassifyObservedTrackerDomains({
        domains: selectedObservedDomains,
        is_productive: isProductive,
      }),
    onSuccess: async (result, variables) => {
      toast.success(
        variables.isProductive ? "Domain ditandai produktif" : "Domain ditandai tidak produktif",
        `${result.updated_count} domain ter-track berhasil diperbarui.`,
      );
      setSelectedObservedDomains([]);
      await queryClient.invalidateQueries({ queryKey: ["operational", "tracker"] });
    },
    onError: () => {
      toast.error("Gagal memperbarui domain ter-track");
    },
  });

  useEffect(() => {
    const pendingRequests = pendingExtensionRequests.current;

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== window || !event.data || typeof event.data !== "object") {
        return;
      }

      const data = event.data as {
        source?: string;
        type?: string;
        requestId?: string;
        success?: boolean;
        error?: string;
        payload?: unknown;
      };

      if (data.source !== TRACKER_EXTENSION_SOURCE) {
        return;
      }

      if (data.type === "KANTOR_TRACKER_READY") {
        setExtensionInstalled(true);
        return;
      }

      if (data.type === "KANTOR_TRACKER_RESULT" && data.requestId) {
        const pending = pendingRequests.get(data.requestId);
        if (!pending) {
          return;
        }

        // A stale/orphaned content script (dead runtime after an extension
        // update) posts an error like "context invalidated" or "reading
        // 'sendMessage'". Ignore it and keep the request pending so a fresh
        // content-script instance can still resolve it; the timeout is the
        // fallback if none does. This is what makes duplicated content scripts
        // (old + new in the same page) not surface a spurious error.
        if (!data.success && /context invalidated|sendMessage/i.test(data.error || "")) {
          return;
        }

        window.clearTimeout(pending.timeoutId);
        pendingRequests.delete(data.requestId);

        if (data.success) {
          pending.resolve(data.payload);
        } else {
          pending.reject(new Error(data.error || "Aksi extension gagal"));
        }
      }
    };

    window.addEventListener("message", handleMessage);
    const pingTimeout = window.setTimeout(() => {
      setExtensionInstalled((current) => current ?? false);
    }, 1500);
    window.postMessage({ source: TRACKER_WEB_SOURCE, type: "KANTOR_TRACKER_PING" }, window.location.origin);

    return () => {
      window.removeEventListener("message", handleMessage);
      window.clearTimeout(pingTimeout);
      for (const pending of pendingRequests.values()) {
        window.clearTimeout(pending.timeoutId);
      }
      pendingRequests.clear();
    };
  }, []);

  const trackerApiBaseUrl = useMemo(() => {
    try {
      return new URL(env.VITE_API_BASE_URL, window.location.origin).toString();
    } catch {
      return `${window.location.origin}/api/v1`;
    }
  }, []);

  const teamUsers = useMemo(() => teamActivityQuery.data?.users ?? [], [teamActivityQuery.data?.users]);
  const stackedCategoryKeys = useMemo(() => {
    const categories = new Set<string>();
    for (const user of teamUsers) {
      for (const key of Object.keys(user.category_breakdown || {})) {
        categories.add(key);
      }
    }
    return Array.from(categories);
  }, [teamUsers]);
  const stackedTeamData = teamUsers.map((user) => ({
    user_name: user.user_name,
    ...user.category_breakdown,
  }));

  async function requestExtensionAction(type: string) {
    if (!session?.tokens.access_token) {
      throw new Error("Sesi KANTOR tidak ditemukan. Login ulang lalu coba lagi.");
    }

    const extensionToken = await issueExtensionToken();

    const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

    return new Promise<unknown>((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        pendingExtensionRequests.current.delete(requestId);
        setExtensionInstalled(false);
        reject(new Error("Extension belum terdeteksi. Buka tab Setup Tracker untuk langkah pemasangan, lalu coba lagi."));
      }, 2500);

      pendingExtensionRequests.current.set(requestId, { resolve, reject, timeoutId });
      window.postMessage(
        {
          source: TRACKER_WEB_SOURCE,
          type,
          requestId,
          payload: {
            apiBaseUrl: trackerApiBaseUrl,
            dashboardUrl: window.location.href,
            token: extensionToken,
          },
        },
        window.location.origin,
      );
    });
  }

  async function handleExtensionConnect(enableTracking: boolean) {
    setIsConnectingExtension(true);
    try {
      await requestExtensionAction(enableTracking ? "KANTOR_TRACKER_ENABLE" : "KANTOR_TRACKER_CONNECT");
      setExtensionInstalled(true);
      if (enableTracking) {
        toast.success("Tracker aktif di browser ini", "Extension sudah terhubung dan consent tracker langsung diaktifkan.");
        setConsentDialogOpen(false);
        await queryClient.invalidateQueries({ queryKey: trackerKeys.consent() });
        await queryClient.invalidateQueries({ queryKey: trackerKeys.consents() });
      } else {
        toast.success("Extension tersambung", "Browser ini sudah terhubung ke KANTOR Tracker.");
      }
    } catch (error) {
      toast.error(describeExtensionError(error));
    } finally {
      setIsConnectingExtension(false);
    }
  }

  async function handleExtensionDownload(browser: "chrome" | "firefox" = "chrome") {
    setIsDownloadingExtension(true);
    try {
      const result = await downloadTrackerExtension(browser);
      const url = window.URL.createObjectURL(result.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename || "kantor-activity-tracker.zip";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
      toast.success(
        "Extension berhasil diunduh",
        browser === "firefox"
          ? "Extract ZIP, lalu pasang lewat about:debugging → Load Temporary Add-on (pilih manifest.json)."
          : "Extract file ZIP lalu pasang extension lewat chrome://extensions.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal mengunduh extension tracker");
    } finally {
      setIsDownloadingExtension(false);
    }
  }

  const topDomainColumns: Array<DataTableColumn<TrackerActivityOverview["top_domains"][number]>> = [
    {
      id: "domain",
      header: "Domain",
      accessor: "domain",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{row.domain}</span>,
    },
    {
      id: "category",
      header: "Kategori",
      accessor: "category",
      sortable: true,
      cell: (row) => formatDomainCategoryLabel(row.category),
    },
    {
      id: "productive",
      header: "Produktivitas",
      cell: (row) => <StatusBadge status={row.is_productive ? "productive" : "unproductive"} />,
    },
    {
      id: "duration",
      header: "Durasi",
      sortable: true,
      numeric: true,
      cell: (row) => <span className="tabular-nums">{formatDuration(row.duration_seconds)}</span>,
    },
    {
      id: "percentage",
      header: "Persentase",
      sortable: true,
      numeric: true,
      cell: (row) => <span className="tabular-nums">{formatPercent(row.percentage)}</span>,
    },
  ];

  const teamColumns: Array<DataTableColumn<TrackerUserSummary>> = [
    {
      id: "user_name",
      header: "Nama",
      accessor: "user_name",
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-semibold text-text-primary">{row.user_name}</p>
          <p className="text-xs text-text-secondary">{row.top_domain || "Belum ada domain dominan"}</p>
        </div>
      ),
    },
    {
      id: "active_seconds",
      header: "Aktif",
      sortable: true,
      numeric: true,
      cell: (row) => <span className="tabular-nums">{formatDuration(row.active_seconds)}</span>,
    },
    {
      id: "idle_seconds",
      header: "Idle",
      sortable: true,
      numeric: true,
      cell: (row) => <span className="tabular-nums">{formatDuration(row.idle_seconds)}</span>,
    },
    {
      id: "productivity_score",
      header: "Produktivitas",
      sortable: true,
      numeric: true,
      cell: (row) => <span className="tabular-nums">{formatPercent(row.productivity_score)}</span>,
    },
    {
      id: "top_domain",
      header: "Domain teratas",
      accessor: "top_domain",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{row.top_domain || "-"}</span>,
    },
  ];

  const domainColumns: Array<DataTableColumn<DomainCategory>> = [
    {
      id: "domain_pattern",
      header: "Domain",
      accessor: "domain_pattern",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{row.domain_pattern}</span>,
    },
    {
      id: "category",
      header: "Kategori",
      accessor: "category",
      sortable: true,
      cell: (row) => formatDomainCategoryLabel(row.category),
    },
    {
      id: "is_productive",
      header: "Produktivitas",
      sortable: true,
      cell: (row) => <StatusBadge status={row.is_productive ? "productive" : "unproductive"} />,
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (row) => (
        <div className="flex justify-end gap-1">
          <Button
            size="icon"
            type="button"
            variant="ghost"
            onClick={(event) => {
              event.stopPropagation();
              setEditingDomain(row);
              setDomainManagementTab("rules");
              setDomainForm({
                domainPattern: row.domain_pattern,
                category: row.category,
                isProductive: row.is_productive,
              });
              setDomainModalOpen(true);
            }}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            type="button"
            variant="ghost"
            className="text-error hover:text-error"
            onClick={(event) => {
              event.stopPropagation();
              setDeletingDomain(row);
            }}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  const consentAuditColumns: Array<DataTableColumn<TrackerConsentAudit>> = [
    {
      id: "user_name",
      header: "Pengguna",
      accessor: "user_name",
      sortable: true,
      cell: (row) => (
        <div>
          <p className="font-semibold text-text-primary">{row.user_name}</p>
          <p className="text-xs text-text-secondary">{row.user_email}</p>
        </div>
      ),
    },
    {
      id: "consented",
      header: "Status",
      sortable: true,
      cell: (row) => <StatusBadge status={row.consented ? "active" : "inactive"} />,
    },
    {
      id: "consented_at",
      header: "Aktif Sejak",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{formatDateTime(row.consented_at)}</span>,
    },
    {
      id: "client_context",
      header: "Versi & zona waktu",
      cell: (row) => (
        <div className="space-y-1">
          <p className="font-mono text-xs text-text-primary">
            {row.tracker_extension_version ? `v${row.tracker_extension_version}` : "Belum lapor versi"}
          </p>
          <p className="text-xs text-text-secondary">{row.browser_timezone || "Belum ada zona waktu cadangan"}</p>
          <p className="text-xs text-text-secondary">
            {row.tracker_extension_reported_at
              ? `Lapor ${formatDateTime(row.tracker_extension_reported_at)}`
              : "Menunggu metadata extension"}
          </p>
        </div>
      ),
    },
    {
      id: "revoked_at",
      header: "Dicabut",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{formatDateTime(row.revoked_at)}</span>,
    },
    {
      id: "last_activity_at",
      header: "Aktivitas Terakhir",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{formatDateTime(row.last_activity_at)}</span>,
    },
    {
      id: "ip_address",
      header: "IP",
      sortable: true,
      cell: (row) => <span className="font-mono text-sm">{row.ip_address || "-"}</span>,
    },
  ];

  if (consentQuery.isLoading && myActivityQuery.isLoading) {
    return <OverviewSkeleton />;
  }

  const consented = Boolean(consentQuery.data?.consented);
  const isExtensionReady = extensionInstalled === true;
  const trackerReady = consented && isExtensionReady;
  const browserTimezone = session?.user.browser_timezone ?? null;
  const extensionVersion = session?.user.tracker_extension_version ?? null;
  const extensionReportedAt = session?.user.tracker_extension_reported_at ?? null;

  return (
    <div className="space-y-6">
      {extensionStatusQuery.data?.needs_update ? (
        <div className="flex flex-col gap-3 rounded-md border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-text-primary">
            <p className="font-semibold">Versi extension baru tersedia (v{extensionStatusQuery.data.latest_version}).</p>
            <p className="text-text-secondary">
              Extension kamu (v{extensionStatusQuery.data.reported_version || "?"}) sudah usang. Download & pasang ulang
              versi terbaru, lalu klik "Sinkronkan Browser" untuk menghubungkan kembali.
            </p>
          </div>
          <Button type="button" onClick={() => void handleExtensionDownload()} disabled={isDownloadingExtension}>
            <Download className="h-4 w-4" />
            {isDownloadingExtension ? "Mengunduh..." : "Download versi terbaru"}
          </Button>
        </div>
      ) : null}
      <PageHeader
        description="Pantau waktu aktif, idle, kategori aktivitas, dan domain dominan yang dikirim dari Chrome extension KANTOR."
        title="Activity Tracker"
      >
        <Button type="button" variant="outline" onClick={() => void handleExtensionDownload("chrome")} disabled={isDownloadingExtension}>
          <Download className="h-4 w-4" />
          {isDownloadingExtension ? "Mengunduh..." : "Download (Chrome)"}
        </Button>
        <Button type="button" variant="outline" onClick={() => void handleExtensionDownload("firefox")} disabled={isDownloadingExtension}>
          <Download className="h-4 w-4" />
          Download (Firefox)
        </Button>
        <Button
          type="button"
          variant={isExtensionReady ? "outline" : "secondary"}
          onClick={() => void handleExtensionConnect(false)}
          disabled={isConnectingExtension}
        >
          {isExtensionReady ? <CheckCircle2 className="h-4 w-4" /> : <PlugZap className="h-4 w-4" />}
          {isConnectingExtension ? "Mengecek..." : isExtensionReady ? "Sinkronkan Browser" : "Cek Extension"}
        </Button>
        {isExtensionReady || consented ? (
          <Button
            type="button"
            variant={consented ? "outline" : "default"}
            onClick={() => (consented ? setConsentDialogOpen(true) : void handleExtensionConnect(true))}
            disabled={isConnectingExtension}
          >
            <ShieldCheck className="h-4 w-4" />
            {consented ? "Izin Tracking" : "Aktifkan Tracking"}
          </Button>
        ) : null}
        {canManageDomains ? (
          <Button
            type="button"
            onClick={() => {
              resetDomainManagementState();
              setDomainModalOpen(true);
            }}
          >
            <Globe2 className="h-4 w-4" />
            Kelola Domain
          </Button>
        ) : null}
      </PageHeader>

      {!trackerReady ? (
        <div className="rounded-xl bg-ops-light p-4 sm:px-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-sm font-semibold text-text-primary">Tracker browser belum siap dipakai</p>
              <p className="mt-1 text-sm text-text-secondary">
                Gunakan tab <strong>Setup Tracker</strong> untuk melihat langkah pemasangan extension, mengecek browser,
                lalu menyalakan izin tracking dengan urutan yang benar.
              </p>
            </div>
            <Button type="button" onClick={() => setActiveTab("setup")}>
              <PlugZap className="h-4 w-4" />
              Buka Setup Tracker
            </Button>
          </div>
        </div>
      ) : null}

      <ViewTabs
        label="Bagian Activity Tracker"
        onChange={setActiveTab}
        options={[
          { value: "setup", label: "Setup Tracker" },
          { value: "my", label: "Aktivitas saya" },
          ...(hasPermission(permissions.operationalTrackerViewTeam) ? [{ value: "team" as const, label: "Aktivitas tim" }] : []),
        ]}
        value={activeTab}
      />

      {activeTab !== "setup" ? (
        <div className="grid gap-3 sm:max-w-2xl sm:grid-cols-3">
          <label className="flex-1 text-sm font-medium text-text-primary">
            Dari tanggal
            <Input className="mt-1.5" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </label>
          <label className="flex-1 text-sm font-medium text-text-primary">
            Sampai tanggal
            <Input className="mt-1.5" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </label>
          {activeTab === "team" && canViewTeam ? (
            <label className="flex-1 text-sm font-medium text-text-primary">
              Filter karyawan
              <select
                className="mt-1.5 h-9 w-full rounded-lg border border-border-strong bg-input px-3 text-sm text-text-primary outline-none focus:border-module focus:shadow-field"
                value={teamUserFilter}
                onChange={(event) => setTeamUserFilter(event.target.value)}
              >
                <option value="">Semua pengguna</option>
                {teamActivityQuery.data?.users.map((user) => (
                  <option key={user.user_id} value={user.user_id}>
                    {user.user_name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {activeTab === "setup" ? (
        <div className="space-y-6">
          <TrackerSetupTab
            consented={consented}
            extensionInstalled={extensionInstalled}
            isConnectingExtension={isConnectingExtension}
            isDownloadingExtension={isDownloadingExtension}
            onDownloadExtension={() => void handleExtensionDownload()}
            onCheckExtension={() => void handleExtensionConnect(false)}
            onEnableTracking={() => void handleExtensionConnect(true)}
            onOpenConsent={() => setConsentDialogOpen(true)}
            showAdminAuditHint={canAuditConsent}
            browserTimezone={browserTimezone}
            extensionVersion={extensionVersion}
            extensionReportedAt={extensionReportedAt}
          />
          {canManageReminder ? <ReminderSettingsCard /> : null}
        </div>
      ) : activeTab === "my" ? (
        <MyActivityTab data={myActivityQuery.data} isLoading={myActivityQuery.isLoading} topDomainColumns={topDomainColumns} />
      ) : (
        <PermissionGate
          permission={permissions.operationalTrackerViewTeam}
          fallback={
            <EmptyState
              icon={Users2}
              title="Akses aktivitas tim tidak tersedia"
              description="Halaman ini hanya bisa dibuka manager atau admin operasional."
            />
          }
        >
          <TeamActivityTab
            columns={teamColumns}
            consentAuditColumns={consentAuditColumns}
            consentAuditItems={consentAuditQuery.data}
            data={teamActivityQuery.data}
            isLoading={teamActivityQuery.isLoading || summaryQuery.isLoading || consentAuditQuery.isLoading}
            stackedCategoryKeys={stackedCategoryKeys}
            stackedTeamData={stackedTeamData}
            summary={summaryQuery.data}
            onSelectUser={setSelectedUser}
            showConsentAudit={canAuditConsent}
          />
        </PermissionGate>
      )}

      <Dialog open={consentDialogOpen} onOpenChange={setConsentDialogOpen}>
        <DialogContent size="md">
          <DialogHeader className="flex items-start justify-between gap-4">
            <div>
              <DialogTitle>Izin Tracking Browser</DialogTitle>
              <DialogDescription>
                Tombol ini dipakai untuk menyalakan atau mematikan izin extension mengirim data aktivitas browser ke dashboard KANTOR.
              </DialogDescription>
            </div>
            <DialogClose />
          </DialogHeader>
          <DialogBody className="space-y-4 text-sm leading-6 text-text-secondary">
            <p>Izin tracking bukan untuk memasang extension. Extension tetap harus terpasang dulu di browser Chrome.</p>
            <p>Setelah extension terpasang, tombol ini menentukan apakah browser boleh mengirim domain aktif, judul tab, waktu aktif, dan idle ke sistem.</p>
            <p>Jika izin dimatikan, extension tetap ada di browser tetapi heartbeat baru akan ditolak sampai Anda menyalakannya lagi.</p>
            <p>Extension tidak merekam halaman internal browser seperti <code>chrome://</code> atau domain yang Anda masukkan ke daftar excluded.</p>
          </DialogBody>
          <DialogFooter>
            {consentQuery.data?.consented ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => revokeConsentMutation.mutate()}
                disabled={revokeConsentMutation.isPending}
              >
                {revokeConsentMutation.isPending ? "Mematikan..." : "Matikan Tracking"}
              </Button>
            ) : isExtensionReady ? (
              <>
                <Button
                  type="button"
                  onClick={() => void handleExtensionConnect(true)}
                  disabled={isConnectingExtension}
                >
                  {isConnectingExtension ? "Mengaktifkan..." : "Aktifkan Tracking"}
                </Button>
              </>
            ) : (
              <Button type="button" onClick={() => setActiveTab("setup")}>
                Buka Setup Tracker
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={domainModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeDomainManagementModal();
          }
        }}
      >
        <DialogContent size="xl">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <DialogHeader className="flex items-start justify-between gap-4">
              <div>
                <DialogTitle>Kelola Domain Tracker</DialogTitle>
                <DialogDescription>
                  Pilih beberapa domain untuk diubah sekaligus, atau buka tab Rule manual untuk mengatur satu per satu.
                </DialogDescription>
              </div>
              <DialogClose />
            </DialogHeader>
            <div className="border-b border-border px-4 py-3 sm:px-6">
              <div className="inline-flex rounded-full border border-border bg-surface-muted/70 p-1">
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition",
                    domainManagementTab === "observed"
                      ? "bg-surface text-text-primary shadow-sm"
                      : "text-text-secondary hover:text-text-primary",
                  )}
                  onClick={() => setDomainManagementTab("observed")}
                >
                  Domain Ter-track
                  <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-text-secondary">
                    {observedDomainsQuery.data?.length ?? 0}
                  </span>
                </button>
                <button
                  type="button"
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-semibold transition",
                    domainManagementTab === "rules"
                      ? "bg-surface text-text-primary shadow-sm"
                      : "text-text-secondary hover:text-text-primary",
                  )}
                  onClick={() => setDomainManagementTab("rules")}
                >
                  Rule manual
                  <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-text-secondary">
                    {domainsQuery.data?.length ?? 0}
                  </span>
                </button>
              </div>
            </div>
            <DialogBody className="space-y-6">
              {domainManagementTab === "observed" ? (
                <section className="space-y-4 rounded-2xl border border-border/70 bg-surface p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-text-primary">Semua domain yang sudah ter-track</p>
                    <p className="text-sm leading-6 text-text-secondary">
                      Daftar ini berasal dari data tracker yang pernah masuk. Tombol di bawah membuat rule khusus untuk domain yang dipilih.
                    </p>
                  </div>
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                    <Input
                      className="xl:max-w-sm"
                      placeholder="Cari domain, kategori, atau sumber rule..."
                      value={observedDomainSearch}
                      onChange={(event) => setObservedDomainSearch(event.target.value)}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-text-secondary">
                        {selectedObservedDomains.length} dipilih
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={toggleAllObservedDomains}
                        disabled={filteredObservedDomains.length === 0}
                      >
                        {allVisibleObservedDomainsSelected ? "Batal pilih semua hasil" : "Pilih semua hasil"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={selectedObservedDomains.length === 0 || bulkClassifyObservedDomainsMutation.isPending}
                        onClick={() => bulkClassifyObservedDomainsMutation.mutate({ isProductive: true })}
                      >
                        Tandai produktif
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={selectedObservedDomains.length === 0 || bulkClassifyObservedDomainsMutation.isPending}
                        onClick={() => bulkClassifyObservedDomainsMutation.mutate({ isProductive: false })}
                      >
                        Tandai tidak produktif
                      </Button>
                    </div>
                  </div>
                  {observedDomainsQuery.isLoading ? (
                    <div className="rounded-2xl border border-border/70 bg-surface-muted/50 px-4 py-8 text-center text-sm text-text-secondary">
                      Memuat domain yang sudah ter-track...
                    </div>
                  ) : filteredObservedDomains.length === 0 ? (
                    <EmptyState
                      icon={Globe2}
                      title="Belum ada domain tracker"
                      description="Domain baru akan muncul di sini setelah extension mengirim aktivitas browser ke sistem."
                    />
                  ) : (
                    <div className="overflow-hidden rounded-2xl border border-border/70">
                      <div className="hidden grid-cols-[36px_minmax(0,1.7fr)_160px_150px_130px_170px] gap-3 border-b border-border bg-surface-muted/60 px-4 py-3 text-xs font-medium text-text-secondary md:grid">
                        <span />
                        <span>Domain</span>
                        <span>Kategori</span>
                        <span>Produktivitas</span>
                        <span>Sumber Rule</span>
                        <span>Terakhir Dilihat</span>
                      </div>
                      <div className="max-h-[420px] overflow-y-auto">
                        {filteredObservedDomains.map((item) => {
                          const isSelected = selectedObservedDomainSet.has(item.domain);
                          return (
                            <label key={item.domain} className="block border-t border-border/70 first:border-t-0">
                              <div className="flex items-start gap-3 px-4 py-4">
                                <input
                                  className="mt-1 h-4 w-4 rounded border-border"
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleObservedDomainSelection(item.domain)}
                                />
                                <div className="grid flex-1 gap-3 md:grid-cols-[minmax(0,1.7fr)_160px_150px_130px_170px]">
                                  <div className="min-w-0">
                                    <p className="truncate font-mono text-sm text-text-primary">{item.domain}</p>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                                      <span>{item.entry_count} entry</span>
                                      <span aria-hidden="true">•</span>
                                      <span>{formatDuration(item.total_duration_seconds)}</span>
                                      {item.matched_pattern ? (
                                        <>
                                          <span aria-hidden="true">•</span>
                                          <span className="font-mono">match: {item.matched_pattern}</span>
                                        </>
                                      ) : null}
                                    </div>
                                  </div>
                                  <div>
                                    <p className="text-xs font-medium text-text-tertiary md:hidden">Kategori</p>
                                    <p className="text-sm text-text-primary">{formatDomainCategoryLabel(item.category)}</p>
                                  </div>
                                  <div>
                                    <p className="text-xs font-medium text-text-tertiary md:hidden">Produktivitas</p>
                                    <StatusBadge status={item.is_productive ? "productive" : "unproductive"} />
                                  </div>
                                  <div>
                                    <p className="text-xs font-medium text-text-tertiary md:hidden">Sumber Rule</p>
                                    <span
                                      className={cn(
                                        "inline-flex rounded-full px-2.5 py-1 text-xs font-medium ",
                                        getObservedDomainRuleSourceClass(item.rule_source),
                                      )}
                                    >
                                      {formatObservedDomainRuleSource(item.rule_source)}
                                    </span>
                                  </div>
                                  <div>
                                    <p className="text-xs font-medium text-text-tertiary md:hidden">Terakhir Dilihat</p>
                                    <p className="text-sm text-text-primary">{formatDateTime(item.last_seen_at)}</p>
                                  </div>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <form
                  id="tracker-domain-rule-form"
                  className="space-y-6"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!domainForm.domainPattern.trim()) {
                      return;
                    }
                    saveDomainMutation.mutate();
                  }}
                >
                  <section className="space-y-4 rounded-2xl border border-border/70 bg-surface p-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-text-primary">{editingDomain ? "Edit rule domain" : "Tambah rule domain"}</p>
                      <p className="text-sm leading-6 text-text-secondary">
                        Rule manual dipakai untuk memberi kategori tetap ke domain tertentu. Exact rule di sini akan meng-override pattern yang lebih umum.
                      </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
                      <label className="text-sm font-medium text-text-primary">
                        Pola domain
                        <Input
                          className="mt-1.5"
                          placeholder="contoh: github.com atau docs.google.com"
                          value={domainForm.domainPattern}
                          onChange={(event) => setDomainForm((current) => ({ ...current, domainPattern: event.target.value }))}
                        />
                      </label>
                      <label className="text-sm font-medium text-text-primary">
                        Kategori
                        <Select
                          aria-label="Kategori domain"
                          className="mt-1.5"
                          onValueChange={(value) => setDomainForm((current) => ({ ...current, category: value }))}
                          options={DOMAIN_CATEGORY_OPTIONS}
                          value={domainForm.category}
                        />
                      </label>
                    </div>
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <label className="inline-flex items-center gap-3 text-sm font-medium text-text-primary">
                        <input
                          className="h-4 w-4 rounded border-border"
                          type="checkbox"
                          checked={domainForm.isProductive}
                          onChange={(event) => setDomainForm((current) => ({ ...current, isProductive: event.target.checked }))}
                        />
                        Tandai sebagai domain produktif
                      </label>
                      {editingDomain ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setEditingDomain(null);
                            resetDomainForm();
                          }}
                        >
                          Batal edit
                        </Button>
                      ) : null}
                    </div>
                  </section>
                  <section className="space-y-4 rounded-2xl border border-border/70 bg-surface p-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-text-primary">Rules manual aktif</p>
                      <p className="text-sm leading-6 text-text-secondary">
                        Exact rule di bawah akan diprioritaskan saat sistem mengklasifikasikan domain tracker baru.
                      </p>
                    </div>
                    <DataTable
                      columns={domainColumns}
                      data={domainsQuery.data ?? []}
                      emptyDescription="Tambahkan pattern domain agar aktivitas extension punya kategori yang konsisten."
                      emptyTitle="Belum ada rule domain"
                      getRowId={(row) => row.id}
                      loading={domainsQuery.isLoading}
                    />
                  </section>
                </form>
              )}
            </DialogBody>
            <DialogFooter>
              {domainManagementTab === "observed" ? (
                <>
                  <Button type="button" variant="ghost" onClick={closeDomainManagementModal}>
                    Tutup
                  </Button>
                  <Button type="button" onClick={() => setDomainManagementTab("rules")}>
                    Kelola rule manual
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="ghost" onClick={closeDomainManagementModal}>
                    Tutup
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setDomainManagementTab("observed")}>
                    Lihat Domain Ter-track
                  </Button>
                  <Button
                    form="tracker-domain-rule-form"
                    type="submit"
                    disabled={saveDomainMutation.isPending || !domainForm.domainPattern.trim()}
                  >
                    {saveDomainMutation.isPending ? "Menyimpan..." : editingDomain ? "Perbarui Rule" : "Simpan Rule"}
                  </Button>
                </>
              )}
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        isOpen={Boolean(deletingDomain)}
        onClose={() => setDeletingDomain(null)}
        onConfirm={() => {
          if (deletingDomain) {
            deleteDomainMutation.mutate(deletingDomain.id);
          }
        }}
        title={`Hapus domain ${deletingDomain?.domain_pattern ?? ""}?`}
        description="Domain category yang dihapus tidak akan dipakai lagi untuk klasifikasi heartbeat baru."
        confirmLabel="Hapus Domain"
        isLoading={deleteDomainMutation.isPending}
      />

      <Drawer open={Boolean(selectedUser)} onOpenChange={(open) => (!open ? setSelectedUser(null) : undefined)}>
        <DrawerContent size="lg">
          <DrawerHeader className="flex items-start justify-between gap-4">
            <div>
              <DrawerTitle>{selectedUser?.user_name ?? "Detail pengguna"}</DrawerTitle>
              <DrawerDescription>Aktivitas pengguna ini pada rentang tanggal terpilih.</DrawerDescription>
            </div>
            <DrawerClose />
          </DrawerHeader>
          <DrawerBody>
            {userDetailQuery.isLoading ? (
              <OverviewSkeleton />
            ) : userDetailQuery.data ? (
              <MyActivityContent data={userDetailQuery.data} topDomainColumns={topDomainColumns} />
            ) : (
              <EmptyState
                icon={Eye}
                title="Detail aktivitas belum tersedia"
                description="Pilih pengguna yang memiliki data tracker pada rentang tanggal ini."
              />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </div>
  );

  function resetDomainForm() {
    setDomainForm({
      domainPattern: "",
      category: "development",
      isProductive: true,
    });
  }

  function closeDomainManagementModal() {
    setDomainModalOpen(false);
    resetDomainManagementState();
  }

  function resetDomainManagementState() {
    setEditingDomain(null);
    setDomainManagementTab("observed");
    resetDomainForm();
    setObservedDomainSearch("");
    setSelectedObservedDomains([]);
  }

  function toggleObservedDomainSelection(domain: string) {
    setSelectedObservedDomains((current) =>
      current.includes(domain) ? current.filter((item) => item !== domain) : [...current, domain],
    );
  }

  function toggleAllObservedDomains() {
    setSelectedObservedDomains((current) => {
      if (allVisibleObservedDomainsSelected) {
        const visible = new Set(filteredObservedDomains.map((item) => item.domain));
        return current.filter((item) => !visible.has(item));
      }
      const merged = new Set(current);
      for (const item of filteredObservedDomains) {
        merged.add(item.domain);
      }
      return Array.from(merged);
    });
  }
}

function formatDomainCategoryLabel(category: string) {
  return DOMAIN_CATEGORY_OPTIONS.find((option) => option.value === category)?.label ?? humanizeValue(category);
}

function formatObservedDomainRuleSource(source: TrackerObservedDomain["rule_source"]) {
  switch (source) {
    case "exact":
      return "Persis";
    case "pattern":
      return "Pola";
    default:
      return "Bawaan";
  }
}

function getObservedDomainRuleSourceClass(source: TrackerObservedDomain["rule_source"]) {
  switch (source) {
    case "exact":
      return "bg-success/15 text-success";
    case "pattern":
      return "bg-warning/15 text-warning";
    default:
      return "bg-surface-muted text-text-secondary";
  }
}
function TrackerSetupTab({
  consented,
  extensionInstalled,
  isConnectingExtension,
  isDownloadingExtension,
  onDownloadExtension,
  onCheckExtension,
  onEnableTracking,
  onOpenConsent,
  showAdminAuditHint,
  browserTimezone,
  extensionVersion,
  extensionReportedAt,
}: {
  consented: boolean;
  extensionInstalled: boolean | null;
  isConnectingExtension: boolean;
  isDownloadingExtension: boolean;
  onDownloadExtension: () => void;
  onCheckExtension: () => void;
  onEnableTracking: () => void;
  onOpenConsent: () => void;
  showAdminAuditHint: boolean;
  browserTimezone: string | null;
  extensionVersion: string | null;
  extensionReportedAt: string | null;
}) {
  const extensionStatus = extensionInstalled === true ? "active" : extensionInstalled === false ? "inactive" : "pending";
  const extensionVersionLabel = extensionVersion ? `v${extensionVersion}` : "Belum terlapor";
  const timezoneHelper = browserTimezone
    ? "Zona waktu ini dipakai saat extension lama belum mengirim data lengkap."
    : "Buka dashboard setelah login agar zona waktu browser tersimpan sebagai cadangan.";

  return (
    <div className="space-y-6">
      <div className="stat-strip">
        <StatCard
          icon={PlugZap}
          label="Extension"
          tone={extensionInstalled === true ? "success" : "warning"}
          value={extensionInstalled === true ? "Siap di browser ini" : extensionInstalled === false ? "Belum terdeteksi" : "Sedang dicek"}
        />
        <StatCard
          icon={ShieldCheck}
          label="Izin Tracking"
          tone={consented ? "success" : "warning"}
          value={consented ? "Aktif" : "Belum aktif"}
          helper="Izin ini menentukan apakah extension boleh mengirim heartbeat aktivitas."
        />
        <StatCard
          icon={Globe2}
          label="Zona waktu cadangan"
          tone="info"
          value={browserTimezone ?? "Belum tersimpan"}
          helper={timezoneHelper}
        />
        <StatCard
          icon={Clock3}
          label="Versi Extension"
          tone={extensionVersion ? "success" : "warning"}
          value={extensionVersionLabel}
          helper={extensionReportedAt ? `Laporan terakhir ${formatDateTime(extensionReportedAt)}` : "Jika kosong, zona waktu browser tetap dipakai sampai extension diperbarui."}
        />
      </div>

      {showAdminAuditHint ? (
        <p className="text-sm text-text-secondary">
          Admin dapat memantau versi extension dan zona waktu cadangan pengguna dari tab <strong>Aktivitas tim</strong> pada tabel <strong>Riwayat izin tracking</strong>.
        </p>
      ) : null}

      <Card className="p-6">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Langkah yang paling mudah untuk pengguna</h2>
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ops-light text-sm font-semibold text-ops">1</div>
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Download extension dari dashboard ini</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Klik tombol download di bawah untuk mengambil file ZIP extension resmi dari KANTOR.
                </p>
                <Button type="button" variant="outline" onClick={onDownloadExtension} disabled={isDownloadingExtension}>
                  <Download className="h-4 w-4" />
                  {isDownloadingExtension ? "Mengunduh..." : "Download Extension (.zip)"}
                </Button>
                <p className="text-sm leading-6 text-text-secondary">
                  Setelah selesai, extract ZIP tersebut ke folder biasa di komputer Anda.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ops-light text-sm font-semibold text-ops">2</div>
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Pasang di Chrome sekali saja</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Buka <span className="font-mono">chrome://extensions</span>, aktifkan <strong>Developer mode</strong>, lalu klik <strong>Load unpacked</strong>.
                </p>
                <p className="text-sm leading-6 text-text-secondary">
                  Pilih folder hasil extract ZIP tadi, bukan file ZIP-nya langsung.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ops-light text-sm font-semibold text-ops">3</div>
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Cek browser ini</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Setelah extension terpasang, klik tombol di bawah untuk memastikan browser yang sedang Anda pakai sudah dikenali oleh dashboard.
                </p>
                <div className="pt-2">
                  <StatusBadge status={extensionStatus} />
                </div>
                <Button type="button" variant="outline" onClick={onCheckExtension} disabled={isConnectingExtension}>
                  {isConnectingExtension ? "Mengecek..." : "Cek Extension"}
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ops-light text-sm font-semibold text-ops">4</div>
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Nyalakan tracking</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Jika browser sudah terbaca, cukup satu klik untuk menghubungkan browser dan langsung mengaktifkan izin tracking.
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button type="button" onClick={onEnableTracking} disabled={isConnectingExtension}>
                    {isConnectingExtension ? "Menghubungkan..." : "Hubungkan & Aktifkan"}
                  </Button>
                  <Button type="button" variant="outline" onClick={onOpenConsent}>
                    <ShieldCheck className="h-4 w-4" />
                    Apa itu Izin Tracking?
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-6">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Supaya tombolnya tidak membingungkan</h2>
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 text-warning" />
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Apa fungsi tombol Izin Tracking?</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Tombol itu hanya untuk menyalakan atau mematikan izin pengiriman data dari extension. Bukan untuk memasang extension.
                </p>
                <p className="text-sm leading-6 text-text-secondary">
                  Jika dimatikan, extension tetap ada di Chrome tetapi data baru tidak akan dikirim ke sistem sampai Anda menyalakannya lagi.
                </p>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-success" />
              <div className="space-y-2">
                <p className="font-semibold text-text-primary">Di mana admin lihat siapa yang on/off?</p>
                <p className="text-sm leading-6 text-text-secondary">
                  Admin atau super admin bisa membuka tab <strong>Aktivitas tim</strong>, lalu lihat tabel <strong>Riwayat izin tracking</strong>.
                </p>
                <p className="text-sm leading-6 text-text-secondary">
                  Di sana terlihat siapa yang sedang aktif, kapan izinnya dinyalakan dan dimatikan, versi extension, zona waktu cadangan, dan aktivitas terakhirnya.
                </p>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function MyActivityTab({ data, isLoading, topDomainColumns }: { data?: TrackerActivityOverview; isLoading: boolean; topDomainColumns: Array<DataTableColumn<TrackerActivityOverview["top_domains"][number]>> }) {
  if (isLoading) {
    return <OverviewSkeleton />;
  }
  if (!data) {
    return <EmptyState icon={Activity} title="Belum ada aktivitas tracker" description="Setelah Chrome extension mengirim heartbeat, ringkasan personal akan muncul di halaman ini." />;
  }
  return <MyActivityContent data={data} topDomainColumns={topDomainColumns} />;
}

function MyActivityContent({ data, topDomainColumns }: { data: TrackerActivityOverview; topDomainColumns: Array<DataTableColumn<TrackerActivityOverview["top_domains"][number]>> }) {
  return (
    <div className="space-y-6">
      <div className="stat-strip">
        <StatCard icon={Clock3} label="Total waktu aktif" mono tone="ops" value={formatDuration(data.total_active_seconds)} />
        <StatCard icon={Activity} label="Total waktu idle" mono tone="warning" value={formatDuration(data.total_idle_seconds)} />
        <StatCard
          icon={BarChart3}
          label="Skor produktivitas"
          mono
          tone={data.productivity_score >= 70 ? "success" : data.productivity_score >= 40 ? "warning" : "error"}
          value={formatPercent(data.productivity_score)}
        />
        <StatCard icon={Globe2} label="Domain tersering" helper="Domain dominan pada rentang tanggal aktif." tone="info" value={data.most_used_domain ?? "-"} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card className="p-6">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Breakdown per jam</h2>
          </div>
          <div className="mt-6 h-[320px]">
            <ResponsiveContainer width="100%" height="100%" minHeight={240} minWidth={1}>
              <BarChart data={data.hourly_breakdown}>
                <CartesianGrid {...chartGrid} vertical={false} />
                <XAxis dataKey="label" {...chartAxis} interval={1} angle={-45} textAnchor="end" height={70} />
                <YAxis {...chartAxis} tickFormatter={(value) => formatHourTick(value)} />
                <Tooltip {...chartTooltip} cursor={chartBarCursor} formatter={formatTooltipDuration} />
                <Bar dataKey="duration_seconds" fill="var(--module-primary)" maxBarSize={chartBarSize} name="Waktu aktif" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Distribusi kategori</h2>
          </div>
          <div className="mt-6 h-[320px]">
            {data.category_breakdown.length > 0 ? (
              <BreakdownBars
                formatValue={formatDuration}
                rows={data.category_breakdown.map((entry) => ({
                  key: entry.category,
                  label: formatDomainCategoryLabel(entry.category),
                  value: entry.duration_seconds,
                }))}
              />
            ) : (
              <EmptyState
                icon={PieChartIcon}
                title="Belum ada kategori"
                description="Kategori aktivitas akan muncul setelah heartbeat extension tercatat."
              />
            )}
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Domain paling sering digunakan</h2>
        </div>
        <div className="mt-6">
          <DataTable
            columns={topDomainColumns}
            data={data.top_domains}
            emptyDescription="Domain teratas muncul setelah extension mencatat aktivitas di browser."
            emptyTitle="Belum ada aktivitas domain"
            getRowId={(row) => row.domain}
          />
        </div>
      </Card>
    </div>
  );
}

function TeamActivityTab({
  data,
  summary,
  columns,
  consentAuditColumns,
  consentAuditItems,
  isLoading,
  stackedCategoryKeys,
  stackedTeamData,
  onSelectUser,
  showConsentAudit,
}: {
  data?: TrackerTeamOverview;
  summary?: TrackerDailySummary;
  columns: Array<DataTableColumn<TrackerUserSummary>>;
  consentAuditColumns: Array<DataTableColumn<TrackerConsentAudit>>;
  consentAuditItems?: TrackerConsentAudit[];
  isLoading: boolean;
  stackedCategoryKeys: string[];
  stackedTeamData: Array<Record<string, string | number>>;
  onSelectUser: (user: TrackerUserSummary) => void;
  showConsentAudit: boolean;
}) {
  if (isLoading) {
    return <OverviewSkeleton />;
  }
  if (!data || data.users.length === 0) {
    return <EmptyState icon={Users2} title="Belum ada data tracker tim" description="Ringkasan tiap pengguna muncul setelah extension anggota tim mengirim data." />;
  }
  return (
    <div className="space-y-6">
      <div className="stat-strip">
        <StatCard icon={Users2} label="Anggota terlacak" tone="ops" value={String(data.members_tracked)} />
        <StatCard icon={Clock3} label="Rata-rata waktu aktif" mono tone="info" value={formatDuration(data.avg_active_seconds)} />
        <StatCard icon={BarChart3} label="Anggota paling produktif" tone="success" value={data.top_productive_member ?? "-"} />
        <StatCard icon={Activity} label="Anggota paling tidak produktif" tone="warning" value={data.least_productive_member ?? "-"} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="p-6">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Waktu per kategori tiap pengguna</h2>
          </div>
          <div className="mt-6 h-[320px]">
            <ResponsiveContainer width="100%" height="100%" minHeight={240} minWidth={1}>
              <BarChart data={stackedTeamData}>
                <CartesianGrid {...chartGrid} vertical={false} />
                <XAxis dataKey="user_name" {...chartAxis} />
                <YAxis {...chartAxis} tickFormatter={(value) => formatHourTick(value)} />
                <Tooltip {...chartTooltip} cursor={chartBarCursor} formatter={formatTooltipDuration} />
                <Legend />
                {stackedCategoryKeys.map((key, index) => (
                  <Bar key={key} dataKey={key} name={formatDomainCategoryLabel(key)} stackId="categories" fill={chartSeries[Math.min(index, chartSeries.length - 1)]} maxBarSize={chartBarSize} stroke="hsl(var(--surface))" strokeWidth={1} radius={index === stackedCategoryKeys.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-6">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Sorotan domain</h2>
          </div>
          <div className="mt-6 space-y-6">
            <div>
              <p className="text-sm font-semibold text-text-primary">Domain produktif teratas</p>
              <div className="mt-3 space-y-2">
                {summary?.top_productive_domains?.length ? summary.top_productive_domains.map((item) => (
                  <div key={item.domain} className="flex items-center justify-between rounded-md border border-border bg-surface-muted/50 px-3 py-2">
                    <div>
                      <p className="font-mono text-sm text-text-primary">{item.domain}</p>
                      <p className="text-xs text-text-secondary">{formatDomainCategoryLabel(item.category)}</p>
                    </div>
                    <StatusBadge status="productive" />
                  </div>
                )) : <p className="text-sm text-text-secondary">Belum ada domain produktif untuk tanggal ini.</p>}
              </div>
            </div>
            <div>
              <p className="text-sm font-semibold text-text-primary">Domain tidak produktif teratas</p>
              <div className="mt-3 space-y-2">
                {summary?.top_unproductive_domains?.length ? summary.top_unproductive_domains.map((item) => (
                  <div key={item.domain} className="flex items-center justify-between rounded-md border border-border bg-surface-muted/50 px-3 py-2">
                    <div>
                      <p className="font-mono text-sm text-text-primary">{item.domain}</p>
                      <p className="text-xs text-text-secondary">{formatDomainCategoryLabel(item.category)}</p>
                    </div>
                    <StatusBadge status="unproductive" />
                  </div>
                )) : <p className="text-sm text-text-secondary">Belum ada domain non-produktif untuk tanggal ini.</p>}
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <div>
          <h2 className="text-base font-semibold text-text-primary">Klik row untuk drill-down</h2>
        </div>
        <div className="mt-6">
          <DataTable
            columns={columns}
            data={data.users}
            emptyDescription="Ringkasan tiap pengguna muncul setelah extension dipakai tim."
            emptyTitle="Belum ada pengguna yang terlacak"
            getRowId={(row) => row.user_id}
            onRowClick={onSelectUser}
          />
        </div>
      </Card>

      {showConsentAudit ? (
        <Card className="p-6">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Siapa yang menyalakan atau mematikan tracker</h2>
          </div>
          <div className="mt-6">
            <DataTable
              columns={consentAuditColumns}
              data={consentAuditItems ?? []}
              emptyDescription="Riwayat izin muncul setelah pengguna pertama kali mengaktifkan tracker di browsernya."
              emptyTitle="Belum ada consent tracker"
              getRowId={(row) => row.user_id}
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function formatDateInput(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}j ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}d`;
  }
  return `${seconds}d`;
}

function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

function formatHourTick(value: number) {
  const hours = Math.floor(value / 3600);
  if (hours > 0) {
    return `${hours}j`;
  }
  const minutes = Math.floor(value / 60);
  return `${minutes}m`;
}


function formatTooltipDuration(value: unknown) {
  const normalized = Array.isArray(value) ? value[0] : value;
  return formatDuration(Number(normalized ?? 0));
}







