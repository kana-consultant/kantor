import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCalendarDate, parseCalendarDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import { getProjectTimeline, projectContractKeys } from "@/services/project-contracts";
import type { ProjectTimeline as Timeline, TimelineTask } from "@/types/project-contract";

interface ScheduledTask extends TimelineTask {
  due_date: string;
}

const barTones: Record<TimelineTask["status"], string> = {
  open: "bg-ops",
  done: "bg-success-vivid",
  overdue: "bg-error",
};

const statusText: Record<TimelineTask["status"], string> = {
  open: "berjalan",
  done: "selesai",
  overdue: "telat",
};

// Week numbers closer to today than this would sit under its label.
const TODAY_LABEL_HALF_WIDTH = 40;

/** Whole days since 1970, free of time zones and daylight saving. */
function dayNumber(value: string) {
  const date = parseCalendarDate(value);
  return date ? Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000) : 0;
}

function fromDayNumber(day: number) {
  return new Date(day * 86_400_000);
}

const monthFormat = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });

/** The days the chart covers, and its month and week marks. */
function buildScale(timeline: Timeline, tasks: ScheduledTask[]) {
  const days = [
    dayNumber(timeline.today),
    ...(timeline.start_date ? [dayNumber(timeline.start_date)] : []),
    ...(timeline.end_date ? [dayNumber(timeline.end_date)] : []),
    ...tasks.flatMap((task) => [dayNumber(task.start_date), dayNumber(task.due_date)]),
  ];
  const first = Math.min(...days) - 2;
  const last = Math.max(...days) + 3;
  const total = last - first + 1;
  // The narrowest a day may get. Days stretch to fill the screen, so a chart
  // scrolls sideways only on a phone or when the project runs for very long.
  const dayWidth = total <= 45 ? 14 : total <= 130 ? 7 : 4;

  const months: Array<{ label: string; from: number; length: number }> = [];
  const weeks: number[] = [];
  for (let day = first; day <= last; day += 1) {
    const date = fromDayNumber(day);
    const label = monthFormat.format(date);
    const current = months[months.length - 1];
    if (current?.label === label) {
      current.length += 1;
    } else {
      months.push({ label, from: day - first, length: 1 });
    }
    if (date.getUTCDay() === 1) {
      weeks.push(day);
    }
  }
  const percent = (value: number) => `${(value / total) * 100}%`;
  return { first, total, dayWidth, months, weeks, percent };
}

