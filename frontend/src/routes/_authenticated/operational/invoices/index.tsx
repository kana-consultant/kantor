import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AlarmClock, FilePen, HandCoins, Hourglass, Plus, Search } from "lucide-react";
import { z } from "zod";

import { dueText, invoiceStateLabel, invoiceStates, InvoiceStateBadge } from "@/components/invoices/invoice-display";
import { InvoiceFormDialog } from "@/components/invoices/invoice-form-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRBAC } from "@/hooks/use-rbac";
import { formatMoney } from "@/lib/currency";
import { formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { getInvoiceOptions, getInvoiceSummary, invoiceKeys, listInvoices } from "@/services/invoices";
import type { InvoiceListItem, InvoiceSummary } from "@/types/invoice";

const searchSchema = z.object({
  state: z.enum(invoiceStates).optional().catch(undefined),
  client: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/operational/invoices/")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalInvoiceView);
  },
  component: InvoicesPage,
});

const columns: Array<DataTableColumn<InvoiceListItem>> = [
  {
    id: "title",
    header: "Invoice",
    accessor: "title",
    sortable: true,
    mobilePrimary: true,
    cell: (item) => (
      <div className="min-w-[180px] space-y-0.5">
        <p className="font-semibold text-text-primary">{item.title}</p>
        <p className="text-xs text-text-secondary">{item.invoice_number ?? "Belum ada nomor"}</p>
      </div>
    ),
  },
  { id: "client", header: "Klien", accessor: "party_name", sortable: true },
  {
    id: "due",
    header: "Jatuh tempo",
    accessor: "due_date",
    sortable: true,
    cell: (item) => (
      <div className="whitespace-nowrap">
        <p>{item.due_date ? formatCalendarDate(item.due_date) : "-"}</p>
        {item.days_left !== null ? (
          <p className={cn("text-xs", item.days_left < 0 ? "font-medium text-error-strong" : "text-text-secondary")}>{dueText(item.days_left)}</p>
        ) : null}
      </div>
    ),
  },
  {
    id: "total",
    header: "Total",
    accessor: "total",
    numeric: true,
    align: "right",
    sortable: true,
    cell: (item) => <span className="whitespace-nowrap">{formatMoney(item.total, item.currency)}</span>,
  },
  {
    id: "outstanding",
    header: "Sisa tagihan",
    accessor: "outstanding_amount",
    numeric: true,
    align: "right",
    sortable: true,
    cell: (item) => <span className="whitespace-nowrap">{item.status === "issued" ? formatMoney(item.outstanding_amount, item.currency) : "-"}</span>,
  },
  { id: "state", header: "Status", accessor: "state", sortable: true, cell: (item) => <InvoiceStateBadge state={item.state} /> },
];

function InvoicesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { hasPermission } = useRBAC();
  const canManage = hasPermission(permissions.operationalInvoiceManage);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim(), 350);

  const filters = { state: search.state ?? "", partyId: search.client ?? "", search: debouncedQuery } as const;
  const listQuery = useQuery({ queryKey: invoiceKeys.list(filters), queryFn: () => listInvoices(filters) });
  const summaryQuery = useQuery({ queryKey: invoiceKeys.summary(), queryFn: getInvoiceSummary });
  const optionsQuery = useQuery({ queryKey: invoiceKeys.options(), queryFn: getInvoiceOptions, enabled: canManage });
  const filtered = Boolean(filters.state || filters.partyId || filters.search);

  const setSearch = (patch: z.infer<typeof searchSchema>) => void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
  const openInvoice = (id: string) => void navigate({ to: "/operational/invoices/$invoiceId", params: { invoiceId: id } });

  return (
    <div className="space-y-6">
      <PageHeader description="Tagihan ke klien, dari draf sampai lunas. Bisa dibuat langsung dari milestone di SOW." title="Invoice">
        {canManage ? (
          <Button onClick={() => setCreateOpen(true)} type="button" variant="ops">
            <Plus className="h-4 w-4" />
            Invoice baru
          </Button>
        ) : null}
      </PageHeader>

      <Summary summary={summaryQuery.data} />

      <div className="space-y-4">
        <div className="filter-bar">
          <div className="filter-search relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
            <Input
              aria-label="Cari invoice"
              className="h-9 pl-9"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari judul, nomor, atau klien"
              value={query}
            />
          </div>
          <div>
            <Select
              aria-label="Filter status"
              onValueChange={(value) => setSearch({ state: (value || undefined) as (typeof invoiceStates)[number] | undefined })}
              options={[{ value: "", label: "Semua status" }, ...invoiceStates.map((value) => ({ value, label: invoiceStateLabel(value) }))]}
              value={filters.state}
            />
          </div>
          {canManage ? (
            <div>
              <Select
                aria-label="Filter klien"
                onValueChange={(value) => setSearch({ client: value || undefined })}
                options={[{ value: "", label: "Semua klien" }, ...(optionsQuery.data?.clients ?? []).map((client) => ({ value: client.id, label: client.name }))]}
                value={filters.partyId}
              />
            </div>
          ) : null}
        </div>
        {listQuery.error instanceof Error ? (
          <p className="rounded-xl bg-error-light px-4 py-3 text-sm text-error-strong" role="alert">
            {listQuery.error.message}
          </p>
        ) : (
          <DataTable
            columns={columns}
            data={listQuery.data ?? []}
            emptyActionLabel={canManage && !filtered ? "Invoice baru" : undefined}
            emptyDescription={
              filtered ? "Coba ubah pencarian atau filternya." : "Invoice yang dibuat akan muncul di sini, lengkap dengan sisa tagihan dan jatuh temponya."
            }
            emptyTitle={filtered ? "Tidak ada invoice yang cocok" : "Belum ada invoice"}
            getRowId={(item) => item.id}
            loading={listQuery.isLoading}
            onEmptyAction={() => setCreateOpen(true)}
            onRowClick={(item) => openInvoice(item.id)}
          />
        )}
      </div>

      {canManage ? (
        <InvoiceFormDialog invoice={null} isOpen={createOpen} onClose={() => setCreateOpen(false)} onSaved={(invoice) => openInvoice(invoice.id)} />
      ) : null}
    </div>
  );
}

/** Amounts in different currencies are never added up: the first is the
 *  headline, the others go under it. */
function Summary({ summary }: { summary: InvoiceSummary | undefined }) {
  const rows = summary?.currencies ?? [];
  const figure = (pick: (row: InvoiceSummary["currencies"][number]) => number, fallback: string) => {
    const amounts = rows.filter((row) => pick(row) > 0).map((row) => formatMoney(pick(row), row.currency));
    return { value: amounts[0] ?? "0", others: amounts.slice(1).join(" · "), fallback };
  };
  const count = (pick: (row: InvoiceSummary["currencies"][number]) => number) => rows.reduce((sum, row) => sum + pick(row), 0);
  const outstanding = figure((row) => row.outstanding, "Tidak ada tagihan berjalan");
  const overdue = figure((row) => row.overdue, "Tidak ada yang lewat");
  const received = figure((row) => row.received_this_month, "Belum ada pembayaran");
  const helper = (item: typeof outstanding, detail: string) => (item.value === "0" ? item.fallback : [item.others, detail].filter(Boolean).join(" · "));

  return (
    <div className="stat-strip">
      <StatCard helper={helper(outstanding, `${count((row) => row.outstanding_count)} invoice`)} icon={Hourglass} label="Belum dibayar" value={outstanding.value} />
      <StatCard
        helper={helper(overdue, `${count((row) => row.overdue_count)} invoice`)}
        icon={AlarmClock}
        label="Lewat jatuh tempo"
        tone="error"
        value={overdue.value}
      />
      <StatCard helper={helper(received, "")} icon={HandCoins} label="Diterima bulan ini" value={received.value} />
      <StatCard helper="Belum diterbitkan" icon={FilePen} label="Draf" value={String(summary?.draft_count ?? 0)} />
    </div>
  );
}
