import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, linkOptions, type LinkProps } from "@tanstack/react-router";
import { ChevronRight, CircleCheckBig, RefreshCw } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatIDR } from "@/lib/currency";
import { formatCalendarDate, getCalendarDayDifference, parseCalendarDate } from "@/lib/date";
import { statusLabel } from "@/lib/status-label";
import { cn } from "@/lib/utils";
import { getToday, todayKeys } from "@/services/today";
import type { Today, TodayApproval, TodayApprovalItem, TodayApprovalKind, TodayDeadline, TodayLead, TodayTask } from "@/types/today";

export const Route = createFileRoute("/_authenticated/today")({
  component: TodayPage,
});

const approvalText: Record<TodayApprovalKind, { title: string; list: string }> = {
  reimbursement_review: { title: "Reimbursement perlu direview", list: "/hris/reimbursements" },
  reimbursement_payment: { title: "Reimbursement siap dibayar", list: "/hris/reimbursements" },
  debt_review: { title: "Kasbon perlu disetujui", list: "/hris/kasbon" },
  debt_disburse: { title: "Kasbon siap dicairkan", list: "/hris/kasbon" },
  debt_repayment: { title: "Pembayaran kasbon perlu dicek", list: "/hris/kasbon" },
  finance_review: { title: "Catatan keuangan perlu direview", list: "/hris/finance" },
  bonus_review: { title: "Bonus perlu disetujui", list: "/hris/employees" },
};

function approvalLink(kind: TodayApprovalKind, item: TodayApprovalItem): LinkProps {
  switch (kind) {
    case "reimbursement_review":
    case "reimbursement_payment":
      return linkOptions({ to: "/hris/reimbursements/$reimbursementId", params: { reimbursementId: item.id } });
    case "debt_review":
    case "debt_disburse":
    case "debt_repayment":
      return linkOptions({ to: "/hris/kasbon/$debtId", params: { debtId: item.id } });
    case "finance_review":
      return linkOptions({ to: "/hris/finance" });
    case "bonus_review":
      return item.employee_id
        ? linkOptions({ to: "/hris/employees/$employeeId", params: { employeeId: item.employee_id } })
        : linkOptions({ to: "/hris/employees" });
  }
}

const deadlineText: Record<TodayDeadline["kind"], string> = {
  project: "Deadline project",
  invoice: "Jatuh tempo invoice",
  subscription: "Perpanjangan langganan",
};

function deadlineLink(deadline: TodayDeadline): LinkProps {
  switch (deadline.kind) {
    case "project":
      return linkOptions({ to: "/operational/projects/$projectId", params: { projectId: deadline.id }, search: { view: "contract" } });
    case "invoice":
      return linkOptions({ to: "/operational/invoices/$invoiceId", params: { invoiceId: deadline.id } });
    case "subscription":
      return linkOptions({ to: "/hris/subscriptions" });
  }
}

const longDate = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** "Telat 3 hari", "Hari ini", "Besok" or "3 hari lagi". */
function dayText(days: number) {
  if (days < 0) return `Telat ${-days} hari`;
  if (days === 0) return "Hari ini";
  if (days === 1) return "Besok";
  return `${days} hari lagi`;
}

function dayTone(days: number) {
  return days < 0 ? "text-error-strong" : days === 0 ? "text-warning" : "text-text-secondary";
}

function TodayPage() {
  const todayQuery = useQuery({ queryKey: todayKeys.all, queryFn: getToday, staleTime: 0 });
  const today = todayQuery.data;
  const date = today ? parseCalendarDate(today.date) : new Date();

  return (
    <div className="space-y-6">
      <PageHeader description={date ? longDate.format(date) : undefined} title="Hari ini" />
      {today ? (
        <TodayContent today={today} />
      ) : todayQuery.error instanceof Error ? (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <p className="text-sm text-error-strong" role="alert">
            {todayQuery.error.message}
          </p>
          <Button onClick={() => void todayQuery.refetch()} type="button" variant="outline">
            <RefreshCw className="h-4 w-4" />
            Coba lagi
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Skeleton className="h-[420px] w-full rounded-2xl" />
          <Skeleton className="h-[320px] w-full rounded-2xl" />
        </div>
      )}
    </div>
  );
}

