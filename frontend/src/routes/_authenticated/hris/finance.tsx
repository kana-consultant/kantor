import { useMemo, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Controller, useForm } from "react-hook-form";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { z } from "zod";
import { ArrowDownCircle, ArrowUpCircle, Plus, Scale } from "lucide-react";

import { BreakdownBars, ChartLegend } from "@/components/shared/chart-parts";
import { ViewTabs } from "@/components/shared/view-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { FormModal } from "@/components/shared/form-modal";
import { PermissionGate } from "@/components/shared/permission-gate";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { chartAxis, chartBarCursor, chartBarSize, chartColors, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { formatIDR } from "@/lib/currency";
import { extractDateInputValue, formatCalendarDate, formatDateInputValue } from "@/lib/date";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import {
  createFinanceCategory,
  createFinanceRecord,
  deleteFinanceCategory,
  deleteFinanceRecord,
  financeKeys,
  getFinanceSummary,
  listFinanceCategories,
  listFinanceRecords,
  reviewFinanceRecord,
  submitFinanceRecord,
  updateFinanceCategory,
  updateFinanceRecord,
} from "@/services/hris-finance";
import type {
  FinanceCategory,
  FinanceCategoryFormValues,
  FinanceRecord,
  FinanceRecordFilters,
  FinanceRecordFormValues,
} from "@/types/hris";

const recordSchema = z.object({
  category_id: z.string().min(1, "Kategori wajib dipilih"),
  type: z.enum(["income", "outcome"]),
  amount: z.coerce.number().min(1, "Jumlah wajib diisi"),
  description: z.string().min(2, "Deskripsi minimal 2 karakter").max(2000),
  record_date: z.string().min(1, "Tanggal wajib diisi"),
});

const categorySchema = z.object({
  name: z.string().min(2, "Nama kategori minimal 2 karakter").max(120),
  type: z.enum(["income", "outcome"]),
});

const defaultFilters: FinanceRecordFilters = {
  page: 1,
  perPage: 20,
  type: "",
  category: "",
  month: "",
  year: String(new Date().getFullYear()),
  status: "",
};


export const Route = createFileRoute("/_authenticated/hris/finance")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisFinanceView);
  },
  component: FinancePage,
});

