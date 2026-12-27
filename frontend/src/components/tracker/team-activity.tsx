import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CircleDot, Clock3, Target, Users2 } from "lucide-react";

import { DonutBreakdown } from "@/components/shared/chart-parts";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DetailItem, DetailList } from "@/components/shared/detail-list";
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
import { OverviewSkeleton } from "@/components/shared/skeletons";
import { StatCard } from "@/components/shared/stat-card";
import { StatusBadge } from "@/components/shared/status-badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatCalendarDate, formatDateTime, formatDuration, formatTimeAgo } from "@/lib/date";
import {
  getTeamTrackerActivity,
  getTrackerExtensionStatus,
  getTrackerSummary,
  getTrackerUserActivity,
  listTrackerConsents,
  trackerKeys,
} from "@/services/operational-tracker";
import type { TrackerConsentAudit, TrackerTopDomain, TrackerUserSummary } from "@/types/tracker";

import { ActivityOverview, ChartCard } from "./activity-overview";
import { formatShare, siteCategoryColor, siteCategoryLabel } from "./site-category";
import { TeamCategoryChart } from "./team-category-chart";
import { TrackerRangeFields, type TrackerRange } from "./tracker-range";

// The extensions send every 30 seconds; asking more often shows nothing new.
const REFRESH_MS = 30_000;
const LIVE_MS = 5 * 60_000;

type TrackerPower = "on" | "silent" | "off";

const POWER: Record<TrackerPower, { label: string; badge: string }> = {
  on: { label: "Menyala", badge: "active" },
  silent: { label: "Tidak ada data", badge: "neutral" },
  off: { label: "Dimatikan", badge: "inactive" },
};

interface Person {
  id: string;
  name: string;
  activeSeconds: number;
  idleSeconds: number;
  score: number;
  topSite: string | null;
  categories: Record<string, number>;
  power: TrackerPower;
  tracker?: TrackerConsentAudit;
}

function trackerPower(tracker: TrackerConsentAudit | undefined): TrackerPower {
  if (!tracker?.consented) {
    return "off";
  }
  const lastData = tracker.last_activity_at ? new Date(tracker.last_activity_at).getTime() : 0;
  return Date.now() - lastData < LIVE_MS ? "on" : "silent";
}

/** Everyone who recorded something, and everyone who has a tracker: a person
 *  without hours is exactly who you want to see here. */
function listPeople(users: TrackerUserSummary[], trackers: TrackerConsentAudit[]): Person[] {
  const trackerById = new Map(trackers.map((tracker) => [tracker.user_id, tracker]));
  const people = users.map((user) => {
    const tracker = trackerById.get(user.user_id);
    trackerById.delete(user.user_id);
    return {
      id: user.user_id,
      name: user.user_name,
      activeSeconds: user.active_seconds,
      idleSeconds: user.idle_seconds,
      score: user.productivity_score,
      topSite: user.top_domain ?? null,
      categories: user.category_breakdown ?? {},
      power: trackerPower(tracker),
      tracker,
    };
  });
  for (const tracker of trackerById.values()) {
    people.push({
      id: tracker.user_id,
      name: tracker.user_name,
      activeSeconds: 0,
      idleSeconds: 0,
      score: 0,
      topSite: null,
      categories: {},
      power: trackerPower(tracker),
      tracker,
    });
  }
  return people.sort((left, right) => right.activeSeconds - left.activeSeconds || left.name.localeCompare(right.name, "id"));
}

