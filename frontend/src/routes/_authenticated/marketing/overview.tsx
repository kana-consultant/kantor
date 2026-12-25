import { useMemo } from "react";

import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  BarChart3,
  CircleDollarSign,
  Megaphone,
  Target,
  LineChart as LineChartIcon,
} from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { chartAxis, chartBarCursor, chartBarSize, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { formatIDR } from "@/lib/currency";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { getMarketingOverview, overviewKeys } from "@/services/overview";
import type { MarketingTopCampaign } from "@/types/overview";

export const Route = createFileRoute("/_authenticated/marketing/overview")({
  beforeLoad: async () => {
    await ensureModuleAccess("marketing");
    await ensurePermission(permissions.marketingOverview);
  },
  component: MarketingOverviewPage,
});

function MarketingOverviewPage() {
  const navigate = useNavigate();
  const { hasPermission } = useRBAC();
  const canManageCampaigns = hasPermission(permissions.marketingCampaignCreate);
  const canManageAds = hasPermission(permissions.marketingAdsMetricsCreate);
  const overviewQuery = useQuery({
    queryKey: overviewKeys.marketing(),
    queryFn: getMarketingOverview,
  });

  const topCampaignColumns = useMemo<Array<DataTableColumn<MarketingTopCampaign>>>(
    () => [
      {
        id: "campaign",
        header: "Campaign",
        cell: (row) => (
          <div>
            <p className="font-semibold text-text-primary">{row.campaign_name}</p>
            <div className="mt-2">
              <StatusBadge status={row.status} variant="campaign-status" />
            </div>
          </div>
        ),
      },
      {
        id: "spent",
        header: "Spent",
        accessor: "total_spent",
        align: "right",
        numeric: true,
        cell: (row) => formatIDR(row.total_spent),
      },
      {
        id: "roas",
        header: "ROAS",
        accessor: "roas",
        align: "right",
        numeric: true,
        cell: (row) => formatRoas(row.roas),
      },
    ],
    [],
  );

  if (overviewQuery.isLoading) {
    return <OverviewSkeleton />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <EmptyState
        actionLabel="Open campaigns"
        description="Data overview marketing belum bisa dimuat. Anda masih bisa lanjut dari halaman campaigns, ads metrics, atau leads."
        icon={AlertTriangle}
        onAction={() => void navigate({ to: "/marketing/campaigns" })}
        title="Overview tidak tersedia"
      />
    );
  }

  const overview = overviewQuery.data;
  const roasTone =
    overview.overall_roas == null
      ? "info"
      : overview.overall_roas > 3
        ? "success"
        : overview.overall_roas >= 1
          ? "warning"
          : "error";

  return (
    <div className="space-y-6">
      <PageHeader
        description="Pantau campaign aktif, ads spend bulan ini, ROAS trend, dan kondisi funnel leads tanpa pindah halaman."
        title="Overview Marketing"
      >
        <Button onClick={() => void navigate({ to: "/marketing/campaigns" })}>
          {canManageCampaigns ? "Manage Campaigns" : "View Campaigns"}
        </Button>
        {canManageAds && (
          <Button
            onClick={() => void navigate({ to: "/marketing/ads-metrics" })}
            variant="secondary"
          >
            Open Ads Metrics
          </Button>
        )}
      </PageHeader>

      <div className="stat-strip">
        <StatCard
          helper="Campaign dengan status ideation sampai live."
          icon={Megaphone}
          label="Active Campaigns"
          tone="mkt"
          value={overview.active_campaigns.toLocaleString("id-ID")}
        />
        <StatCard
          helper="Akumulasi amount spent bulan berjalan."
          icon={CircleDollarSign}
          label="Total Ads Spent"
          mono
          tone="mkt"
          value={formatIDR(overview.total_ads_spent)}
        />
        <StatCard
          helper="Revenue dibandingkan dengan total spend bulan ini."
          icon={BarChart3}
          label="Overall ROAS"
          tone={roasTone}
          value={formatRoas(overview.overall_roas)}
        />
        <StatCard
          helper={`${overview.conversion_rate.toFixed(2)}% conversion rate`}
          icon={Target}
          label="Total Leads"
          tone="info"
          value={overview.total_leads.toLocaleString("id-ID")}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-text-primary">ROAS 6 bulan terakhir</h2>
          <div className="mt-4 h-[280px]">
            {overview.roas_trend.some((item) => Number(item.roas) > 0) ? (
              <ResponsiveContainer height="100%" minHeight={240} minWidth={1} width="100%">
                <LineChart data={overview.roas_trend}>
                  <CartesianGrid {...chartGrid} vertical={false} />
                  <XAxis dataKey="label" {...chartAxis} />
                  <YAxis {...chartAxis} />
                  <Tooltip
                    {...chartTooltip}
                    formatter={(value) => formatRoas(Number(value))}
                  />
                  <Line
                    dataKey="roas"
                    dot={{ fill: "var(--module-primary)", r: 4, stroke: "hsl(var(--surface))", strokeWidth: 2 }}
                    name="ROAS"
                    stroke="var(--module-primary)"
                    strokeWidth={2}
                    type="monotone"
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                className="h-full"
                description="Isi metrik iklan di Ads Metrics, lalu trennya muncul di sini."
                icon={LineChartIcon}
                title="Belum ada data ROAS"
              />
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-text-primary">Leads per tahap</h2>
          <div className="mt-4 h-[280px]">
            {overview.leads_by_stage.some((item) => item.lead_count > 0) ? (
              <ResponsiveContainer height="100%" minHeight={240} minWidth={1} width="100%">
                <BarChart data={overview.leads_by_stage} layout="vertical" margin={{ left: 24 }}>
                  <CartesianGrid {...chartGrid} horizontal={false} />
                  <XAxis allowDecimals={false} {...chartAxis} type="number" />
                  <YAxis dataKey="label" {...chartAxis} type="category" width={96} />
                  <Tooltip {...chartTooltip} cursor={chartBarCursor} />
                  <Bar dataKey="lead_count" fill="var(--module-primary)" maxBarSize={chartBarSize} name="Leads" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                className="h-full"
                description="Pipeline akan muncul saat lead mulai masuk dari channel marketing."
                icon={Target}
                title="Belum ada leads"
              />
            )}
          </div>
        </Card>
      </div>

      <section>
        <h2 className="text-base font-semibold text-text-primary">Campaign dengan ROAS terbaik bulan ini</h2>
        <div className="mt-3">
          <DataTable
            columns={topCampaignColumns}
            data={overview.top_campaigns}
            emptyDescription="Campaign dengan ROAS terbaik akan muncul saat ads metrics bulan ini sudah terisi."
            emptyTitle="Belum ada campaign ranking"
            getRowId={(row) => row.campaign_id}
          />
        </div>
      </section>
    </div>
  );
}

function formatRoas(value?: number | null) {
  if (value == null) {
    return "-";
  }

  return `${value.toFixed(2)}x`;
}