function FinancePage() {
  const queryClient = useQueryClient();
  const { hasPermission, hasRole } = useRBAC();
  const canManageCategories = hasRole("admin", "hris") || hasRole("super_admin");
  const [activeTab, setActiveTab] = useState<"records" | "dashboard">("records");
  const [filters, setFilters] = useState<FinanceRecordFilters>(defaultFilters);
  const [showRecordForm, setShowRecordForm] = useState(false);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<FinanceRecord | null>(null);
  const [editingCategory, setEditingCategory] = useState<FinanceCategory | null>(null);
  const [recordToDelete, setRecordToDelete] = useState<FinanceRecord | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<FinanceCategory | null>(null);
  const [recordToReject, setRecordToReject] = useState<FinanceRecord | null>(null);

  const categoriesQuery = useQuery({
    queryKey: financeKeys.categories(),
    queryFn: () => listFinanceCategories(),
  });

  const recordsQuery = useQuery({
    queryKey: financeKeys.records(filters),
    queryFn: () => listFinanceRecords(filters),
  });

  const summaryYear = Number(filters.year || new Date().getFullYear());
  const summaryQuery = useQuery({
    queryKey: financeKeys.summary(summaryYear),
    queryFn: () => getFinanceSummary(summaryYear),
  });

  const recordForm = useForm<FinanceRecordFormValues>({
    resolver: zodResolver(recordSchema) as never,
    defaultValues: {
      category_id: "",
      type: "income",
      amount: 0,
      description: "",
      record_date: formatDateInputValue(),
    },
  });

  const categoryForm = useForm<FinanceCategoryFormValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: "",
      type: "income",
    },
  });

  const createRecordMutation = useMutation({
    mutationFn: createFinanceRecord,
    onSuccess: async () => {
      resetRecordForm(recordForm);
      setShowRecordForm(false);
      setEditingRecord(null);
      await invalidateFinance(queryClient, summaryYear);
    },
  });

  const updateRecordMutation = useMutation({
    mutationFn: (payload: { recordId: string; values: FinanceRecordFormValues }) =>
      updateFinanceRecord(payload.recordId, payload.values),
    onSuccess: async () => {
      resetRecordForm(recordForm);
      setShowRecordForm(false);
      setEditingRecord(null);
      await invalidateFinance(queryClient, summaryYear);
    },
  });

  const deleteRecordMutation = useMutation({
    mutationFn: deleteFinanceRecord,
    onSuccess: async () => {
      setRecordToDelete(null);
      await invalidateFinance(queryClient, summaryYear);
    },
  });

  const submitRecordMutation = useMutation({
    mutationFn: submitFinanceRecord,
    onSuccess: async () => {
      await invalidateFinance(queryClient, summaryYear);
    },
  });

  const reviewRecordMutation = useMutation({
    mutationFn: (payload: { recordId: string; decision: "approved" | "rejected" }) =>
      reviewFinanceRecord(payload.recordId, payload.decision),
    onSuccess: async () => {
      setRecordToReject(null);
      await invalidateFinance(queryClient, summaryYear);
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: createFinanceCategory,
    onSuccess: async () => {
      categoryForm.reset({ name: "", type: "income" });
      setShowCategoryForm(false);
      await queryClient.invalidateQueries({ queryKey: financeKeys.categories() });
    },
  });

  const updateCategoryMutation = useMutation({
    mutationFn: (payload: { categoryId: string; values: FinanceCategoryFormValues }) =>
      updateFinanceCategory(payload.categoryId, payload.values),
    onSuccess: async () => {
      setEditingCategory(null);
      setShowCategoryForm(false);
      categoryForm.reset({ name: "", type: "income" });
      await queryClient.invalidateQueries({ queryKey: financeKeys.categories() });
    },
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: deleteFinanceCategory,
    onSuccess: async () => {
      setCategoryToDelete(null);
      await queryClient.invalidateQueries({ queryKey: financeKeys.categories() });
    },
  });

  const recordType = recordForm.watch("type");
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const records = recordsQuery.data?.items ?? [];
  const meta = recordsQuery.data?.meta;
  const visibleCategories = useMemo(
    () => categories.filter((item) => item.type === recordType),
    [categories, recordType],
  );
  const byCategoryRows = Object.entries(summaryQuery.data?.by_category ?? {});

  const recordColumns: Array<DataTableColumn<FinanceRecord>> = [
    {
      id: "description",
      header: "Transaksi",
      accessor: "description",
      sortable: true,
      cell: (record) => (
        <div className="space-y-1">
          <p className="font-semibold text-text-primary">{record.description}</p>
          <p className="text-sm text-text-secondary">{record.category_name}</p>
        </div>
      ),
    },
    {
      id: "type",
      header: "Tipe",
      accessor: "type",
      sortable: true,
      cell: (record) => (
        <span className={record.type === "income" ? "text-success" : "text-error"}>
          {record.type === "income" ? "Pemasukan" : "Pengeluaran"}
        </span>
      ),
    },
    {
      id: "record_date",
      header: "Tanggal",
      accessor: "record_date",
      sortable: true,
      cell: (record) => (
        <span className="text-sm text-text-secondary">
          {formatCalendarDate(record.record_date)}
        </span>
      ),
    },
    {
      id: "amount",
      header: "Nominal",
      accessor: "amount",
      numeric: true,
      align: "right",
      sortable: true,
      cell: (record) => (
        <span className={record.type === "income" ? "tabular-nums text-success" : "tabular-nums text-error"}>
          {record.type === "income" ? "+" : "-"}
          {formatIDR(record.amount)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessor: "approval_status",
      sortable: true,
      cell: (record) => (
        <StatusBadge status={record.approval_status} variant="finance-status" />
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (record) => (
        <div className="flex justify-end gap-2">
          {hasPermission(permissions.hrisFinanceEdit) && record.approval_status === "draft" ? (
            <>
              <Button
                onClick={() => {
                  setEditingRecord(record);
                  setShowRecordForm(true);
                  recordForm.reset({
                    category_id: record.category_id,
                    type: record.type,
                    amount: record.amount,
                    description: record.description,
                    record_date: extractDateInputValue(record.record_date),
                  });
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                Edit
              </Button>
              <Button
                disabled={deleteRecordMutation.isPending && deleteRecordMutation.variables === record.id}
                onClick={() => setRecordToDelete(record)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Hapus
              </Button>
            </>
          ) : null}
          {hasPermission(permissions.hrisFinanceCreate) && record.approval_status === "draft" ? (
            <Button onClick={() => submitRecordMutation.mutate(record.id)} size="sm" type="button" variant="outline">
              Ajukan
            </Button>
          ) : null}
          {hasPermission(permissions.hrisFinanceApprove) && record.approval_status === "pending_review" ? (
            <>
              <Button
                onClick={() => reviewRecordMutation.mutate({ recordId: record.id, decision: "approved" })}
                size="sm"
                type="button"
              >
                Setujui
              </Button>
              <Button
                onClick={() => setRecordToReject(record)}
                size="sm"
                type="button"
                variant="ghost"
              >
                Tolak
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const handleRecordSubmit = recordForm.handleSubmit((values) => {
    if (editingRecord) {
      updateRecordMutation.mutate({ recordId: editingRecord.id, values });
      return;
    }
    createRecordMutation.mutate(values);
  });

  const handleCategorySubmit = categoryForm.handleSubmit((values) => {
    if (editingCategory) {
      updateCategoryMutation.mutate({ categoryId: editingCategory.id, values });
      return;
    }
    createCategoryMutation.mutate(values);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        description="Catat pemasukan dan pengeluaran, ajukan untuk disetujui, dan lihat tren setahun."
        title="Keuangan"
      >
        <PermissionGate permission={permissions.hrisFinanceView}>
          <ExportButton
            endpoint="/hris/finance/export"
            filename="finance-report"
            filters={{
              category: filters.category,
              month: filters.month,
              status: filters.status,
              type: filters.type,
              year: filters.year,
            }}
            formats={["csv", "pdf", "xlsx"]}
          />
        </PermissionGate>
        {activeTab === "records" ? (
          <PermissionGate permission={permissions.hrisFinanceCreate}>
            <Button
              onClick={() => {
                setEditingRecord(null);
                resetRecordForm(recordForm);
                setShowRecordForm(true);
              }}
              type="button"
            >
              <Plus className="h-4 w-4" />
              Transaksi baru
            </Button>
          </PermissionGate>
        ) : null}
      </PageHeader>

      <ViewTabs
        label="Tampilan keuangan"
        onChange={setActiveTab}
        options={[
          { value: "records", label: "Transaksi" },
          { value: "dashboard", label: "Dashboard" },
        ]}
        value={activeTab}
      />

      {activeTab === "records" ? (
        <div className="space-y-6">
          <div className="filter-bar">
            <select
              className="field-select"
              onChange={(event) => setFilters((prev) => ({ ...prev, type: event.target.value, page: 1 }))}
              value={filters.type}
            >
              <option value="">Semua jenis</option>
              <option value="income">Pemasukan</option>
              <option value="outcome">Pengeluaran</option>
            </select>
            <select
              className="field-select"
              onChange={(event) => setFilters((prev) => ({ ...prev, category: event.target.value, page: 1 }))}
              value={filters.category}
            >
              <option value="">Semua kategori</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <Input onChange={(event) => setFilters((prev) => ({ ...prev, month: event.target.value, page: 1 }))} placeholder="Bulan" type="number" value={filters.month} />
            <Input onChange={(event) => setFilters((prev) => ({ ...prev, year: event.target.value, page: 1 }))} placeholder="Tahun" type="number" value={filters.year} />
            <select
              className="field-select"
              onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value, page: 1 }))}
              value={filters.status}
            >
              <option value="">Semua status</option>
              <option value="draft">Draf</option>
              <option value="pending_review">Menunggu review</option>
              <option value="approved">Disetujui</option>
              <option value="rejected">Ditolak</option>
            </select>
          </div>

          {recordsQuery.error instanceof Error ? (
            <Card className="p-6 text-sm text-error">{recordsQuery.error.message}</Card>
          ) : null}

          <DataTable
            columns={recordColumns}
            data={records}
            emptyDescription="Tidak ada transaksi yang cocok dengan filter ini."
            emptyTitle="Transaksi tidak ditemukan"
            getRowId={(record) => record.id}
            loading={recordsQuery.isLoading}
            loadingRows={6}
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
          />

          <PermissionGate fallback={null} permission={permissions.hrisFinanceApprove}>
            {canManageCategories ? (
              <Card className="p-6">
                <div className="mb-4">
                  <h4 className="text-base font-semibold text-text-primary">Kelola kategori</h4>
                </div>
                <div className="flex justify-end">
                  <Button
                    onClick={() => {
                      setEditingCategory(null);
                      categoryForm.reset({ name: "", type: "income" });
                      setShowCategoryForm(true);
                    }}
                    type="button"
                  >
                    <Plus className="h-4 w-4" />
                    Tambah kategori
                  </Button>
                </div>
                <div className="mt-5 grid gap-3 lg:grid-cols-2">
                  {categories.map((category) => (
                    <div className="rounded-md border border-border bg-surface-muted p-4" key={category.id}>
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="font-semibold text-text-primary">{category.name}</p>
                          <p className="text-xs text-text-secondary">{category.type === "income" ? "Pemasukan" : "Pengeluaran"}</p>
                        </div>
                        {category.is_default ? (
                          <StatusBadge status="default" />
                        ) : (
                          <div className="flex gap-2">
                            <Button
                              onClick={() => {
                                setEditingCategory(category);
                                categoryForm.reset({ name: category.name, type: category.type });
                                setShowCategoryForm(true);
                              }}
                              size="sm"
                              type="button"
                              variant="outline"
                            >
                              Edit
                            </Button>
                            <Button onClick={() => setCategoryToDelete(category)} size="sm" type="button" variant="ghost">
                              Hapus
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            ) : null}
          </PermissionGate>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="stat-strip">
            <StatCard
              helper="Pemasukan disetujui tahun ini"
              icon={ArrowUpCircle}
              label="Total pemasukan"
              mono
              tone="success"
              value={formatIDR(summaryQuery.data?.total_income ?? 0)}
            />
            <StatCard
              helper="Pengeluaran disetujui tahun ini"
              icon={ArrowDownCircle}
              label="Total pengeluaran"
              mono
              tone="error"
              value={formatIDR(summaryQuery.data?.total_outcome ?? 0)}
            />
            <StatCard
              helper="Selisih pemasukan dan pengeluaran bulan ini"
              icon={Scale}
              mono
              tone={(summaryQuery.data?.net_profit_this_month ?? 0) >= 0 ? "success" : "error"}
              label="Bersih bulan ini"
              value={formatIDR(summaryQuery.data?.net_profit_this_month ?? 0)}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card className="p-6">
              <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h4 className="text-base font-semibold text-text-primary">Pemasukan dan pengeluaran per bulan</h4>
                  <ChartLegend items={[{ label: "Pemasukan", color: chartColors.income }, { label: "Pengeluaran", color: chartColors.outcome }]} />
                </div>
                <Input
                  className="w-32"
                  onChange={(event) => setFilters((prev) => ({ ...prev, year: event.target.value || String(new Date().getFullYear()) }))}
                  type="number"
                  value={filters.year}
                />
              </div>
              <div className="mt-6 h-[320px]">
                <ResponsiveContainer height="100%" minHeight={240} minWidth={1} width="100%">
                  <BarChart data={summaryQuery.data?.monthly ?? []}>
                    <CartesianGrid {...chartGrid} vertical={false} />
                    <XAxis {...chartAxis} dataKey="month" tickFormatter={formatMonth} />
                    <YAxis {...chartAxis} tickFormatter={(value) => `${(Number(value) / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`} />
                    <Tooltip {...chartTooltip} cursor={chartBarCursor} formatter={(value) => formatIDR(Number(value))} labelFormatter={formatMonth} />
                    <Bar dataKey="income" fill={chartColors.income} maxBarSize={chartBarSize} name="Pemasukan" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="outcome" fill={chartColors.outcome} maxBarSize={chartBarSize} name="Pengeluaran" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-6">
              <div className="border-b border-border pb-4">
                <h4 className="text-base font-semibold text-text-primary">Per kategori</h4>
              </div>
              <div className="mt-5">
                <BreakdownBars
                  formatValue={formatIDR}
                  rows={byCategoryRows.map(([name, value]) => ({ key: name, label: name, value }))}
                />
              </div>
            </Card>
          </div>
        </div>
      )}

      <FormModal
        isLoading={createRecordMutation.isPending || updateRecordMutation.isPending}
        isOpen={showRecordForm}
        onClose={() => {
          setShowRecordForm(false);
          setEditingRecord(null);
          resetRecordForm(recordForm);
        }}
        onSubmit={handleRecordSubmit}
        size="lg"
        submitLabel={editingRecord ? "Simpan transaksi" : "Buat transaksi"}
        title={editingRecord ? "Edit transaksi" : "Buat transaksi"}
        subtitle="Isi kategori, nominal, dan tanggal transaksi."
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Tipe<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <select className="field-select" {...recordForm.register("type")}>
              <option value="income">Pemasukan</option>
              <option value="outcome">Pengeluaran</option>
            </select>
            {recordForm.formState.errors.type ? <p className="mt-1 text-xs font-medium text-priority-high">{recordForm.formState.errors.type.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Kategori<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <select className="field-select" {...recordForm.register("category_id")}>
              <option value="">Pilih kategori</option>
              {visibleCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            {recordForm.formState.errors.category_id ? <p className="mt-1 text-xs font-medium text-priority-high">{recordForm.formState.errors.category_id.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Jumlah<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Controller
              control={recordForm.control}
              name="amount"
              render={({ field }) => (
                <CurrencyInput
                  onBlur={field.onBlur}
                  onValueChange={field.onChange}
                  ref={field.ref}
                  value={field.value}
                />
              )}
            />
            {recordForm.formState.errors.amount ? <p className="mt-1 text-xs font-medium text-priority-high">{recordForm.formState.errors.amount.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Tanggal<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...recordForm.register("record_date")} type="date" />
            {recordForm.formState.errors.record_date ? <p className="mt-1 text-xs font-medium text-priority-high">{recordForm.formState.errors.record_date.message}</p> : null}
          </div>
          <div className="lg:col-span-2">
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Deskripsi<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...recordForm.register("description")} placeholder="Deskripsi" />
            {recordForm.formState.errors.description ? <p className="mt-1 text-xs font-medium text-priority-high">{recordForm.formState.errors.description.message}</p> : null}
          </div>
        </div>
      </FormModal>

      <FormModal
        isLoading={createCategoryMutation.isPending || updateCategoryMutation.isPending}
        isOpen={showCategoryForm}
        onClose={() => {
          setShowCategoryForm(false);
          setEditingCategory(null);
          categoryForm.reset({ name: "", type: "income" });
        }}
        onSubmit={handleCategorySubmit}
        size="sm"
        submitLabel={editingCategory ? "Simpan kategori" : "Tambah kategori"}
        title={editingCategory ? "Edit kategori keuangan" : "Tambah kategori keuangan"}
        subtitle="Kategori pemasukan dan pengeluaran yang rapi memudahkan pencatatan transaksi."
      >
        <div className="grid gap-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Nama<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <Input {...categoryForm.register("name")} placeholder="Nama kategori" />
            {categoryForm.formState.errors.name ? <p className="mt-1 text-xs font-medium text-priority-high">{categoryForm.formState.errors.name.message}</p> : null}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-text-primary">
              Tipe<span className="ml-0.5 text-priority-high">*</span>
            </label>
            <select className="field-select" {...categoryForm.register("type")}>
              <option value="income">Pemasukan</option>
              <option value="outcome">Pengeluaran</option>
            </select>
            {categoryForm.formState.errors.type ? <p className="mt-1 text-xs font-medium text-priority-high">{categoryForm.formState.errors.type.message}</p> : null}
          </div>
        </div>
      </FormModal>

      <ConfirmDialog
        confirmLabel="Hapus transaksi"
        description={recordToDelete ? `Transaksi "${recordToDelete.description}" akan dihapus permanen.` : ""}
        isLoading={deleteRecordMutation.isPending}
        isOpen={Boolean(recordToDelete)}
        onClose={() => setRecordToDelete(null)}
        onConfirm={() => {
          if (recordToDelete) {
            deleteRecordMutation.mutate(recordToDelete.id);
          }
        }}
        title={recordToDelete ? "Hapus transaksi?" : "Hapus transaksi?"}
      />

      <ConfirmDialog
        confirmLabel="Tolak transaksi"
        description={recordToReject ? `Transaksi "${recordToReject.description}" akan ditandai ditolak.` : ""}
        isLoading={reviewRecordMutation.isPending}
        isOpen={Boolean(recordToReject)}
        onClose={() => setRecordToReject(null)}
        onConfirm={() => {
          if (recordToReject) {
            reviewRecordMutation.mutate({ recordId: recordToReject.id, decision: "rejected" });
          }
        }}
        title={recordToReject ? "Tolak transaksi?" : "Tolak transaksi?"}
      />

      <ConfirmDialog
        confirmLabel="Hapus kategori"
        description={categoryToDelete ? `Kategori "${categoryToDelete.name}" akan dihapus dari pengaturan keuangan.` : ""}
        isLoading={deleteCategoryMutation.isPending}
        isOpen={Boolean(categoryToDelete)}
        onClose={() => setCategoryToDelete(null)}
        onConfirm={() => {
          if (categoryToDelete) {
            deleteCategoryMutation.mutate(categoryToDelete.id);
          }
        }}
        title={categoryToDelete ? `Hapus ${categoryToDelete.name}?` : "Hapus kategori?"}
      />
    </div>
  );
}

function resetRecordForm(form: Pick<ReturnType<typeof useForm<FinanceRecordFormValues>>, "reset">) {
  form.reset({
    category_id: "",
    type: "income",
    amount: 0,
    description: "",
    record_date: formatDateInputValue(),
  });
}

async function invalidateFinance(queryClient: ReturnType<typeof useQueryClient>, year: number) {
  await queryClient.invalidateQueries({ queryKey: financeKeys.all });
  await queryClient.invalidateQueries({ queryKey: financeKeys.summary(year) });
}

function formatMonth(month: unknown) {
  return new Date(2000, Number(month) - 1, 1).toLocaleDateString("id-ID", { month: "short" });
}
