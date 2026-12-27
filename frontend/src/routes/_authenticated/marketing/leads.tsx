import { useEffect, useMemo, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import Papa from "papaparse";
import { Controller, useForm } from "react-hook-form";
import { AlarmClock, Download, FolderKanban, Globe, LayoutList, MessageSquarePlus, Plus, CircleDollarSign, Percent, Trophy, Users } from "lucide-react";
import { z } from "zod";

import { StatCard } from "@/components/shared/stat-card";
import { ViewTabs } from "@/components/shared/view-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { LeadSourceBadge } from "@/components/shared/channel-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/shared/drawer";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButton } from "@/components/shared/export-button";
import { FormModal } from "@/components/shared/form-modal";
import { WebsiteFormGuideDialog } from "@/components/marketing/website-form-guide-dialog";
import { MarketingLeadsPipeline } from "@/components/shared/marketing-leads-pipeline";
import { PermissionGate } from "@/components/shared/permission-gate";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { useRBAC } from "@/hooks/use-rbac";
import { formatIDR } from "@/lib/currency";
import { leadSourceOptions, leadStatusOptions } from "@/lib/marketing";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { formatDate, formatDateInputValue, formatDateTime } from "@/lib/date";
import { campaignsKeys, listCampaigns } from "@/services/marketing-campaigns";
import {
  createLead,
  createLeadActivity,
  deleteLead,
  getLead,
  getLeadSummary,
  importLeadsCSV,
  leadsKeys,
  listLeadActivities,
  listLeadPipeline,
  listLeads,
  moveLeadStatus,
  updateLead,
} from "@/services/marketing-leads";
import { employeesKeys, listEmployees } from "@/services/hris-employees";
import type { EmployeeFilters } from "@/types/hris";
import type { Lead, LeadFilters, LeadFormValues, LeadImportSummary, LeadPipelineColumn } from "@/types/marketing";

const LEAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const leadSchema = z
  .object({
    name: z.string().trim().min(2, "Nama minimal 2 karakter").max(180),
    phone: z.string().trim(),
    email: z.string().trim().email("Format email tidak valid").or(z.literal("")),
    source_channel: z.enum(["whatsapp", "email", "instagram", "facebook", "website", "referral", "cold_reach", "other"]),
    pipeline_status: z.enum(["new", "contacted", "follow_up", "initial_meeting", "proposal", "qualified", "negotiation", "won", "lost"]),
    campaign_id: z.string(),
    assigned_to: z.string(),
    notes: z.string(),
    company_name: z.string(),
    estimated_value: z.number().min(0, "Estimasi nilai minimal 0"),
  })
  .refine((value) => value.phone !== "" || value.email !== "", {
    message: "Phone atau email wajib diisi salah satu",
    path: ["phone"],
  });

const defaultLeadForm: LeadFormValues = {
  name: "",
  phone: "",
  email: "",
  source_channel: "whatsapp",
  pipeline_status: "new",
  campaign_id: "",
  assigned_to: "",
  notes: "",
  company_name: "",
  estimated_value: 0,
};

const defaultFilters: LeadFilters = {
  page: 1,
  perPage: 20,
  pipelineStatus: "",
  sourceChannel: "",
  campaignId: "",
  assignedTo: "",
  dateFrom: "",
  dateTo: "",
  search: "",
};

const employeeFilters: EmployeeFilters = {
  page: 1,
  perPage: 100,
  search: "",
  department: "",
  status: "",
};

const leadImportHeaders = [
  "name",
  "phone",
  "email",
  "source_channel",
  "pipeline_status",
  "assigned_to",
  "notes",
  "company_name",
  "estimated_value",
] as const;

type LeadImportPreviewRow = {
  id: string;
  rowNumber: number;
  name: string;
  phone: string;
  email: string;
  source_channel: string;
  pipeline_status: string;
  assigned_to: string;
  notes: string;
  company_name: string;
  estimated_value: string;
  errors: string[];
};

const searchSchema = z.object({
  /** Only open leads that have been quiet for too long. */
  follow_up: z.boolean().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/marketing/leads")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    await ensureModuleAccess("marketing");
    await ensurePermission(permissions.marketingLeadsView);
  },
  component: MarketingLeadsPage,
});

function MarketingLeadsPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const navigate = Route.useNavigate();
  const needsFollowUp = Route.useSearch().follow_up ?? false;
  const [activeView, setActiveView] = useState<"pipeline" | "table">(() =>
    needsFollowUp || (typeof window !== "undefined" && window.innerWidth < 768) ? "table" : "pipeline",
  );
  const [baseFilters, setFilters] = useState<LeadFilters>(defaultFilters);
  const filters = useMemo<LeadFilters>(() => ({ ...baseFilters, needsFollowUp }), [baseFilters, needsFollowUp]);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showWebsiteForm, setShowWebsiteForm] = useState(false);
  const [showActivityForm, setShowActivityForm] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [leadToDelete, setLeadToDelete] = useState<Lead | null>(null);
  const [activityNote, setActivityNote] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreviewRows, setImportPreviewRows] = useState<LeadImportPreviewRow[]>([]);
  const [importPreviewError, setImportPreviewError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<LeadImportSummary | null>(null);
  const [isParsingImport, setIsParsingImport] = useState(false);

  // Deep link from a notification (#lead:<id>), also when the page is already
  // open: window.location.assign with only a new hash fires hashchange.
  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const openFromHash = () => {
      const hash = window.location.hash;
      if (!hash.startsWith("#lead:")) {
        return;
      }

      // The id ends up in API paths, so only a real lead id (a UUID) is
      // accepted; a crafted or broken hash is ignored.
      let leadId = "";
      try {
        leadId = decodeURIComponent(hash.slice("#lead:".length)).trim();
      } catch {
        return;
      }
      if (!LEAD_ID_PATTERN.test(leadId)) {
        return;
      }

      setSelectedLeadId(leadId);
      window.history.replaceState(
        window.history.state,
        document.title,
        `${window.location.pathname}${window.location.search}`,
      );
    };

    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

  const employeesQuery = useQuery({
    queryKey: employeesKeys.list(employeeFilters),
    queryFn: () => listEmployees(employeeFilters),
  });

  const campaignsQuery = useQuery({
    queryKey: campaignsKeys.list({
      page: 1,
      perPage: 100,
      search: "",
      channel: "",
      status: "",
      pic: "",
      dateFrom: "",
      dateTo: "",
    }),
    queryFn: () =>
      listCampaigns({
        page: 1,
        perPage: 100,
        search: "",
        channel: "",
        status: "",
        pic: "",
        dateFrom: "",
        dateTo: "",
      }),
  });

  const leadsQuery = useQuery({
    queryKey: leadsKeys.list(filters),
    queryFn: () => listLeads(filters),
  });

  const pipelineQuery = useQuery({
    queryKey: leadsKeys.pipeline(),
    queryFn: listLeadPipeline,
  });

  const summaryQuery = useQuery({
    queryKey: leadsKeys.summary(),
    queryFn: getLeadSummary,
  });

  const leadDetailQuery = useQuery({
    enabled: Boolean(selectedLeadId),
    queryKey: selectedLeadId ? leadsKeys.detail(selectedLeadId) : [...leadsKeys.all, "detail", "empty"],
    queryFn: () => getLead(selectedLeadId!),
  });

  const activitiesQuery = useQuery({
    enabled: Boolean(selectedLeadId),
    queryKey: selectedLeadId ? leadsKeys.activities(selectedLeadId) : [...leadsKeys.all, "activities", "empty"],
    queryFn: () => listLeadActivities(selectedLeadId!),
  });

  const form = useForm<LeadFormValues>({
    resolver: zodResolver(leadSchema),
    defaultValues: defaultLeadForm,
  });

  const createMutation = useMutation({
    mutationFn: createLead,
    onSuccess: async () => {
      closeLeadForm(form, setEditingLead, setShowForm);
      await invalidateLeads(queryClient);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { leadId: string; values: LeadFormValues }) => updateLead(payload.leadId, payload.values),
    onSuccess: async () => {
      closeLeadForm(form, setEditingLead, setShowForm);
      await invalidateLeads(queryClient);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteLead,
    onSuccess: async (_, leadId) => {
      if (selectedLeadId === leadId) {
        setSelectedLeadId(null);
      }
      setLeadToDelete(null);
      await invalidateLeads(queryClient);
    },
  });

  const moveMutation = useMutation({
    mutationFn: ({ leadId, status }: { leadId: string; status: string }) => moveLeadStatus(leadId, status),
    onSuccess: async () => {
      await invalidateLeads(queryClient);
    },
  });

  const activityMutation = useMutation({
    mutationFn: ({ leadId, description }: { leadId: string; description: string }) =>
      createLeadActivity(leadId, { activity_type: "follow_up", description }),
    onSuccess: async () => {
      setActivityNote("");
      setShowActivityForm(false);
      await invalidateLeads(queryClient);
    },
  });

  const importMutation = useMutation({
    mutationFn: importLeadsCSV,
    onSuccess: async (summary) => {
      setImportResult(summary);
      await invalidateLeads(queryClient);
    },
  });

  const employees = employeesQuery.data?.items ?? [];
  const campaigns = campaignsQuery.data?.items ?? [];
  const tableItems = leadsQuery.data?.items ?? [];
  const pipelineColumns = useMemo(() => filterPipeline(pipelineQuery.data ?? [], filters), [pipelineQuery.data, filters]);
  const followUpCount = (pipelineQuery.data ?? []).reduce(
    (total, column) => total + column.leads.filter((lead) => lead.needs_follow_up).length,
    0,
  );
  const selectedLead = leadDetailQuery.data ?? null;
  const leadActivities = activitiesQuery.data ?? [];
  const meta = leadsQuery.data?.meta;

  const leadColumns: Array<DataTableColumn<Lead>> = [
    {
      id: "lead",
      header: "Lead",
      accessor: "name",
      sortable: true,
      cell: (lead) => (
        <button className="space-y-1 text-left" onClick={() => setSelectedLeadId(lead.id)} type="button">
          <p className="font-semibold text-text-primary">{lead.name}</p>
          <p className="text-sm text-text-secondary">{lead.phone || lead.email || "Tanpa kontak"}</p>
        </button>
      ),
    },
    {
      id: "source",
      header: "Sumber",
      accessor: "source_channel",
      sortable: true,
      cell: (lead) => {
        return <LeadSourceBadge source={lead.source_channel} />;
      },
    },
    {
      id: "campaign",
      header: "Campaign",
      accessor: "campaign_name",
      sortable: true,
      cell: (lead) => <span className="text-sm text-text-secondary">{lead.campaign_name ?? "Belum terhubung"}</span>,
    },
    {
      id: "assigned",
      header: "Penanggung jawab",
      accessor: "assigned_to_name",
      sortable: true,
      cell: (lead) => <span className="text-sm text-text-primary">{lead.assigned_to_name ?? "Belum ada sales"}</span>,
    },
    {
      id: "value",
      header: "Estimasi nilai",
      accessor: "estimated_value",
      numeric: true,
      align: "right",
      sortable: true,
      cell: (lead) => <span className="tabular-nums">{formatIDR(lead.estimated_value)}</span>,
    },
    {
      id: "status",
      header: "Status",
      accessor: "pipeline_status",
      sortable: true,
      cell: (lead) => <StatusBadge status={lead.pipeline_status} variant="lead-status" />,
    },
    {
      id: "activity",
      header: "Aktivitas terakhir",
      accessor: "last_activity_at",
      sortable: true,
      cell: (lead) => (
        <div className="space-y-0.5 whitespace-nowrap text-sm text-text-secondary">
          <p>{formatDate(lead.last_activity_at)}</p>
          {lead.needs_follow_up ? <p className="text-xs font-medium text-warning">Diam {lead.idle_days} hari</p> : null}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (lead) => (
        <div className="flex justify-end gap-2">
          <Button onClick={() => setSelectedLeadId(lead.id)} size="sm" type="button" variant="outline">
            Buka
          </Button>
          <PermissionGate permission={permissions.marketingLeadsEdit}>
            <Button
              onClick={() => openLeadEditForm(lead, form, setEditingLead, setShowForm)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Edit
            </Button>
          </PermissionGate>
          <PermissionGate permission={permissions.marketingLeadsDelete}>
            <Button onClick={() => setLeadToDelete(lead)} size="sm" type="button" variant="dangerSoft">
              Hapus
            </Button>
          </PermissionGate>
        </div>
      ),
    },
  ];

  const importPreviewColumns: Array<DataTableColumn<LeadImportPreviewRow>> = [
    {
      id: "row",
      header: "Baris",
      accessor: "rowNumber",
      sortable: true,
      widthClassName: "w-20",
      cell: (row) => <span className="tabular-nums">{row.rowNumber}</span>,
    },
    { id: "name", header: "Nama", accessor: "name", sortable: true },
    { id: "phone", header: "Telepon", accessor: "phone", sortable: true },
    { id: "email", header: "Email", accessor: "email", sortable: true },
    { id: "source", header: "Sumber", accessor: "source_channel", sortable: true },
    { id: "status", header: "Status", accessor: "pipeline_status", sortable: true },
    {
      id: "errors",
      header: "Validasi",
      cell: (row) =>
        row.errors.length > 0 ? (
          <div className="space-y-1 text-xs text-error">
            {row.errors.map((error) => (
              <p key={`${row.id}-${error}`}>{error}</p>
            ))}
          </div>
        ) : (
          <span className="text-sm text-success">Siap</span>
        ),
    },
  ];

  const handleSubmit = form.handleSubmit((values) => {
    if (editingLead) {
      updateMutation.mutate({ leadId: editingLead.id, values });
      return;
    }

    createMutation.mutate(values);
  });

  const handleImportFileChange = (file: File | null) => {
    setImportFile(file);
    setImportResult(null);
    setImportPreviewRows([]);
    setImportPreviewError(null);

    if (!file) {
      return;
    }

    setIsParsingImport(true);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        setIsParsingImport(false);
        const fields = results.meta.fields?.map((field) => field.trim()) ?? [];
        const missingHeaders = leadImportHeaders.filter((header) => !fields.includes(header));
        if (missingHeaders.length > 0) {
          setImportPreviewError(`Kolom belum ada: ${missingHeaders.join(", ")}`);
          return;
        }

        const rows = (results.data ?? []).map((row, index) => buildLeadImportPreviewRow(row, index));
        setImportPreviewRows(rows);
      },
      error: (error) => {
        setIsParsingImport(false);
        setImportPreviewError(error.message);
      },
    });
  };

  const handleConfirmImport = () => {
    if (!importFile || importMutation.isPending) {
      return;
    }

    importMutation.mutate(importFile);
  };

  const closeImportModal = () => {
    setShowImport(false);
    setImportFile(null);
    setImportPreviewRows([]);
    setImportPreviewError(null);
    setImportResult(null);
    setIsParsingImport(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Dari kontak pertama sampai menang atau gagal."
        title="Leads"
      >
        <PermissionGate permission={permissions.marketingLeadsView}>
          <Button onClick={() => setShowWebsiteForm(true)} variant="outline">
            <Globe className="h-4 w-4" />
            Form website
          </Button>
          <ExportButton
           
            endpoint="/marketing/leads/export"
            filename="leads-report"
            filters={{
              assigned_to: filters.assignedTo,
              campaign_id: filters.campaignId,
              date_from: filters.dateFrom,
              date_to: filters.dateTo,
              pipeline_status: filters.pipelineStatus,
              search: filters.search,
              source_channel: filters.sourceChannel,
            }}
            formats={["pdf", "xlsx"]}
          />
        </PermissionGate>
        <PermissionGate permission={permissions.marketingLeadsCreate}>
          <Button onClick={() => setShowImport(true)} variant="outline">
            <Download className="h-4 w-4" />
            Import CSV
          </Button>
          <Button
           
            onClick={() => {
              resetLeadForm(form);
              setEditingLead(null);
              setShowForm(true);
            }}
            variant="mkt"
          >
            <Plus className="h-4 w-4" />
            Lead baru
          </Button>
        </PermissionGate>
      </PageHeader>

      <div className="stat-strip">
        <StatCard icon={Users} label="Total lead" value={String(summaryQuery.data?.total_leads ?? 0)} />
        <StatCard icon={Trophy} label="Lead menang" tone="success" value={String(summaryQuery.data?.won_leads ?? 0)} />
        <StatCard icon={Percent} label="Tingkat konversi" tone="info" value={`${(summaryQuery.data?.conversion_rate ?? 0).toFixed(2)}%`} />
        <StatCard
          icon={CircleDollarSign}
          label="Nilai pipeline"
          value={formatIDR((summaryQuery.data?.by_status ?? []).reduce((total, row) => total + row.estimated_value, 0))}
        />
      </div>

      <ViewTabs
        label="Tampilan leads"
        onChange={setActiveView}
        options={[
          { value: "pipeline", label: "Pipeline", icon: FolderKanban },
          { value: "table", label: "Tabel", icon: LayoutList },
        ]}
        value={activeView}
      />

      <div className="filter-panel">
        <div className="filter-top">
          <Button
            aria-pressed={needsFollowUp}
            className={needsFollowUp ? "border-warning-vivid bg-warning-light text-warning hover:bg-warning-light" : undefined}
            onClick={() => {
              setFilters((current) => ({ ...current, page: 1 }));
              void navigate({ search: { follow_up: needsFollowUp ? undefined : true }, replace: true });
            }}
            type="button"
            variant="outline"
          >
            <AlarmClock className="h-4 w-4" />
            Perlu follow-up
            {followUpCount > 0 ? <span className="tabular-nums">{followUpCount}</span> : null}
          </Button>
          <Input
            onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value, page: 1 }))}
            placeholder="Cari nama, telepon, atau email"
            value={filters.search}
          />
        </div>
        <div className="filter-grid">
          <select
            className="field-select"
            onChange={(event) => setFilters((current) => ({ ...current, pipelineStatus: event.target.value, page: 1 }))}
            value={filters.pipelineStatus}
          >
            <option value="">Semua status</option>
            {leadStatusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            className="field-select"
            onChange={(event) => setFilters((current) => ({ ...current, sourceChannel: event.target.value, page: 1 }))}
            value={filters.sourceChannel}
          >
            <option value="">Semua sumber</option>
            {leadSourceOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            className="field-select"
            onChange={(event) => setFilters((current) => ({ ...current, campaignId: event.target.value, page: 1 }))}
            value={filters.campaignId}
          >
            <option value="">Semua campaign</option>
            {campaigns.map((campaign) => (
              <option key={campaign.id} value={campaign.id}>
                {campaign.name}
              </option>
            ))}
          </select>
          <select
            className="field-select"
            onChange={(event) => setFilters((current) => ({ ...current, assignedTo: event.target.value, page: 1 }))}
            value={filters.assignedTo}
          >
            <option value="">Semua sales</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {employee.full_name}
              </option>
            ))}
          </select>
          <Input
            onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value, page: 1 }))}
            type="date"
            value={filters.dateFrom}
          />
          <Input
            onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value, page: 1 }))}
            type="date"
            value={filters.dateTo}
          />
        </div>
      </div>

      {activeView === "pipeline" ? (
        <MarketingLeadsPipeline
          columns={pipelineColumns}
          onLeadOpen={(lead) => setSelectedLeadId(lead.id)}
          onMoveLead={(leadId, pipelineStatus) =>
            moveMutation.mutateAsync({ leadId, status: pipelineStatus }).then(() => undefined)
          }
        />
      ) : (
        <DataTable
          columns={leadColumns}
          data={tableItems}
          emptyActionLabel={hasPermission(permissions.marketingLeadsCreate) ? "Lead baru" : undefined}
          emptyDescription={needsFollowUp ? "Semua lead yang masih berjalan sudah dihubungi belum lama ini." : "Tidak ada lead yang cocok dengan filter ini."}
          emptyTitle={needsFollowUp ? "Tidak ada yang perlu di-follow up" : "Lead tidak ditemukan"}
          getRowId={(lead) => lead.id}
          loading={leadsQuery.isLoading}
          loadingRows={6}
          onEmptyAction={
            hasPermission(permissions.marketingLeadsCreate)
              ? () => {
                  resetLeadForm(form);
                  setEditingLead(null);
                  setShowForm(true);
                }
              : undefined
          }
          pagination={
            meta
              ? {
                  page: meta.page,
                  perPage: meta.per_page,
                  total: meta.total,
                  onPageChange: (page) => setFilters((current) => ({ ...current, page })),
                }
              : undefined
          }
          selectedRowId={selectedLeadId}
        />
      )}

      <FormModal
        isLoading={createMutation.isPending || updateMutation.isPending}
        isOpen={showForm}
        onClose={() => closeLeadForm(form, setEditingLead, setShowForm)}
        onSubmit={handleSubmit}
        size="lg"
        submitLabel={editingLead ? "Simpan lead" : "Buat lead"}
        title={editingLead ? "Edit lead" : "Buat lead"}
        subtitle="Isi profil lead, kontak, penanggung jawab, dan estimasi nilainya."
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Nama lead<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...form.register("name")} placeholder="Nama lead" />
            {form.formState.errors.name ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.name.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">Estimasi nilai</label>
            <Controller
              control={form.control}
              name="estimated_value"
              render={({ field }) => <CurrencyInput onValueChange={field.onChange} value={field.value} />}
            />
            {form.formState.errors.estimated_value ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.estimated_value.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Telepon<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...form.register("phone")} placeholder="+628123456789" />
            {form.formState.errors.phone ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.phone.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Email<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...form.register("email")} placeholder="lead@example.com" />
            {form.formState.errors.email ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.email.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Sumber kanal<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <select className="field-select" {...form.register("source_channel")}>
              {leadSourceOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {form.formState.errors.source_channel ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.source_channel.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Status pipeline<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <select className="field-select" {...form.register("pipeline_status")}>
              {leadStatusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {form.formState.errors.pipeline_status ? <p className="mt-1 text-xs font-medium text-priority-high">{form.formState.errors.pipeline_status.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">Campaign</label>
            <select className="field-select" {...form.register("campaign_id")}>
              <option value="">Belum terhubung kampanye</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">Ditugaskan ke</label>
            <select className="field-select" {...form.register("assigned_to")}>
              <option value="">Belum ditugaskan</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">Nama perusahaan</label>
            <Input {...form.register("company_name")} placeholder="Nama perusahaan" />
          </div>
          <div className="lg:col-span-2">
            <label className="mb-1 block text-sm font-medium text-text-primary">Catatan</label>
            <textarea
              className="min-h-28 w-full rounded-lg border border-border-strong bg-input px-3 py-2 text-sm outline-none transition-all duration-150 placeholder:text-text-tertiary focus:border-module focus:shadow-field"
              {...form.register("notes")}
              placeholder="Catatan lead atau ringkasan kualifikasi"
            />
          </div>
        </div>
      </FormModal>

      <FormModal
        cancelLabel={importResult ? "Tutup" : "Batal"}
        error={importPreviewError}
        isLoading={importMutation.isPending}
        isOpen={showImport}
        onClose={closeImportModal}
        onSubmit={(event) => {
          event.preventDefault();
          handleConfirmImport();
        }}
        size="xl"
        submitDisabled={!importFile || Boolean(importPreviewError) || importPreviewRows.length === 0}
        submitLabel="Import sekarang"
        title="Import lead dari CSV"
        subtitle="Cek baris pertama dan data kontaknya sebelum lead diimport."
      >
        <div className="space-y-4">
          <div className="rounded-md border border-dashed border-border bg-surface-muted p-4">
            <label className="flex cursor-pointer flex-col gap-2 text-sm text-text-secondary">
              <span className="font-medium text-text-primary">Unggah file CSV</span>
              <span>Kolom wajib: {leadImportHeaders.join(", ")}</span>
              <input
                accept=".csv,text/csv"
                className="hidden"
                onChange={(event) => {
                  handleImportFileChange(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
                type="file"
              />
              <span className="inline-flex w-fit items-center rounded-md border border-border bg-surface px-3 py-2 text-sm font-semibold text-text-primary">
                Pilih CSV
              </span>
            </label>
          </div>

          {isParsingImport ? <p className="text-sm text-text-secondary">Membaca CSV...</p> : null}

          {importFile && importPreviewRows.length > 0 ? (
            <>
              <Card className="p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{importFile.name}</p>
                    <p className="mt-1 text-sm text-text-secondary">
                      {Math.min(importPreviewRows.length, 10)} baris pertama sebelum diimport.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="text-success">
                      {importPreviewRows.filter((row) => row.errors.length === 0).length} siap
                    </span>
                    <span className="text-error">
                      {importPreviewRows.filter((row) => row.errors.length > 0).length} perlu diperbaiki
                    </span>
                  </div>
                </div>
              </Card>

              <DataTable
                columns={importPreviewColumns}
                data={importPreviewRows.slice(0, 10)}
                emptyDescription="Unggah file CSV untuk melihat pratinjau."
                emptyTitle="Belum ada pratinjau"
                getRowClassName={(row) => (row.errors.length > 0 ? "bg-error-light hover:bg-error-light" : undefined)}
                getRowId={(row) => row.id}
                loading={false}
              />
            </>
          ) : null}

          {importResult ? (
            <Card className="p-4">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold text-text-primary">Hasil import</p>
                  <p className="mt-2 text-sm text-text-secondary">Berhasil: {importResult.success_count}</p>
                  <p className="text-sm text-text-secondary">Gagal: {importResult.failed_count}</p>
                </div>
                {importResult.errors.length > 0 ? (
                  <div className="space-y-1 text-sm text-error">
                    {importResult.errors.map((error) => (
                      <p key={`${error.row}-${error.message}`}>
                        Baris {error.row}: {error.message}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-success">Semua baris berhasil diimport.</p>
                )}
              </div>
            </Card>
          ) : null}
        </div>
      </FormModal>

      <LeadDetailDrawer
        activities={leadActivities}
        canAddActivity={hasPermission(permissions.marketingLeadsEdit)}
        canDelete={hasPermission(permissions.marketingLeadsDelete)}
        canEdit={hasPermission(permissions.marketingLeadsEdit)}
        isLoading={leadDetailQuery.isLoading}
        lead={selectedLead}
        onAddActivity={() => setShowActivityForm(true)}
        onClose={() => {
          setSelectedLeadId(null);
          setShowActivityForm(false);
          setActivityNote("");
        }}
        onDelete={() => {
          if (selectedLead) {
            setLeadToDelete(selectedLead);
          }
        }}
        onEdit={() => {
          if (selectedLead) {
            openLeadEditForm(selectedLead, form, setEditingLead, setShowForm);
            setSelectedLeadId(null);
          }
        }}
        open={Boolean(selectedLeadId)}
      />

      <FormModal
        isLoading={activityMutation.isPending}
        isOpen={showActivityForm}
        onClose={() => {
          setShowActivityForm(false);
          setActivityNote("");
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (selectedLeadId && activityNote.trim()) {
            activityMutation.mutate({ leadId: selectedLeadId, description: activityNote.trim() });
          }
        }}
        size="sm"
        submitDisabled={!activityNote.trim()}
        submitLabel="Tambah catatan"
        title="Tambah catatan follow-up"
        subtitle="Catat langkah berikutnya atau percakapan terakhir dengan lead ini."
      >
        <textarea
          className="min-h-28 w-full rounded-lg border border-border-strong bg-input px-3 py-2 text-sm outline-none transition-all duration-150 placeholder:text-text-tertiary focus:border-module focus:shadow-field"
          onChange={(event) => setActivityNote(event.target.value)}
          placeholder="Tulis catatan follow-up"
          value={activityNote}
        />
      </FormModal>

      <WebsiteFormGuideDialog
        canSendTest={hasPermission(permissions.marketingLeadsCreate)}
        onOpenChange={setShowWebsiteForm}
        open={showWebsiteForm}
      />

      <ConfirmDialog
        confirmLabel="Hapus lead"
        description={leadToDelete ? `Lead "${leadToDelete.name}" beserta riwayat aktivitasnya akan dihapus.` : ""}
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(leadToDelete)}
        onClose={() => setLeadToDelete(null)}
        onConfirm={() => {
          if (leadToDelete) {
            deleteMutation.mutate(leadToDelete.id);
          }
        }}
        title={leadToDelete ? `Hapus ${leadToDelete.name}?` : "Hapus lead?"}
      />
    </div>
  );
}

function LeadDetailDrawer({
  open,
  lead,
  activities,
  isLoading,
  canEdit,
  canDelete,
  canAddActivity,
  onAddActivity,
  onEdit,
  onDelete,
  onClose,
}: {
  open: boolean;
  lead: Lead | null;
  activities: { id: string; description: string; created_by_name?: string | null; created_at: string; activity_type: string }[];
  isLoading: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canAddActivity: boolean;
  onAddActivity: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Drawer onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)} open={open}>
      <DrawerContent size="lg">
        <DrawerHeader className="flex items-start justify-between gap-4">
          <div>
            <DrawerTitle>{lead?.name ?? (isLoading ? "Memuat lead..." : "Detail lead")}</DrawerTitle>
            <DrawerDescription>
              Penanggung jawab, status, campaign, dan riwayat follow-up lead ini.
            </DrawerDescription>
          </div>
          <DrawerClose />
        </DrawerHeader>
        <DrawerBody className="space-y-6">
          {lead ? (
            <div className="flex flex-wrap gap-3">
              {canEdit ? (
                <Button onClick={onEdit} size="sm" type="button" variant="outline">
                  Edit lead
                </Button>
              ) : null}
              {canAddActivity ? (
                <Button onClick={onAddActivity} size="sm" type="button" variant="outline">
                  <MessageSquarePlus className="h-4 w-4" />
                  Tambah follow-up
                </Button>
              ) : null}
              {canDelete ? (
                <Button onClick={onDelete} size="sm" type="button" variant="dangerSoft">
                  Hapus lead
                </Button>
              ) : null}
            </div>
          ) : null}

          {isLoading ? <Card className="p-6 text-sm text-text-secondary">Memuat detail lead...</Card> : null}

          {lead ? (
            <>
              <DetailList>
                <DetailItem label="Status" value={<StatusBadge status={lead.pipeline_status} variant="lead-status" />} />
                <DetailItem label="Sumber" value={<LeadSourceBadge source={lead.source_channel} />} />
                <DetailItem label="Kontak" value={[lead.phone, lead.email].filter(Boolean).join(" · ") || "Tanpa kontak"} />
                <DetailItem label="Campaign" value={lead.campaign_name ?? "Belum terhubung"} />
                <DetailItem label="Penanggung jawab" value={lead.assigned_to_name ?? "Belum ada sales"} />
                <DetailItem label="Estimasi nilai" value={formatIDR(lead.estimated_value)} />
                <DetailItem
                  label="Aktivitas terakhir"
                  value={
                    <>
                      {formatDate(lead.last_activity_at)}
                      {lead.needs_follow_up ? <span className="text-warning"> · diam {lead.idle_days} hari</span> : null}
                    </>
                  }
                />
              </DetailList>

              <section>
                <SectionHeading title="Catatan" />
                <p className="mt-2 whitespace-pre-line break-words text-sm text-text-secondary">{lead.notes || "Belum ada catatan."}</p>
              </section>

              <section>
                <SectionHeading title="Riwayat aktivitas" />
                <div className="mt-3 divide-y divide-border">
                  {activities.map((activity) => (
                    <div className="py-3 first:pt-0 last:pb-0" key={activity.id}>
                      <p className="text-sm font-medium text-text-primary">{activity.description}</p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {activity.created_by_name ?? "Sistem"} · {formatDateTime(activity.created_at)} ·{" "}
                        {formatLeadActivity(activity.activity_type)}
                      </p>
                    </div>
                  ))}
                  {activities.length === 0 ? (
                    <EmptyState
                      className="border-border/70 bg-transparent px-4 py-8"
                      description="Riwayat dan catatan follow-up muncul di sini begitu lead mulai diproses."
                      icon={LayoutList}
                      title="Belum ada aktivitas"
                    />
                  ) : null}
                </div>
              </section>
            </>
          ) : null}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}

/** The board loads every lead at once, so its filters run here. They follow the
 *  same rules as the table's, which the server applies. */
function filterPipeline(columns: LeadPipelineColumn[], filters: LeadFilters): LeadPipelineColumn[] {
  const words = filters.search.trim().toLowerCase();
  const matches = (lead: Lead) =>
    (!filters.needsFollowUp || lead.needs_follow_up) &&
    (!filters.sourceChannel || lead.source_channel === filters.sourceChannel) &&
    (!filters.campaignId || lead.campaign_id === filters.campaignId) &&
    (!filters.assignedTo || lead.assigned_to === filters.assignedTo) &&
    (!filters.dateFrom || formatDateInputValue(new Date(lead.created_at)) >= filters.dateFrom) &&
    (!filters.dateTo || formatDateInputValue(new Date(lead.created_at)) <= filters.dateTo) &&
    (!words || [lead.name, lead.phone, lead.email].some((value) => value?.toLowerCase().includes(words)));

  return columns
    .filter((column) => !filters.pipelineStatus || column.status === filters.pipelineStatus)
    .map((column) => ({ ...column, leads: column.leads.filter(matches) }));
}

function resetLeadForm(form: ReturnType<typeof useForm<LeadFormValues>>) {
  form.reset({ ...defaultLeadForm });
}

function closeLeadForm(
  form: ReturnType<typeof useForm<LeadFormValues>>,
  setEditingLead: (lead: Lead | null) => void,
  setShowForm: (value: boolean) => void,
) {
  resetLeadForm(form);
  setEditingLead(null);
  setShowForm(false);
}

function openLeadEditForm(
  lead: Lead,
  form: ReturnType<typeof useForm<LeadFormValues>>,
  setEditingLead: (lead: Lead | null) => void,
  setShowForm: (value: boolean) => void,
) {
  setEditingLead(lead);
  form.reset(toLeadForm(lead));
  setShowForm(true);
}

function buildLeadImportPreviewRow(row: Record<string, string>, index: number): LeadImportPreviewRow {
  const previewRow: LeadImportPreviewRow = {
    id: `import-row-${index + 2}`,
    rowNumber: index + 2,
    name: normalizeImportValue(row.name),
    phone: normalizeImportValue(row.phone),
    email: normalizeImportValue(row.email),
    source_channel: normalizeImportValue(row.source_channel),
    pipeline_status: normalizeImportValue(row.pipeline_status),
    assigned_to: normalizeImportValue(row.assigned_to),
    notes: normalizeImportValue(row.notes),
    company_name: normalizeImportValue(row.company_name),
    estimated_value: normalizeImportValue(row.estimated_value),
    errors: [],
  };

  if (!previewRow.name) {
    previewRow.errors.push("Nama wajib diisi");
  }
  if (previewRow.phone && !/^(\+62|08)\d{8,13}$/.test(previewRow.phone)) {
    previewRow.errors.push("Telepon harus diawali +62 atau 08");
  }
  if (previewRow.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(previewRow.email)) {
    previewRow.errors.push("Format email tidak valid");
  }
  if (!previewRow.phone && !previewRow.email) {
    previewRow.errors.push("Isi telepon atau email");
  }

  return previewRow;
}

function normalizeImportValue(value: string | undefined) {
  return (value ?? "").trim();
}

function toLeadForm(lead: Lead): LeadFormValues {
  return {
    name: lead.name,
    phone: lead.phone ?? "",
    email: lead.email ?? "",
    source_channel: lead.source_channel,
    pipeline_status: lead.pipeline_status,
    campaign_id: lead.campaign_id ?? "",
    assigned_to: lead.assigned_to ?? "",
    notes: lead.notes ?? "",
    company_name: lead.company_name ?? "",
    estimated_value: lead.estimated_value,
  };
}

const leadActivityLabels: Record<string, string> = {
  status_change: "Perubahan status",
  note_added: "Catatan",
  call: "Telepon",
  email_sent: "Email terkirim",
  whatsapp_sent: "WhatsApp terkirim",
  meeting: "Meeting",
  follow_up: "Follow-up",
};

function formatLeadActivity(value: string) {
  return leadActivityLabels[value] ?? value.replaceAll("_", " ");
}

async function invalidateLeads(queryClient: ReturnType<typeof useQueryClient>) {
  await queryClient.invalidateQueries({ queryKey: leadsKeys.all });
}