/** The tasks of the board on a time axis (gantt). Click a task to open it. */
export function ProjectTimeline({ projectId, onOpenTask }: { projectId: string; onOpenTask: (taskId: string) => void }) {
  const timelineQuery = useQuery({
    queryKey: projectContractKeys.timeline(projectId),
    queryFn: () => getProjectTimeline(projectId),
  });
  const timeline = timelineQuery.data;
  const scheduled = useMemo(
    () => (timeline?.tasks ?? []).filter((task): task is ScheduledTask => task.due_date !== null),
    [timeline],
  );
  const unscheduled = useMemo(() => (timeline?.tasks ?? []).filter((task) => task.due_date === null), [timeline]);

  if (timelineQuery.error instanceof Error) {
    return <Card className="p-6 text-sm text-error-strong">{timelineQuery.error.message}</Card>;
  }
  if (!timeline) {
    return <Skeleton className="h-[360px] w-full rounded-2xl" />;
  }
  if (timeline.tasks.length === 0) {
    return (
      <EmptyState
        description="Timeline diambil dari task di board. Buat task dan isi deadline-nya, lalu jadwalnya muncul di sini."
        icon={CalendarRange}
        title="Belum ada task"
      />
    );
  }

  return (
    <div className="space-y-6">
      {scheduled.length > 0 ? <Chart onOpenTask={onOpenTask} tasks={scheduled} timeline={timeline} /> : null}
      {unscheduled.length > 0 ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-text-primary">Belum dijadwalkan ({unscheduled.length})</h2>
            <p className="text-sm text-text-secondary">Task tanpa deadline. Isi deadline-nya supaya masuk ke timeline.</p>
          </div>
          <ul className="table-shell divide-y divide-border">
            {unscheduled.map((task) => (
              <li key={task.id}>
                <button
                  className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-muted focus-visible:shadow-focus focus-visible:outline-none"
                  onClick={() => onOpenTask(task.id)}
                  type="button"
                >
                  <span className="min-w-0 truncate font-medium text-text-primary">{task.title}</span>
                  <span className="shrink-0 text-xs text-text-secondary">{task.column}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Chart({ timeline, tasks, onOpenTask }: { timeline: Timeline; tasks: ScheduledTask[]; onOpenTask: (taskId: string) => void }) {
  const scale = useMemo(() => buildScale(timeline, tasks), [timeline, tasks]);
  const { first, total, percent } = scale;
  const today = dayNumber(timeline.today) - first;
  const contractStart = timeline.start_date ? dayNumber(timeline.start_date) - first : null;
  const contractEnd = timeline.end_date ? dayNumber(timeline.end_date) - first : null;

  // Open the chart at today: that is where the questions are.
  const scrollToToday = (element: HTMLDivElement | null) => {
    if (element && !element.dataset.placed) {
      element.dataset.placed = "true";
      element.scrollLeft = Math.max(0, today * scale.dayWidth - element.clientWidth / 3);
    }
  };

  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
        <Legend className={barTones.open} label="Berjalan" />
        <Legend className={barTones.done} label="Selesai" />
        <Legend className={barTones.overdue} label="Telat" />
        {tasks.some((task) => task.status === "overdue") ? <Legend className="!h-1.5 bg-error/30" label="Lewat deadline" /> : null}
        <Legend className="bg-text-tertiary opacity-50" label="Tanggal mulai perkiraan" />
        {contractEnd !== null ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 border-l-2 border-dashed border-warning-vivid" />
            {timeline.start_date ? "Kontrak selesai" : "Deadline project"} {formatCalendarDate(timeline.end_date ?? "")}
          </li>
        ) : null}
      </ul>

      <div className="table-shell overflow-x-auto" ref={scrollToToday}>
        <div
          className="grid w-full grid-cols-[var(--task-column)_minmax(0,1fr)] [--task-column:9.5rem] sm:[--task-column:17rem]"
          style={{ minWidth: `calc(var(--task-column) + ${total * scale.dayWidth}px)` }}
        >
          <div className="sticky left-0 z-20 flex items-end border-b border-r border-border bg-surface px-3 pb-1.5 text-xs font-medium text-text-secondary sm:px-4">
            Task
          </div>
          <div className="relative h-12 border-b border-border">
            {scale.months.map((month) => (
              <span
                className="absolute top-1.5 truncate border-l border-border pl-1.5 text-xs font-medium text-text-primary"
                key={month.label}
                style={{ left: percent(month.from), width: percent(month.length) }}
              >
                {month.length * scale.dayWidth > 60 ? month.label : ""}
              </span>
            ))}
            {scale.weeks.map((day, index) =>
              (scale.dayWidth >= 7 || index % 2 === 0) && Math.abs(day - first - today) * scale.dayWidth > TODAY_LABEL_HALF_WIDTH ? (
                <span
                  className="absolute bottom-1.5 pl-1.5 text-xs tabular-nums text-text-tertiary"
                  key={day}
                  style={{ left: percent(day - first) }}
                >
                  {fromDayNumber(day).getUTCDate()}
                </span>
              ) : null,
            )}
            <span
              className="absolute bottom-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-t bg-text-primary px-1.5 text-xs font-medium text-surface"
              style={{ left: percent(today + 0.5) }}
            >
              Hari ini
            </span>
          </div>

          {tasks.map((task, index) => {
            const due = dayNumber(task.due_date) - first;
            const start = Math.min(dayNumber(task.start_date) - first, due);
            const lateDays = task.status === "overdue" ? today - due : 0;
            const label = `${task.title}, ${statusText[task.status]}, ${formatCalendarDate(task.start_date)} sampai ${formatCalendarDate(task.due_date)}`;
            return (
              <div className="group contents" key={task.id}>
                <button
                  aria-label={label}
                  className={cn(
                    "sticky left-0 z-20 min-w-0 border-r border-border bg-surface px-3 py-2 text-left transition-colors group-hover:bg-surface-muted focus-visible:shadow-focus focus-visible:outline-none sm:px-4",
                    index > 0 && "border-t",
                  )}
                  onClick={() => onOpenTask(task.id)}
                  type="button"
                >
                  <span className="block truncate text-sm font-medium text-text-primary">{task.title}</span>
                  <span className="block truncate text-xs text-text-secondary">
                    {lateDays > 0 ? <span className="font-medium text-error-strong">Telat {lateDays} hari</span> : task.column}
                    {" · "}
                    {task.assignee_name ?? "Belum ada PIC"}
                  </span>
                </button>
                <div
                  className={cn("relative cursor-pointer transition-colors group-hover:bg-surface-muted/60", index > 0 && "border-t border-border")}
                  onClick={() => onOpenTask(task.id)}
                  title={`${formatCalendarDate(task.start_date)} – ${formatCalendarDate(task.due_date)}${task.start_estimated ? " (mulai perkiraan: tanggal task dibuat)" : ""}`}
                >
                  {contractStart !== null && contractEnd !== null ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 bg-ops/[0.04]"
                      style={{ left: percent(contractStart), width: percent(Math.max(0, contractEnd - contractStart + 1)) }}
                    />
                  ) : null}
                  {scale.weeks.map((day) => (
                    <span aria-hidden="true" className="absolute inset-y-0 border-l border-border/60" key={day} style={{ left: percent(day - first) }} />
                  ))}
                  <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-text-primary/70" style={{ left: percent(today + 0.5) }} />
                  {contractEnd !== null ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 border-l-2 border-dashed border-warning-vivid"
                      style={{ left: percent(contractEnd + 1) }}
                    />
                  ) : null}
                  {lateDays > 0 ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-error/30"
                      style={{ left: percent(due + 1), width: percent(lateDays - 0.5) }}
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className={cn("absolute top-1/2 h-4 -translate-y-1/2 rounded", barTones[task.status], task.start_estimated && "opacity-50")}
                    style={{ left: percent(start), width: percent(due - start + 1), minWidth: 6 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-2.5 w-4 rounded-[3px]", className)} />
      {label}
    </li>
  );
}
