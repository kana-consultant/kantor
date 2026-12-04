import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Building2, Clock3, HandCoins, Plus, Search, Wallet } from "lucide-react";
import { z } from "zod";

import { formatShortDate } from "@/components/contracts/contract-display";
import {
  DebtProgress,
  DebtStatusPill,
  debtPartyName,
  debtStatusLabels,
  debtStatusValues,
} from "@/components/debts/debt-display";
import { DebtFormDialog } from "@/components/debts/debt-form-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRBAC } from "@/hooks/use-rbac";
import { formatIDR } from "@/lib/currency";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { debtsKeys, getDebtSummary, listDebts } from "@/services/hris-debts";
import type { Debt, DebtKind, DebtStatus } from "@/types/debts";

const searchSchema = z.object({
  tab: z.enum(["employee", "external"]).optional().catch(undefined),
  status: z.enum(debtStatusValues).optional().catch(undefined),
  page: z.number().int().min(1).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/hris/kasbon/")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisDebtView);
  },
  component: KasbonPage,
});

const perPage = 20;

function KasbonPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { hasPermission } = useRBAC();
  const canManage = hasPermission(permissions.hrisDebtManage);
  const seesAll = canManage || hasPermission(permissions.hrisDebtViewAll);
  const canCreate = hasPermission(permissions.hrisDebtCreate);
  const tab: DebtKind = seesAll ? (search.tab ?? "employee") : "employee";
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim(), 350);
  const [dialog, setDialog] = useState<DebtKind | null>(null);

  const setSearch = (patch: Partial<z.infer<typeof searchSchema>>) =>
    void navigate({ search: (previous) => ({ ...previous, page: undefined, ...patch }) });

  const filters = { kind: tab, status: search.status, search: debouncedQuery, page: search.page ?? 1, perPage };
  const listQuery = useQuery({ queryKey: debtsKeys.list(filters), queryFn: () => listDebts(filters) });
  const summaryQuery = useQuery({ queryKey: debtsKeys.summary(), queryFn: getDebtSummary });
  const summary = summaryQuery.data;
  const openDebt = (debt: Debt) => void navigate({ to: "/hris/kasbon/$debtId", params: { debtId: debt.id } });

  const columns: Array<DataTableColumn<Debt>> = [
    {
      id: "party",
      header: tab === "employee" ? "Karyawan" : "Pemberi pinjaman",
      mobilePrimary: true,
      cell: (debt) => (
        <div className="min-w-[180px] space-y-0.5">
          <p className="font-semibold text-text-primary">{debtPartyName(debt)}</p>
          <p className="line-clamp-1 text-[12px] text-text-secondary">{debt.title}</p>
        </div>
      ),
    },
    {
      id: "principal",
      header: "Pinjaman",
      numeric: true,
      cell: (debt) => <span className="whitespace-nowrap font-semibold tabular-nums text-text-primary">{formatIDR(debt.principal_amount)}</span>,
    },
    {
      id: "progress",
      header: "Pembayaran",
      cell: (debt) =>
        debt.status === "active" || debt.status === "paid_off" ? (
          <div className="space-y-1">
            <DebtProgress compact debt={debt} />
            {debt.pending_installment_count > 0 ? (
              <p className="text-[12px] font-semibold text-warning">{debt.pending_installment_count} bukti cicilan menunggu verifikasi</p>
            ) : null}
          </div>
        ) : (
          <span className="text-[12px] text-text-tertiary">Belum berjalan</span>
        ),
    },
    {
      id: "date",
      header: tab === "employee" ? "Dicairkan" : "Diterima",
      hideOnMobile: true,
      cell: (debt) => (
        <span className="whitespace-nowrap text-text-secondary">
          {debt.disbursed_on ? formatShortDate(debt.disbursed_on) : `Diajukan ${formatShortDate(debt.created_at.slice(0, 10))}`}
        </span>
      ),
    },
    { id: "status", header: "Status", cell: (debt) => <DebtStatusPill status={debt.status} /> },
  ];

  const total = listQuery.data?.meta.total ?? 0;
  const page = search.page ?? 1;
  const pages = Math.max(1, Math.ceil(total / perPage));

  return (
    <div className="space-y-6">
      <Card className="p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h3 className="text-[28px] font-[700] text-text-primary">Kasbon</h3>
            <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-text-secondary">
              {seesAll
                ? "Pinjaman karyawan dan utang kantor ke pihak luar: pengajuan, persetujuan, pencairan, sampai cicilan terakhir, lengkap dengan bukti transfer."
                : "Ajukan kasbon ke kantor dan pantau sisa cicilanmu. Bukti pencairan dan setiap cicilan tersimpan di sini."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {canManage ? (
              <Button onClick={() => setDialog("external")} type="button" variant="outline">
                <Building2 className="h-4 w-4" />
                Catat utang kantor
              </Button>
            ) : null}
            {canCreate ? (
              <Button onClick={() => setDialog("employee")} type="button" variant="hr">
                <Plus className="h-4 w-4" />
                {canManage ? "Kasbon baru" : "Ajukan kasbon"}
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {summary ? (
        <div className={cn("grid gap-4 sm:grid-cols-2", seesAll ? "2xl:grid-cols-4" : "xl:grid-cols-3")}>
          <StatCard
            helper={`${summary.employee_active} kasbon berjalan`}
            icon={HandCoins}
            label={summary.self ? "Sisa kasbon saya" : "Sisa kasbon karyawan"}
            tone="hr"
            value={formatIDR(summary.employee_outstanding)}
          />
          <StatCard
            helper={
              summary.pending_repayments > 0
                ? `+ ${summary.pending_repayments} bukti cicilan menunggu verifikasi`
                : summary.self
                  ? "Pengajuan yang belum ditinjau HR"
                  : "Perlu disetujui atau ditolak"
            }
            icon={Clock3}
            label="Menunggu persetujuan"
            tone="warning"
            value={String(summary.pending_requests)}
          />
          <StatCard
            helper="Disetujui, dana belum ditransfer"
            icon={Wallet}
            label="Belum dicairkan"
            tone="info"
            value={String(summary.approved_unpaid)}
          />
          {seesAll ? (
            <StatCard
              helper={`Ke pihak luar · ${summary.external_active} berjalan`}
              icon={Building2}
              label="Utang kantor"
              tone="error"
              value={formatIDR(summary.external_outstanding)}
            />
          ) : null}
        </div>
      ) : null}

      {seesAll ? (
        <div className="flex gap-1 border-b border-border" role="tablist">
          {(
            [
              ["employee", "Kasbon karyawan"],
              ["external", "Utang kantor"],
            ] as const
          ).map(([value, label]) => (
            <button
              aria-selected={tab === value}
              className={cn(
                "-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors",
                tab === value ? "border-hr text-hr" : "border-transparent text-text-secondary hover:text-text-primary",
              )}
              key={value}
              onClick={() => setSearch({ tab: value === "employee" ? undefined : value, status: undefined })}
              role="tab"
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <Card className="space-y-4 p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
            <Input
              aria-label="Cari kasbon"
              className="h-10 pl-9"
              onChange={(event) => {
                setQuery(event.target.value);
                if (search.page) setSearch({});
              }}
              placeholder={tab === "employee" ? "Cari nama atau keperluan" : "Cari pemberi pinjaman atau keperluan"}
              value={query}
            />
          </div>
          <div className="w-full lg:w-[240px]">
            <Select
              aria-label="Filter status"
              onValueChange={(value) => setSearch({ status: (value || undefined) as DebtStatus | undefined })}
              options={[
                { value: "", label: "Semua status" },
                ...debtStatusValues
                  .filter((value) => tab === "employee" || value === "active" || value === "paid_off")
                  .map((value) => ({ value, label: debtStatusLabels[value] })),
              ]}
              value={search.status ?? ""}
            />
          </div>
        </div>
        {listQuery.error instanceof Error ? (
          <p className="rounded-xl bg-error-light px-4 py-3 text-sm text-error-strong" role="alert">
            {listQuery.error.message}
          </p>
        ) : (
          <DataTable
            columns={columns}
            data={listQuery.data?.items ?? []}
            emptyActionLabel={tab === "employee" ? (canCreate ? (canManage ? "Kasbon baru" : "Ajukan kasbon") : undefined) : canManage ? "Catat utang kantor" : undefined}
            emptyDescription={
              tab === "employee"
                ? seesAll
                  ? "Belum ada kasbon yang cocok. Pengajuan dari karyawan akan muncul di sini."
                  : "Kamu belum punya kasbon. Ajukan kalau butuh dana darurat; HR akan meninjaunya."
                : "Belum ada utang kantor yang tercatat."
            }
            emptyTitle={tab === "employee" ? "Belum ada kasbon" : "Belum ada utang kantor"}
            getRowId={(debt) => debt.id}
            loading={listQuery.isLoading}
            onEmptyAction={() => setDialog(tab)}
            onRowClick={openDebt}
          />
        )}
        {pages > 1 ? (
          <div className="flex items-center justify-between gap-3 text-[13px] text-text-secondary">
            <span>
              Halaman {page} dari {pages} · {total} data
            </span>
            <div className="flex gap-2">
              <Button disabled={page <= 1} onClick={() => setSearch({ page: page - 1 })} size="sm" type="button" variant="outline">
                Sebelumnya
              </Button>
              <Button disabled={page >= pages} onClick={() => setSearch({ page: page + 1 })} size="sm" type="button" variant="outline">
                Berikutnya
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      <DebtFormDialog
        canManage={canManage}
        defaultKind={dialog ?? "employee"}
        isOpen={dialog !== null}
        onClose={() => setDialog(null)}
        onSaved={openDebt}
      />
    </div>
  );
}
