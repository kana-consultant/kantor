import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Banknote, CalendarClock, CreditCard, Plus } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { PermissionGate } from "@/components/shared/permission-gate";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { SubscriptionForm } from "@/components/shared/subscription-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRBAC } from "@/hooks/use-rbac";
import { formatIDR } from "@/lib/currency";
import { extractDateInputValue, formatCalendarDate, formatDateTime, getCalendarDayDifference } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { employeesKeys, listEmployees } from "@/services/hris-employees";
import {
  createSubscription,
  deleteSubscription,
  getSubscriptionSummary,
  listSubscriptionAlerts,
  listSubscriptions,
  markSubscriptionAlertRead,
  subscriptionsKeys,
  updateSubscription,
} from "@/services/hris-subscriptions";
import type { Subscription, SubscriptionFormValues } from "@/types/hris";

const billingCycleLabels: Record<Subscription["billing_cycle"], string> = {
  monthly: "per bulan",
  quarterly: "per 3 bulan",
  yearly: "per tahun",
};

export const Route = createFileRoute("/_authenticated/hris/subscriptions")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisSubscriptionView);
  },
  component: SubscriptionsPage,
});

function SubscriptionsPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<Subscription | null>(null);
  const [subscriptionToDelete, setSubscriptionToDelete] = useState<Subscription | null>(null);

  const employeesQuery = useQuery({
    queryKey: employeesKeys.list({ page: 1, perPage: 100, search: "", department: "", status: "" }),
    queryFn: () => listEmployees({ page: 1, perPage: 100, search: "", department: "", status: "" }),
  });

  const subscriptionsQuery = useQuery({
    queryKey: subscriptionsKeys.list(),
    queryFn: listSubscriptions,
  });

  const summaryQuery = useQuery({
    queryKey: subscriptionsKeys.summary(),
    queryFn: getSubscriptionSummary,
  });

  const alertsQuery = useQuery({
    queryKey: subscriptionsKeys.alerts(),
    queryFn: listSubscriptionAlerts,
  });

  const createMutation = useMutation({
    mutationFn: createSubscription,
    onSuccess: async () => {
      setIsCreateOpen(false);
      await invalidateSubscriptionQueries(queryClient);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { subscriptionId: string; values: SubscriptionFormValues }) =>
      updateSubscription(payload.subscriptionId, payload.values),
    onSuccess: async () => {
      setEditingSubscription(null);
      await invalidateSubscriptionQueries(queryClient);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteSubscription,
    onSuccess: async () => {
      setSubscriptionToDelete(null);
      await invalidateSubscriptionQueries(queryClient);
    },
  });

  const markReadMutation = useMutation({
    mutationFn: markSubscriptionAlertRead,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: subscriptionsKeys.alerts() });
    },
  });

  const unreadAlerts = (alertsQuery.data ?? []).filter((alert) => !alert.is_read);
  const columns: Array<DataTableColumn<Subscription>> = [
    {
      id: "name",
      header: "Langganan",
      accessor: "name",
      sortable: true,
      cell: (subscription) => (
        <div className="space-y-1">
          <p className="font-semibold text-text-primary">{subscription.name}</p>
          <p className="text-sm text-text-secondary">
            {subscription.vendor} | {subscription.category}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessor: "status",
      sortable: true,
      cell: (subscription) => (
        <StatusBadge status={subscription.status} variant="subscription-status" />
      ),
    },
    {
      id: "cost",
      header: "Biaya",
      accessor: "cost_amount",
      numeric: true,
      align: "right",
      sortable: true,
      cell: (subscription) => (
        <div className="space-y-1 text-right tabular-nums">
          <p>{formatIDR(subscription.cost_amount)}</p>
          <p className="text-xs text-text-secondary">{billingCycleLabels[subscription.billing_cycle]}</p>
        </div>
      ),
    },
    {
      id: "renewal",
      header: "Perpanjangan",
      accessor: "renewal_date",
      sortable: true,
      cell: (subscription) => (
        <div className="space-y-1">
          <p className="text-sm text-text-primary">
            {formatCalendarDate(subscription.renewal_date)}
          </p>
          <StatusBadge status={renewalAlertLabel(subscription.renewal_date)} variant="renewal-alert" />
        </div>
      ),
    },
    {
      id: "pic",
      header: "PIC",
      accessor: "pic_employee_name",
      sortable: true,
      cell: (subscription) => (
        <span className="text-sm text-text-secondary">{subscription.pic_employee_name || "-"}</span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (subscription) => (
        <div className="flex justify-end gap-2">
          <PermissionGate permission={permissions.hrisSubscriptionEdit}>
            <Button onClick={() => setEditingSubscription(subscription)} size="sm" type="button" variant="outline">
              Edit
            </Button>
          </PermissionGate>
          {hasPermission(permissions.hrisSubscriptionDelete) ? (
            <Button
              disabled={deleteMutation.isPending && deleteMutation.variables === subscriptionToDelete?.id}
              onClick={() => setSubscriptionToDelete(subscription)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Hapus
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description="Pantau biaya langganan software, jadwal perpanjangan, dan penanggung jawabnya."
        title="Langganan"
      >
        <PermissionGate permission={permissions.hrisSubscriptionView}>
          <ExportButton
            endpoint="/hris/subscriptions/export"
            filename="subscriptions-report"
            formats={["pdf", "xlsx"]}
          />
        </PermissionGate>
        <PermissionGate permission={permissions.hrisSubscriptionCreate}>
          <Button onClick={() => setIsCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Tambah langganan
          </Button>
        </PermissionGate>
      </PageHeader>

      <div className="stat-strip">
        <StatCard
          helper="Rata-rata biaya langganan per bulan"
          icon={Banknote}
          label="Total bulanan"
          mono
          tone="hr"
          value={formatIDR(summaryQuery.data?.total_monthly_cost ?? 0)}
        />
        <StatCard
          helper="Perkiraan biaya langganan per tahun"
          icon={CalendarClock}
          label="Total tahunan"
          mono
          tone="hr"
          value={formatIDR(summaryQuery.data?.total_yearly_cost ?? 0)}
        />
        <StatCard
          helper={`${unreadAlerts.length} pengingat perpanjangan belum dibaca`}
          icon={CreditCard}
          label="Langganan aktif"
          tone="hr"
          value={String(summaryQuery.data?.active_count ?? 0)}
        />
      </div>

      <Card className="p-6">
        <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h4 className="text-base font-semibold text-text-primary">Belum dibaca</h4>
          </div>
          <StatusBadge
            status={unreadAlerts.length > 0 ? `${unreadAlerts.length} belum dibaca` : "Tidak ada yang belum dibaca"}
          />
        </div>
        <div className="mt-5 space-y-3">
          {unreadAlerts.length === 0 ? (
            <p className="text-sm text-text-secondary">Tidak ada pengingat perpanjangan yang belum dibaca.</p>
          ) : (
            unreadAlerts.map((alert) => (
              <div
                className="flex flex-col gap-3 rounded-md border border-border bg-surface-muted px-4 py-4 md:flex-row md:items-center md:justify-between"
                key={alert.id}
              >
                <div className="space-y-2">
                  <p className="font-semibold text-text-primary">{alert.subscription_name}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={alert.alert_type} variant="renewal-alert" />
                    <span className="text-sm text-text-secondary">
                      {formatDateTime(alert.created_at)}
                    </span>
                  </div>
                </div>
                <Button
                  disabled={markReadMutation.isPending}
                  onClick={() => markReadMutation.mutate(alert.id)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Tandai dibaca
                </Button>
              </div>
            ))
          )}
        </div>
      </Card>

      <SubscriptionForm
        description="Isi jadwal perpanjangan, penanggung jawab, dan kredensial terenkripsi."
        employees={employeesQuery.data?.items ?? []}
        isOpen={isCreateOpen}
        isSubmitting={createMutation.isPending}
        onCancel={() => setIsCreateOpen(false)}
        onSubmit={(values) => createMutation.mutate(values)}
        submitLabel="Buat langganan"
        title="Langganan baru"
      />

      {editingSubscription ? (
        <SubscriptionForm
          defaultValues={toSubscriptionFormValues(editingSubscription)}
          description="Perbarui penanggung jawab, jadwal perpanjangan, dan catatan."
          employees={employeesQuery.data?.items ?? []}
          isOpen={Boolean(editingSubscription)}
          isSubmitting={updateMutation.isPending}
          onCancel={() => setEditingSubscription(null)}
          onSubmit={(values) => updateMutation.mutate({ subscriptionId: editingSubscription.id, values })}
          submitLabel="Simpan perubahan"
          title={`Edit ${editingSubscription.name}`}
        />
      ) : null}

      {subscriptionsQuery.error instanceof Error ? (
        <Card className="p-6 text-sm text-error">{subscriptionsQuery.error.message}</Card>
      ) : null}

      <DataTable
        columns={columns}
        data={subscriptionsQuery.data ?? []}
        emptyActionLabel={hasPermission(permissions.hrisSubscriptionCreate) ? "Tambah langganan" : undefined}
        emptyDescription="Belum ada langganan tercatat. Mulai dengan menambahkan yang pertama."
        emptyTitle="Langganan tidak ditemukan"
        getRowId={(subscription) => subscription.id}
        loading={subscriptionsQuery.isLoading}
        loadingRows={6}
        onEmptyAction={hasPermission(permissions.hrisSubscriptionCreate) ? () => setIsCreateOpen(true) : undefined}
      />

      <ConfirmDialog
        confirmLabel="Hapus langganan"
        description={
          subscriptionToDelete
            ? `Langganan "${subscriptionToDelete.name}" beserta pengingat perpanjangannya akan dihapus.`
            : ""
        }
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(subscriptionToDelete)}
        onClose={() => setSubscriptionToDelete(null)}
        onConfirm={() => {
          if (subscriptionToDelete) {
            deleteMutation.mutate(subscriptionToDelete.id);
          }
        }}
        title={subscriptionToDelete ? `Hapus ${subscriptionToDelete.name}?` : "Hapus langganan?"}
      />
    </div>
  );
}

async function invalidateSubscriptionQueries(queryClient: ReturnType<typeof useQueryClient>) {
  await queryClient.invalidateQueries({ queryKey: subscriptionsKeys.all });
}

function toSubscriptionFormValues(subscription: Subscription): SubscriptionFormValues {
  return {
    name: subscription.name,
    vendor: subscription.vendor,
    description: subscription.description ?? "",
    cost_amount: subscription.cost_amount,
    cost_currency: subscription.cost_currency,
    billing_cycle: subscription.billing_cycle,
    start_date: extractDateInputValue(subscription.start_date),
    renewal_date: extractDateInputValue(subscription.renewal_date),
    status: subscription.status,
    pic_employee_id: subscription.pic_employee_id ?? "",
    category: subscription.category,
    login_credentials: subscription.login_credentials ?? "",
    notes: subscription.notes ?? "",
  };
}

function renewalAlertLabel(renewalDate: string) {
  const diffDays = getCalendarDayDifference(renewalDate);
  if (diffDays === null) {
    return "";
  }
  if (diffDays <= 1) {
    return "1_day";
  }
  if (diffDays <= 7) {
    return "7_days";
  }
  if (diffDays <= 30) {
    return "30_days";
  }
  return "";
}