export function TeamActivity({
  onRangeChange,
  range,
}: {
  onRangeChange: (range: TrackerRange) => void;
  range: TrackerRange;
}) {
  const [search, setSearch] = useState("");
  const [power, setPower] = useState<TrackerPower | "">("");
  const [selected, setSelected] = useState<Person | null>(null);

  const teamQuery = useQuery({
    queryKey: trackerKeys.teamActivity(range.from, range.to),
    queryFn: () => getTeamTrackerActivity(range.from, range.to),
    refetchInterval: REFRESH_MS,
    placeholderData: (previous) => previous,
  });
  const consentsQuery = useQuery({
    queryKey: trackerKeys.consents(),
    queryFn: listTrackerConsents,
    refetchInterval: REFRESH_MS,
  });
  const summaryQuery = useQuery({
    queryKey: trackerKeys.summary(range.from, range.to),
    queryFn: () => getTrackerSummary(range.from, range.to),
    placeholderData: (previous) => previous,
  });
  const versionQuery = useQuery({ queryKey: trackerKeys.extensionStatus(), queryFn: getTrackerExtensionStatus });
  const latestVersion = versionQuery.data?.latest_version;

  const people = useMemo(
    () => listPeople(teamQuery.data?.users ?? [], consentsQuery.data ?? []),
    [consentsQuery.data, teamQuery.data],
  );
  const keyword = search.trim().toLowerCase();
  const visiblePeople = people.filter(
    (person) => (!keyword || person.name.toLowerCase().includes(keyword)) && (!power || person.power === power),
  );

  const categories = new Map<string, number>();
  let activeSeconds = 0;
  let productiveSeconds = 0;
  for (const user of teamQuery.data?.users ?? []) {
    activeSeconds += user.active_seconds;
    productiveSeconds += (user.active_seconds * user.productivity_score) / 100;
    for (const [category, seconds] of Object.entries(user.category_breakdown ?? {})) {
      categories.set(category, (categories.get(category) ?? 0) + seconds);
    }
  }

  const columns: DataTableColumn<Person>[] = [
    {
      id: "name",
      header: "Nama",
      accessor: "name",
      sortable: true,
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-medium text-text-primary">{row.name}</p>
          {row.topSite ? <p className="break-all text-xs text-text-tertiary">Paling lama di {row.topSite}</p> : null}
        </div>
      ),
    },
    {
      id: "active",
      header: "Waktu aktif",
      accessor: "activeSeconds",
      sortable: true,
      numeric: true,
      align: "right",
      cell: (row) => (row.activeSeconds > 0 ? formatDuration(row.activeSeconds) : <NoData />),
    },
    {
      id: "idle",
      header: "Tidak aktif",
      accessor: "idleSeconds",
      sortable: true,
      numeric: true,
      align: "right",
      cell: (row) => (row.idleSeconds > 0 ? formatDuration(row.idleSeconds) : <NoData />),
    },
    {
      id: "score",
      header: "Produktif",
      accessor: "score",
      sortable: true,
      numeric: true,
      align: "right",
      cell: (row) => (row.activeSeconds > 0 ? formatShare(row.score) : <NoData />),
    },
    {
      id: "power",
      header: "Tracker",
      accessor: "power",
      sortable: true,
      cell: (row) => (
        <div className="space-y-1">
          <StatusBadge label={POWER[row.power].label} status={POWER[row.power].badge} />
          {row.power === "silent" && row.tracker?.last_activity_at ? (
            <p className="text-xs text-text-tertiary">Terakhir {formatTimeAgo(row.tracker.last_activity_at)}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "version",
      header: "Ekstensi",
      cell: (row) => <ExtensionVersion latest={latestVersion} version={row.tracker?.tracker_extension_version} />,
    },
  ];

  const isLoading = teamQuery.isLoading || consentsQuery.isLoading;
  const isSingleDay = range.from === range.to;

  return (
    <div className="space-y-6">
      <div className="filter-bar">
        <Input
          aria-label="Cari nama"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama"
          type="search"
          value={search}
        />
        <TrackerRangeFields onChange={onRangeChange} range={range} />
        <Select
          aria-label="Status tracker"
          onValueChange={(value) => setPower(value as TrackerPower | "")}
          options={[
            { value: "", label: "Semua tracker" },
            { value: "on", label: "Menyala" },
            { value: "silent", label: "Diam" },
            { value: "off", label: "Dimatikan" },
          ]}
          value={power}
        />
      </div>

      {isLoading ? (
        <OverviewSkeleton />
      ) : teamQuery.isError || consentsQuery.isError ? (
        <EmptyState
          actionLabel="Coba lagi"
          description="Periksa koneksimu, lalu coba lagi."
          icon={Users2}
          onAction={() => {
            void teamQuery.refetch();
            void consentsQuery.refetch();
          }}
          title="Aktivitas tim gagal dimuat"
        />
      ) : people.length === 0 ? (
        <EmptyState
          description="Orang muncul di sini setelah menyalakan tracker dari tab Aktivitas saya."
          icon={Users2}
          title="Belum ada yang memakai tracker"
        />
      ) : (
        <>
          <div className="stat-strip">
            <StatCard
              helper="Data masuk dalam 5 menit terakhir"
              icon={CircleDot}
              label="Tracker menyala"
              value={`${people.filter((person) => person.power === "on").length} dari ${people.length}`}
            />
            <StatCard
              helper="Punya waktu aktif di rentang ini"
              icon={Users2}
              label="Orang tercatat"
              value={String(people.filter((person) => person.activeSeconds > 0).length)}
            />
            <StatCard
              helper={isSingleDay ? "Per orang" : "Per orang, selama rentang ini"}
              icon={Clock3}
              label="Rata-rata waktu aktif"
              value={formatDuration(teamQuery.data?.avg_active_seconds ?? 0)}
            />
            <StatCard
              helper="Dari waktu aktif semua orang"
              icon={Target}
              label="Produktif"
              value={formatShare(activeSeconds > 0 ? (productiveSeconds / activeSeconds) * 100 : 0)}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <ChartCard title="Waktu aktif per orang">
              <TeamCategoryChart people={visiblePeople} />
            </ChartCard>
            <ChartCard title="Waktu per kategori">
              <DonutBreakdown
                formatValue={formatDuration}
                rows={Array.from(categories, ([key, value]) => ({
                  key,
                  label: siteCategoryLabel(key),
                  value,
                  color: siteCategoryColor(key),
                }))}
                totalLabel="semua orang"
              />
            </ChartCard>
          </div>

          <DataTable
            columns={columns}
            data={visiblePeople}
            emptyDescription="Ubah pencarian atau pilihan tracker di atas."
            emptyTitle="Tidak ada yang cocok"
            getRowId={(row) => row.id}
            onRowClick={setSelected}
          />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ChartCard title="Situs produktif teratas">
              <SiteList sites={summaryQuery.data?.top_productive_domains} />
            </ChartCard>
            <ChartCard title="Tidak produktif atau belum diatur">
              <SiteList sites={summaryQuery.data?.top_unproductive_domains} />
            </ChartCard>
          </div>
        </>
      )}

      <PersonDrawer latestVersion={latestVersion} onClose={() => setSelected(null)} person={selected} range={range} />
    </div>
  );
}

function NoData() {
  return <span className="text-text-tertiary">-</span>;
}

function ExtensionVersion({ latest, version }: { latest?: string; version?: string | null }) {
  if (!version) {
    return <NoData />;
  }
  return (
    <span className="tabular-nums">
      v{version}
      {latest && latest !== version ? <span className="text-warning"> (lama)</span> : null}
    </span>
  );
}

function SiteList({ sites = [] }: { sites?: TrackerTopDomain[] }) {
  if (sites.length === 0) {
    return <p className="text-sm text-text-secondary">Belum ada data.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {sites.map((site) => (
        <li className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0" key={site.domain}>
          <div className="min-w-0">
            <p className="break-all text-sm font-medium text-text-primary">{site.domain}</p>
            <p className="text-xs text-text-tertiary">
              {site.is_rated === false ? "Belum diatur" : siteCategoryLabel(site.category)}
            </p>
          </div>
          <span className="shrink-0 text-sm tabular-nums text-text-primary">{formatDuration(site.duration_seconds)}</span>
        </li>
      ))}
    </ul>
  );
}

function PersonDrawer({
  latestVersion,
  onClose,
  person,
  range,
}: {
  latestVersion?: string;
  onClose: () => void;
  person: Person | null;
  range: TrackerRange;
}) {
  // Kept while the panel slides out, so it does not empty first.
  const [shown, setShown] = useState(person);
  if (person && person !== shown) {
    setShown(person);
  }
  const activityQuery = useQuery({
    queryKey: trackerKeys.userActivity(shown?.id ?? "", range.from, range.to),
    queryFn: () => getTrackerUserActivity(shown?.id ?? "", range.from, range.to),
    enabled: person !== null,
  });
  const tracker = shown?.tracker;
  const isSingleDay = range.from === range.to;

  return (
    <Drawer onOpenChange={(open) => (!open ? onClose() : undefined)} open={person !== null}>
      <DrawerContent size="lg">
        <DrawerHeader className="flex items-start justify-between gap-4">
          <div>
            <DrawerTitle>{shown?.name ?? ""}</DrawerTitle>
            <DrawerDescription>
              {isSingleDay
                ? formatCalendarDate(range.from)
                : `${formatCalendarDate(range.from)} sampai ${formatCalendarDate(range.to)}`}
            </DrawerDescription>
          </div>
          <DrawerClose />
        </DrawerHeader>
        <DrawerBody className="space-y-6">
          {activityQuery.isError ? (
            <EmptyState
              actionLabel="Coba lagi"
              description="Periksa koneksimu, lalu coba lagi."
              icon={Clock3}
              onAction={() => void activityQuery.refetch()}
              title="Aktivitas gagal dimuat"
            />
          ) : activityQuery.data ? (
            <ActivityOverview
              data={activityQuery.data}
              emptyDescription="Tidak ada yang tercatat untuk orang ini di rentang waktu yang dipilih."
              isPanel
              isSingleDay={isSingleDay}
            />
          ) : (
            <OverviewSkeleton />
          )}

          {shown && tracker ? (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-text-primary">Tracker</h2>
              <DetailList>
                <DetailItem
                  label="Status"
                  value={<StatusBadge label={POWER[shown.power].label} status={POWER[shown.power].badge} />}
                />
                <DetailItem label="Data terakhir" value={formatDateTime(tracker.last_activity_at)} />
                <DetailItem label="Dinyalakan" value={formatDateTime(tracker.consented_at)} />
                {tracker.revoked_at ? <DetailItem label="Dimatikan" value={formatDateTime(tracker.revoked_at)} /> : null}
                <DetailItem
                  label="Versi ekstensi"
                  value={<ExtensionVersion latest={latestVersion} version={tracker.tracker_extension_version} />}
                />
                <DetailItem label="Zona waktu" value={tracker.browser_timezone || "-"} />
                <DetailItem label="Alamat IP" value={tracker.ip_address || "-"} />
                <DetailItem label="Email" value={tracker.user_email} />
              </DetailList>
            </section>
          ) : null}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