function TodayContent({ today }: { today: Today }) {
  const now = parseCalendarDate(today.date) ?? new Date();
  const { tasks, leads } = today;
  const showLeads = leads !== null && (leads.count > 0 || leads.unassigned_count > 0);
  const hasSide = today.can_approve || showLeads || today.deadlines.length > 0;

  if (!tasks && !hasSide) {
    return (
      <EmptyState
        description="Task, persetujuan, dan deadline milikmu akan muncul di sini."
        icon={CircleCheckBig}
        title="Tidak ada yang menunggu"
      />
    );
  }

  const side = (
    <>
      {today.can_approve ? <Approvals approvals={today.approvals} now={now} /> : null}
      {showLeads ? <Leads leads={leads} /> : null}
      {today.deadlines.length > 0 ? <Deadlines deadlines={today.deadlines} /> : null}
    </>
  );

  if (!tasks) {
    return <div className="max-w-3xl space-y-6">{side}</div>;
  }
  return (
    <div className={cn("grid grid-cols-1 items-start gap-6", hasSide ? "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : "max-w-3xl")}>
      <Tasks now={now} tasks={tasks} />
      {hasSide ? <div className="min-w-0 space-y-6">{side}</div> : null}
    </div>
  );
}

function Section({ title, count, description, action, children }: { title: string; count?: number; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="min-w-0 p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-text-primary">
            {title}
            {count ? <span className="ml-2 font-normal tabular-nums text-text-secondary">{count}</span> : null}
          </h2>
          {description ? <p className="mt-0.5 text-pretty text-sm text-text-secondary">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** One thing to do: the whole row is the link. */
function Row({ link, title, detail, aside }: { link: LinkProps; title: string; detail: ReactNode; aside: ReactNode }) {
  return (
    <li>
      <Link
        className="group flex items-center gap-3 rounded-lg border border-border bg-surface py-2.5 pl-3 pr-2 shadow-xs transition-colors hover:border-module/50 hover:bg-module-light/40 focus-visible:shadow-focus focus-visible:outline-none"
        {...link}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-text-primary">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-text-secondary">{detail}</span>
        </span>
        <span className="shrink-0 text-right text-xs">{aside}</span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-text-tertiary transition-colors group-hover:text-module" />
      </Link>
    </li>
  );
}

function Tasks({ tasks, now }: { tasks: NonNullable<Today["tasks"]>; now: Date }) {
  const groups = [
    { label: "Telat", items: tasks.overdue, tone: "text-error-strong" },
    { label: "Hari ini", items: tasks.due_today, tone: "text-text-primary" },
    { label: "7 hari ke depan", items: tasks.upcoming, tone: "text-text-primary" },
  ].filter((group) => group.items.length > 0);
  const rest = [
    tasks.later_count > 0 ? `${tasks.later_count} task deadline-nya masih lebih dari 7 hari` : null,
    tasks.no_date_count > 0 ? `${tasks.no_date_count} task belum punya deadline` : null,
  ].filter(Boolean);

  return (
    <Section title="Task saya">
      {groups.length === 0 ? (
        <EmptyState
          className="mt-4"
          description="Tidak ada task yang telat atau jatuh tempo 7 hari ke depan."
          icon={CircleCheckBig}
          title="Semua aman"
        />
      ) : (
        groups.map((group) => (
          <div className="mt-4" key={group.label}>
            <h3 className={cn("text-sm font-medium", group.tone)}>
              {group.label} <span className="tabular-nums text-text-secondary">{group.items.length}</span>
            </h3>
            <ul className="mt-2 space-y-2">
              {group.items.map((task) => (
                <TaskRow key={task.id} now={now} task={task} />
              ))}
            </ul>
          </div>
        ))
      )}
      {rest.length > 0 ? <p className="mt-4 border-t border-border pt-3 text-sm text-text-secondary">{rest.join(" · ")}</p> : null}
    </Section>
  );
}

function TaskRow({ task, now }: { task: TodayTask; now: Date }) {
  const days = task.due_date ? getCalendarDayDifference(task.due_date, now) : null;
  const startsToday = task.start_date !== null && getCalendarDayDifference(task.start_date, now) === 0 && days !== 0;

  return (
    <Row
      aside={
        <span className="flex items-center gap-3">
          <StatusBadge className="hidden sm:inline-flex" status={task.priority} variant="priority" />
          <span className={cn("min-w-[5.5rem] font-medium tabular-nums", days === null ? "text-text-secondary" : dayTone(days))}>
            {startsToday ? "Mulai hari ini" : days === null ? "Tanpa deadline" : dayText(days)}
          </span>
        </span>
      }
      detail={`${task.project_name} · ${task.column_name}`}
      link={linkOptions({ to: "/operational/projects/$projectId", params: { projectId: task.project_id }, search: { view: "board", task: task.id } })}
      title={task.title}
    />
  );
}

function Approvals({ approvals, now }: { approvals: TodayApproval[]; now: Date }) {
  const waiting = approvals.filter((group) => group.count > 0);
  const total = waiting.reduce((sum, group) => sum + group.count, 0);

  return (
    <Section count={total} title="Menunggu keputusanmu">
      {waiting.length === 0 ? (
        <p className="mt-2 text-sm text-text-secondary">Tidak ada yang menunggu.</p>
      ) : (
        waiting.map((group) => (
          <div className="mt-4" key={group.kind}>
            <h3 className="text-sm font-medium text-text-primary">
              {approvalText[group.kind].title} <span className="tabular-nums text-text-secondary">{group.count}</span>
            </h3>
            <ul className="mt-2 space-y-2">
              {group.items.map((item, index) => {
                const days = Math.max(0, -(getCalendarDayDifference(item.since, now) ?? 0));
                return (
                  <Row
                    aside={<span className="font-medium tabular-nums text-text-primary">{item.amount === null ? "" : formatIDR(item.amount)}</span>}
                    detail={[item.person, days === 0 ? "sejak hari ini" : `menunggu ${days} hari`].filter(Boolean).join(" · ")}
                    key={`${item.id}-${index}`}
                    link={approvalLink(group.kind, item)}
                    title={item.title}
                  />
                );
              })}
            </ul>
            {group.count > group.items.length ? (
              <Link className={cn(buttonVariants({ size: "sm", variant: "outline" }), "mt-2")} to={approvalText[group.kind].list}>
                Lihat {group.count - group.items.length} lainnya
              </Link>
            ) : null}
          </div>
        ))
      )}
    </Section>
  );
}

function Leads({ leads }: { leads: NonNullable<Today["leads"]> }) {
  return (
    <Section
      action={
        <Link
          className={cn(buttonVariants({ size: "sm", variant: "outline" }), "shrink-0")}
          search={{ follow_up: true }}
          to="/marketing/leads"
        >
          Lihat semua
        </Link>
      }
      count={leads.count}
      description={`Didiamkan ${leads.idle_days} hari atau lebih.`}
      title="Lead perlu follow-up"
    >
      {leads.items.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {leads.items.map((lead) => (
            <LeadRow key={lead.id} lead={lead} />
          ))}
        </ul>
      ) : null}
      {leads.unassigned_count > 0 ? (
        <p className={cn("mt-3 text-sm text-text-secondary", leads.items.length > 0 && "border-t border-border pt-3")}>
          {leads.items.length > 0 ? `Ditambah ${leads.unassigned_count} lead yang belum punya sales.` : `${leads.unassigned_count} lead belum punya sales.`}
        </p>
      ) : null}
    </Section>
  );
}

function LeadRow({ lead }: { lead: TodayLead }) {
  return (
    <Row
      aside={<span className="font-medium tabular-nums text-warning">Diam {lead.idle_days} hari</span>}
      detail={[lead.company_name, statusLabel(lead.status)].filter(Boolean).join(" · ")}
      link={linkOptions({ to: "/marketing/leads", hash: `lead:${lead.id}` })}
      title={lead.name}
    />
  );
}

function Deadlines({ deadlines }: { deadlines: TodayDeadline[] }) {
  return (
    <Section title="Deadline terdekat">
      <ul className="mt-3 space-y-2">
        {deadlines.map((deadline) => (
          <Row
            aside={
              <>
                <span className={cn("block font-medium tabular-nums", dayTone(deadline.days_left))}>{dayText(deadline.days_left)}</span>
                <span className="mt-0.5 block text-text-secondary">{formatCalendarDate(deadline.date)}</span>
              </>
            }
            detail={[deadlineText[deadline.kind], deadline.detail].filter(Boolean).join(" · ")}
            key={`${deadline.kind}-${deadline.id}`}
            link={deadlineLink(deadline)}
            title={deadline.title}
          />
        ))}
      </ul>
    </Section>
  );
}
