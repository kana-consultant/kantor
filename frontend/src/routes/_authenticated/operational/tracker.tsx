import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Clock3 } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { ViewTabs } from "@/components/shared/view-tabs";
import { ReminderSettingsCard } from "@/components/tracker-reminder/reminder-settings-card";
import { ActivityOverview } from "@/components/tracker/activity-overview";
import { SiteCategories } from "@/components/tracker/site-categories";
import { TeamActivity } from "@/components/tracker/team-activity";
import { TrackerRangeFields, useTrackerRange, type TrackerRange } from "@/components/tracker/tracker-range";
import { TrackerStatusPanel } from "@/components/tracker/tracker-status";
import { useTrackerStatus, type TrackerStatus } from "@/components/tracker/use-tracker-status";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { getMyTrackerActivity, trackerKeys } from "@/services/operational-tracker";

export const Route = createFileRoute("/_authenticated/operational/tracker")({
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalTrackerView);
  },
  component: OperationalTrackerPage,
});

type View = "mine" | "team" | "sites" | "reminder";

function OperationalTrackerPage() {
  const { hasPermission } = useRBAC();
  const [view, setView] = useState<View>("mine");
  const [range, setRange] = useTrackerRange();
  // Here and not in the first tab: looking for the extension takes a moment, and
  // once per visit is enough.
  const status = useTrackerStatus();

  const views: { value: View; label: string }[] = [
    { value: "mine", label: "Aktivitas saya" },
    ...(hasPermission(permissions.operationalTrackerViewTeam) ? [{ value: "team" as const, label: "Aktivitas tim" }] : []),
    ...(hasPermission(permissions.operationalTrackerDomainManage)
      ? [{ value: "sites" as const, label: "Kategori situs" }]
      : []),
    ...(hasPermission(permissions.operationalTrackerReminderManage)
      ? [{ value: "reminder" as const, label: "Pengingat" }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader description="Jam kerja di browser, dicatat otomatis." title="Activity Tracker" />
      {views.length > 1 ? (
        <ViewTabs label="Bagian Activity Tracker" onChange={setView} options={views} value={view} />
      ) : null}
      {view === "mine" ? <MyActivity onRangeChange={setRange} range={range} status={status} /> : null}
      {view === "team" ? <TeamActivity onRangeChange={setRange} range={range} /> : null}
      {view === "sites" ? <SiteCategories /> : null}
      {view === "reminder" ? <ReminderSettingsCard /> : null}
    </div>
  );
}

function MyActivity({
  onRangeChange,
  range,
  status,
}: {
  onRangeChange: (range: TrackerRange) => void;
  range: TrackerRange;
  status: TrackerStatus;
}) {
  const activityQuery = useQuery({
    queryKey: trackerKeys.myActivity(range.from, range.to),
    queryFn: () => getMyTrackerActivity(range.from, range.to),
    refetchInterval: 60_000,
    placeholderData: (previous) => previous,
  });
  const isSettingUp = status.state === "install" || status.state === "turn-on" || status.state === "phone";
  // Someone who never recorded anything gets the steps, not empty charts.
  const isNew = isSettingUp && !status.consented && range.preset === "today" && !hasActivity(activityQuery.data);

  return (
    <div className="space-y-6">
      <TrackerStatusPanel status={status} />
      {isNew || status.state === "checking" ? null : (
        <>
          <div className="filter-bar">
            <TrackerRangeFields onChange={onRangeChange} range={range} />
          </div>
          {activityQuery.isError ? (
            <EmptyState
              actionLabel="Coba lagi"
              description="Periksa koneksimu, lalu coba lagi."
              icon={Clock3}
              onAction={() => void activityQuery.refetch()}
              title="Aktivitasmu gagal dimuat"
            />
          ) : activityQuery.data ? (
            <ActivityOverview
              data={activityQuery.data}
              emptyDescription={
                isSettingUp
                  ? "Nyalakan tracker dulu, atau pilih rentang waktu lain."
                  : "Data pertama masuk sekitar setengah menit setelah tracker jalan. Atau pilih rentang waktu lain."
              }
              isSingleDay={range.from === range.to}
            />
          ) : (
            <OverviewSkeleton />
          )}
        </>
      )}
    </div>
  );
}

function hasActivity(data: { total_active_seconds: number; total_idle_seconds: number } | undefined) {
  return data !== undefined && data.total_active_seconds + data.total_idle_seconds > 0;
}
