import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Clock3, Moon, Target } from "lucide-react";

import { BreakdownBars } from "@/components/shared/chart-parts";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/empty-state";
import { StatCard } from "@/components/shared/stat-card";
import { Card } from "@/components/ui/card";
import { chartAxis, chartBarCursor, chartBarSize, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { formatDuration } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { TrackerActivityOverview, TrackerHourlyBreakdown, TrackerTopDomain } from "@/types/tracker";

import { formatShare, siteCategoryLabel } from "./site-category";
import { SiteRating } from "./site-rating";

const siteColumns: DataTableColumn<TrackerTopDomain>[] = [
  {
    id: "domain",
    header: "Situs",
    accessor: "domain",
    sortable: true,
    cell: (row) => <span className="break-all font-medium">{row.domain}</span>,
  },
  { id: "category", header: "Kategori", cell: (row) => siteCategoryLabel(row.category) },
  {
    id: "productive",
    header: "Penilaian",
    cell: (row) => <SiteRating isProductive={row.is_productive} isRated={row.is_rated} />,
  },
  {
    id: "duration",
    header: "Lama dibuka",
    accessor: "duration_seconds",
    sortable: true,
    numeric: true,
    align: "right",
    cell: (row) => formatDuration(row.duration_seconds),
  },
  {
    id: "percentage",
    header: "Porsi",
    accessor: "percentage",
    sortable: true,
    numeric: true,
    align: "right",
    cell: (row) => formatShare(row.percentage),
  },
];

/** What one person did in a stretch of days: on the page for yourself, in the
 *  side panel for someone of the team. */
export function ActivityOverview({
  data,
  emptyDescription,
  isPanel = false,
  isSingleDay,
}: {
  data: TrackerActivityOverview;
  emptyDescription: string;
  /** In a side panel there is no room for two charts next to each other. */
  isPanel?: boolean;
  isSingleDay: boolean;
}) {
  if (data.total_active_seconds + data.total_idle_seconds === 0) {
    return <EmptyState description={emptyDescription} icon={Clock3} title="Belum ada aktivitas" />;
  }

  return (
    <div className="space-y-6">
      <div className="stat-strip">
        <StatCard icon={Clock3} label="Waktu aktif" value={formatDuration(data.total_active_seconds)} />
        <StatCard
          helper="Browser terbuka, keyboard dan mouse diam"
          icon={Moon}
          label="Tidak aktif"
          value={formatDuration(data.total_idle_seconds)}
        />
        <StatCard
          helper="Dari waktu aktif, di situs yang dinilai produktif"
          icon={Target}
          label="Produktif"
          value={formatShare(data.productivity_score)}
        />
      </div>

      <div className={cn("grid grid-cols-1 gap-6", !isPanel && "xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]")}>
        <ChartCard
          description={isSingleDay ? undefined : "Dijumlah dari semua hari di rentang ini."}
          title="Waktu aktif per jam"
        >
          <HourlyChart hours={data.hourly_breakdown} />
        </ChartCard>
        <ChartCard title="Waktu per kategori">
          <BreakdownBars
            formatValue={formatDuration}
            rows={data.category_breakdown.map((entry) => ({
              key: entry.category,
              label: siteCategoryLabel(entry.category),
              value: entry.duration_seconds,
            }))}
          />
        </ChartCard>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-text-primary">Situs yang paling lama dibuka</h2>
        <DataTable
          columns={siteColumns}
          data={data.top_domains}
          emptyDescription="Situs muncul di sini setelah ada waktu aktif yang tercatat."
          emptyTitle="Belum ada situs"
          getRowId={(row) => row.domain}
        />
      </section>
    </div>
  );
}

export function ChartCard({ children, description, title }: { children: ReactNode; description?: string; title: string }) {
  return (
    <Card className="flex flex-col p-5">
      <h2 className="text-base font-semibold text-text-primary">{title}</h2>
      {description ? <p className="mt-0.5 text-sm text-text-secondary">{description}</p> : null}
      <div className="mt-5 flex-1">{children}</div>
    </Card>
  );
}

/** Office hours, and earlier or later when there was activity then. */
function visibleHours(hours: TrackerHourlyBreakdown[]) {
  const active = hours.filter((entry) => entry.duration_seconds > 0).map((entry) => entry.hour);
  const first = Math.min(8, ...active);
  const last = Math.max(17, ...active);
  return hours.filter((entry) => entry.hour >= first && entry.hour <= last);
}

/** Round values for the axis: quarters of an hour, or whole hours. */
function durationTicks(largest: number) {
  const step = largest <= 3600 ? 900 : Math.ceil(largest / 3600 / 4) * 3600;
  const count = Math.max(1, Math.ceil(largest / step));
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

function HourlyChart({ hours }: { hours: TrackerHourlyBreakdown[] }) {
  const data = visibleHours(hours).map((entry) => ({
    hour: String(entry.hour).padStart(2, "0"),
    duration: entry.duration_seconds,
  }));
  const ticks = durationTicks(Math.max(...data.map((entry) => entry.duration), 0));

  return (
    <div className="h-full min-h-64">
      <ResponsiveContainer height="100%" minWidth={1} width="100%">
        <BarChart accessibilityLayer data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid {...chartGrid} vertical={false} />
          <XAxis dataKey="hour" {...chartAxis} />
          <YAxis
            {...chartAxis}
            domain={[0, ticks[ticks.length - 1] ?? 0]}
            tickFormatter={(value: number) => (value === 0 ? "0" : formatDuration(value))}
            ticks={ticks}
            width={64}
          />
          <Tooltip
            {...chartTooltip}
            cursor={chartBarCursor}
            formatter={(value) => [formatDuration(Number(value)), "Waktu aktif"]}
            labelFormatter={(label) => `${label}.00 sampai ${label}.59`}
          />
          <Bar dataKey="duration" fill="var(--module-primary)" maxBarSize={chartBarSize} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
