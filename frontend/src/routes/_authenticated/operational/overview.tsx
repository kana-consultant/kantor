import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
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
  Activity,
  AlertTriangle,
  FolderKanban,
  ListChecks,
  Users,
} from "lucide-react";

import { ChartLegend, DonutBreakdown } from "@/components/shared/chart-parts";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRBAC } from "@/hooks/use-rbac";
import { chartAxis, chartBarCursor, chartBarSize, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { formatDateTime, formatDayKey } from "@/lib/date";
import { overviewKeys, getOperationalOverview } from "@/services/overview";
import type { OperationalProjectTasks } from "@/types/overview";

// The same three parts, in the same colours, in both charts of open tasks.
const openTaskParts = [
  { key: "overdue", label: "Terlambat", color: "var(--chart-5)" },
  { key: "in_progress", label: "Dikerjakan", color: "var(--chart-1)" },
  { key: "not_started", label: "Belum dikerjakan", color: "var(--chart-other)" },
] as const;

export const Route = createFileRoute("/_authenticated/operational/overview")({
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalOverview);
  },
  component: OperationalOverviewPage,
});

function OperationalOverviewPage() {
  const navigate = useNavigate();
  const { hasPermission } = useRBAC();
  const [canRenderCharts, setCanRenderCharts] = useState(true);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const canCreateProject = hasPermission(permissions.operationalProjectCreate);
  const overviewQuery = useQuery({
    queryKey: overviewKeys.operational(),
    queryFn: getOperationalOverview,
  });

  useEffect(() => {
    const node = chartContainerRef.current;
    if (!node) {
      return undefined;
    }

    const updateChartReadiness = () => {
      const { width, height } = node.getBoundingClientRect();
      setCanRenderCharts(width > 0 && height > 0);
    };

    updateChartReadiness();
    const frameId = window.requestAnimationFrame(updateChartReadiness);

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }
      const { width, height } = entry.contentRect;
      setCanRenderCharts(width > 0 && height > 0);
    });

    observer.observe(node);
    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
    };
  }, []);

  if (overviewQuery.isLoading) {
    return <OverviewSkeleton />;
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <EmptyState
        actionLabel="Buka project"
        description="Ringkasan operasional belum bisa dimuat. Buka daftar project untuk lanjut bekerja."
        icon={AlertTriangle}
        onAction={() => void navigate({ to: "/operational/projects" })}
        title="Overview tidak tersedia"
      />
    );
  }

  const overview = overviewQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan Operasional"
      >
        <Button onClick={() => void navigate({ to: "/operational/projects" })}>
          {canCreateProject ? "Kelola project" : "Lihat project"}
        </Button>
      </PageHeader>

      <div className="stat-strip">
        <StatCard
          icon={FolderKanban}
          label="Total project"
          tone="ops"
          value={overview.total_projects.toLocaleString("id-ID")}
        />
        <StatCard
          helper="Di kolom In Progress"
          icon={Activity}
          label="Task aktif"
          tone="ops"
          value={overview.active_tasks.toLocaleString("id-ID")}
        />
        <StatCard
          helper="Lewat deadline, belum Done"
          icon={AlertTriangle}
          label="Task terlambat"
          tone={overview.overdue_tasks > 0 ? "error" : "success"}
          value={overview.overdue_tasks.toLocaleString("id-ID")}
        />
        <StatCard
          icon={Users}
          label="Anggota tim"
          tone="info"
          value={overview.team_members.toLocaleString("id-ID")}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
          <Card className="min-w-0 p-5 xl:col-span-2">
            <h2 className="text-base font-semibold text-text-primary">Task selesai per minggu</h2>
            <div className="mt-4 h-[280px] min-w-0" ref={chartContainerRef}>
              {!overview.completed_by_week.some((week) => week.value > 0) ? (
                <EmptyState
                  className="h-full"
                  description="Task yang dipindah ke kolom Done akan terhitung di sini."
                  icon={ListChecks}
                  title="Belum ada task selesai 8 minggu terakhir"
                />
              ) : canRenderCharts ? (
                <ResponsiveContainer height="100%" minHeight={200} minWidth={1} width="100%">
                  <BarChart data={overview.completed_by_week} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                    <CartesianGrid {...chartGrid} vertical={false} />
                    <XAxis dataKey="key" tickFormatter={formatDayKey} {...chartAxis} />
                    <YAxis allowDecimals={false} {...chartAxis} />
                    <Tooltip
                      {...chartTooltip}
                      cursor={chartBarCursor}
                      labelFormatter={(key) => `Minggu mulai ${formatDayKey(String(key))}`}
                    />
                    <Bar dataKey="value" fill="var(--module-primary)" maxBarSize={chartBarSize} name="Task selesai" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-border/80 bg-surface-muted/30 px-6 text-center text-sm text-text-secondary">
                  Grafik mingguan sedang menyesuaikan ukuran tampilan.
                </div>
              )}
            </div>
          </Card>

          <Card className="min-w-0 p-5">
            <h2 className="text-base font-semibold text-text-primary">Task yang belum selesai</h2>
            <div className="mt-5">
              <DonutBreakdown
                emptyLabel="Semua task sudah selesai."
                formatValue={(value) => value.toLocaleString("id-ID")}
                rows={openTaskParts.map((part) => ({ ...part, value: overview.open_tasks[part.key] }))}
                totalLabel="belum selesai"
              />
            </div>
          </Card>

          <Card className="flex min-w-0 flex-col p-5">
            <h2 className="text-base font-semibold text-text-primary">Project dengan task terbanyak</h2>
            <ProjectTasksChart projects={overview.open_tasks_by_project} />
          </Card>
        </div>

        <Card className="p-5">
          <h2 className="text-base font-semibold text-text-primary">Update terkini</h2>
          <div className="-mx-3 mt-2 space-y-1">
            {overview.recent_tasks.length > 0 ? (
              overview.recent_tasks.map((task) => (
                <Link
                  className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition hover:bg-surface-muted"
                  key={task.id}
                  params={{ projectId: task.project_id }}
                  search={{ view: "board" }}
                  to="/operational/projects/$projectId"
                >
                  <ProtectedAvatar
                    alt={task.assignee_name ?? "?"}
                    avatarUrl={task.assignee_avatar}
                    className="mt-0.5 h-7 w-7 shrink-0"
                    iconClassName="h-3 w-3"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text-primary leading-snug">{task.title}</p>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <StatusBadge status={task.priority} variant="priority" />
                      <span className="text-xs text-text-tertiary">{task.project_name}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-text-tertiary">{formatDateTime(task.updated_at)}</p>
                  </div>
                </Link>
              ))
            ) : (
              <EmptyState
                className="mx-3"
                description="Update dari project yang kamu ikuti akan muncul di sini."
                icon={ListChecks}
                title="Belum ada aktivitas task"
              />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

/** Unfinished tasks per project, the late ones first. */
function ProjectTasksChart({ projects }: { projects: OperationalProjectTasks[] }) {
  if (projects.length === 0) {
    return <p className="mt-5 text-sm text-text-secondary">Semua task sudah selesai.</p>;
  }

  return (
    <>
      <ChartLegend className="mt-2" items={openTaskParts} />
      <div className="mt-4 flex-1" style={{ minHeight: Math.max(256, projects.length * 44) }}>
        <ResponsiveContainer height="100%" minHeight={256} minWidth={1} width="100%">
          <BarChart accessibilityLayer data={projects} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...chartGrid} horizontal={false} />
            <XAxis allowDecimals={false} type="number" {...chartAxis} />
            <YAxis
              dataKey="project_id"
              interval={0}
              tickFormatter={(id: string) => shorten(projects.find((project) => project.project_id === id)?.project_name ?? "")}
              type="category"
              width={128}
              {...chartAxis}
            />
            <Tooltip
              {...chartTooltip}
              cursor={chartBarCursor}
              labelFormatter={(id) => projects.find((project) => project.project_id === id)?.project_name ?? ""}
            />
            {openTaskParts.map((part) => (
              <Bar dataKey={part.key} fill={part.color} key={part.key} maxBarSize={20} name={part.label} stackId="tasks" />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

function shorten(name: string) {
  return name.length > 32 ? `${name.slice(0, 31).trimEnd()}…` : name;
}
