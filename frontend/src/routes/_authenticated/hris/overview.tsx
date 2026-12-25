import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  CreditCard,
  Landmark,
  Receipt,
  Users,
  Wallet,
} from "lucide-react";

import { ChartLegend } from "@/components/shared/chart-parts";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { chartAxis, chartBarCursor, chartBarSize, chartColors, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { formatIDR } from "@/lib/currency";
import { formatCalendarDate } from "@/lib/date";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { getHrisOverview, overviewKeys } from "@/services/overview";

export const Route = createFileRoute("/_authenticated/hris/overview")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisOverview);
  },
  component: HrisOverviewPage,
});

function HrisOverviewPage() {
  const navigate = useNavigate();
  const { hasPermission } = useRBAC();
  const canViewFinance = hasPermission(permissions.hrisFinanceView);
  const canViewReimbursement = hasPermission(permissions.hrisReimbursementView);
  const canViewSalary = hasPermission(permissions.hrisSalaryView);
  const canViewSubscription = hasPermission(permissions.hrisSubscriptionView);

  const overviewQuery = useQuery({
    queryKey: overviewKeys.hris(),
    queryFn: getHrisOverview,
  });

  if (overviewQuery.isLoading) {
    return <OverviewSkeleton />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <EmptyState
        actionLabel="Open employees"
        description="Data overview HRIS belum bisa dimuat. Anda masih bisa lanjut dari halaman employees atau reimbursements."
        icon={AlertTriangle}
        onAction={() => void navigate({ to: "/hris/employees" })}
        title="Overview tidak tersedia"
      />
    );
  }

  const overview = overviewQuery.data;
  const monthlyNetTone = overview.monthly_net >= 0 ? "success" : "error";
  const hasFinanceSeriesData = overview.income_vs_outcome.some(
    (point) => point.income !== 0 || point.outcome !== 0,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        description="Ringkasan karyawan aktif, subscription berjalan, kesehatan arus kas, dan reimbursement terbaru dalam satu layar."
        title="Overview HRIS"
      >
        <Button onClick={() => void navigate({ to: "/hris/employees" })}>Open Employees</Button>
        {canViewReimbursement && (
          <Button
            onClick={() => void navigate({ to: "/hris/reimbursements" })}
            variant="secondary"
          >
            Open Reimbursements
          </Button>
        )}
      </PageHeader>

      <div className="stat-strip">
        <StatCard
          helper="Karyawan dengan status employment active."
          icon={Users}
          label="Total Employees"
          tone="hr"
          value={overview.total_employees.toLocaleString("id-ID")}
        />
        {canViewSalary && (
          <StatCard
            helper="Total gaji bersih per bulan seluruh karyawan aktif."
            icon={Wallet}
            label="Total Payroll"
            mono
            tone="hr"
            value={formatIDR(overview.total_monthly_payroll)}
          />
        )}
        <StatCard
          helper={
            canViewSubscription
              ? `${formatIDR(overview.active_subscription_monthly_cost)} per bulan`
              : "Subscription aktif saat ini."
          }
          icon={CreditCard}
          label="Active Subscriptions"
          tone="hr"
          value={overview.active_subscriptions.toLocaleString("id-ID")}
        />
        {canViewFinance && (
          <StatCard
            helper="Income dikurangi outcome bulan berjalan."
            icon={Landmark}
            label="Monthly Net"
            mono
            tone={monthlyNetTone}
            value={formatIDR(overview.monthly_net)}
          />
        )}
        {canViewReimbursement && (
          <StatCard
            helper={`${formatIDR(overview.monthly_reimbursement_total)} diajukan bulan ini`}
            icon={Receipt}
            label="Pending Reimbursements"
            tone="warning"
            value={overview.pending_reimbursements.toLocaleString("id-ID")}
          />
        )}
      </div>

      <div className={cn("grid grid-cols-1 gap-6", canViewFinance && "xl:grid-cols-2")}>
        {canViewFinance && (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-text-primary">Arus kas 6 bulan terakhir</h2>
              <ChartLegend items={[{ label: "Pemasukan", color: chartColors.income }, { label: "Pengeluaran", color: chartColors.outcome }]} />
            </div>
            <div className="mt-6 h-[320px]">
              {hasFinanceSeriesData ? (
                <ResponsiveContainer height="100%" minHeight={240} minWidth={1} width="100%">
                  <BarChart data={overview.income_vs_outcome}>
                    <CartesianGrid {...chartGrid} vertical={false} />
                    <XAxis dataKey="label" {...chartAxis} />
                    <YAxis
                      {...chartAxis}
                      tickFormatter={(value) => compactCurrency(value)}
                    />
                    <Tooltip
                      {...chartTooltip}
                      cursor={chartBarCursor}
                      formatter={(value) => formatIDR(Number(value))}
                    />
                    <Bar dataKey="income" fill={chartColors.income} maxBarSize={chartBarSize} name="Pemasukan" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="outcome" fill={chartColors.outcome} maxBarSize={chartBarSize} name="Pengeluaran" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState
                  description="Belum ada data finance dalam 6 bulan terakhir."
                  icon={Landmark}
                  title="Belum ada transaksi"
                />
              )}
            </div>
          </Card>
        )}

          <Card className="p-5">
            <h2 className="text-base font-semibold text-text-primary">Perpanjangan 30 hari ke depan</h2>
            <div className="mt-2 divide-y divide-border">
              {overview.upcoming_renewals.length > 0 ? (
                overview.upcoming_renewals.map((item) => (
                  <div className="py-3 last:pb-0" key={item.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-text-primary">{item.name}</p>
                        <p className="mt-1 text-xs text-text-secondary">
                          {item.vendor}{item.pic_employee_name ? `, PIC ${item.pic_employee_name}` : ""}
                        </p>
                      </div>
                      <StatusBadge
                        status={alertStatus(item.days_remaining)}
                        variant="renewal-alert"
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-sm text-text-secondary">
                      <span>{formatCalendarDate(item.renewal_date)}</span>
                      {canViewSubscription && (
                        <span className="tabular-nums">{formatIDR(item.cost_amount)}</span>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  description="Belum ada subscription aktif yang jatuh tempo dalam 30 hari ke depan."
                  icon={CreditCard}
                  title="Tidak ada renewal dekat"
                />
              )}
            </div>
          </Card>
      </div>

      {canViewReimbursement && (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-text-primary">Reimbursement terbaru</h2>
          <div className="mt-2 divide-y divide-border">
            {overview.recent_reimbursements.length > 0 ? (
              overview.recent_reimbursements.map((item) => (
                <div
                  className="flex flex-col gap-2 py-3 last:pb-0 md:flex-row md:items-center md:justify-between"
                  key={item.id}
                >
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{item.title}</p>
                    <p className="mt-1 text-xs text-text-secondary">
                      {item.employee_name}, {item.category}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 md:justify-end">
                    <StatusBadge status={item.status} variant="reimbursement-status" />
                    <span className="text-sm tabular-nums text-text-primary">
                      {formatIDR(item.amount)}
                    </span>
                    <span className="text-xs text-text-tertiary">
                      {new Date(item.created_at).toLocaleDateString("id-ID")}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState
                description="Rangkuman reimbursement akan muncul di sini saat pengajuan mulai masuk."
                icon={Receipt}
                title="Belum ada reimbursement"
              />
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

function compactCurrency(value: number) {
  if (Math.abs(value) >= 1_000_000) {
    return `Rp${(value / 1_000_000).toFixed(0)}jt`;
  }
  if (Math.abs(value) >= 1_000) {
    return `Rp${(value / 1_000).toFixed(0)}rb`;
  }
  return `Rp${value}`;
}

function alertStatus(daysRemaining: number) {
  if (daysRemaining <= 1) {
    return "1_day";
  }
  if (daysRemaining <= 7) {
    return "7_days";
  }
  return "30_days";
}
