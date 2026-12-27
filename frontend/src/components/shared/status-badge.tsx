import { humanizeValue, statusLabel } from "@/lib/status-label";
import { cn } from "@/lib/utils";

type StatusVariant =
  | "semantic"
  | "project-status"
  | "revision-status"
  | "invoice-state"
  | "priority"
  | "employee-status"
  | "finance-status"
  | "reimbursement-status"
  | "subscription-status"
  | "renewal-alert"
  | "campaign-status"
  | "lead-status"
  | "assignment"
  | "audit-action"
  | "module"
  | "wa-log-status"
  | "wa-trigger";

interface StatusBadgeProps {
  status: string | null | undefined;
  variant?: StatusVariant;
  className?: string;
  label?: string;
}

type Tone = {
  bgClassName: string;
  textClassName: string;
  dotClassName: string;
};

function tone(bgClassName: string, textClassName: string, dotClassName = textClassName): Tone {
  return {
    bgClassName,
    textClassName,
    dotClassName,
  };
}

const tones = {
  success: tone("bg-success-light", "text-success", "bg-success-vivid"),
  warning: tone("bg-warning-light", "text-warning", "bg-warning-vivid"),
  error: tone("bg-error-light", "text-error-strong", "bg-error"),
  info: tone("bg-info-light", "text-info", "bg-info-vivid"),
  neutral: tone("bg-surface-muted", "text-text-secondary", "bg-text-tertiary"),
  ops: tone("bg-ops-light", "text-ops-dark", "bg-ops"),
  contacted: tone("bg-ops-light", "text-ops-dark", "bg-ops"),
  followUp: tone("bg-low-light", "text-low", "bg-low"),
  initialMeeting: tone("bg-mkt-light", "text-mkt-dark", "bg-mkt"),
  qualified: tone("bg-hr-light", "text-hr-dark", "bg-hr"),
  proposal: tone("bg-high-light", "text-high", "bg-high"),
  negotiation: tone("bg-warning-light", "text-warning", "bg-warning-vivid"),
  renewal30: tone("bg-warning-light", "text-warning", "bg-warning-vivid"),
  renewal7: tone("bg-high-light", "text-high", "bg-high"),
  renewal1: tone("bg-error-light", "text-error-strong", "bg-error"),
  low: tone("bg-low-light", "text-low", "bg-low"),
  medium: tone("bg-warning-light", "text-warning", "bg-warning-vivid"),
  high: tone("bg-high-light", "text-high", "bg-high"),
  critical: tone("bg-error-light", "text-error-strong", "bg-error"),
  draft: tone("bg-surface-muted", "text-text-secondary", "bg-text-tertiary"),
  archived: tone("bg-surface-muted", "text-text-tertiary", "bg-text-tertiary"),
};

function resolveTone(status: string, variant: StatusVariant): Tone {
  const normalized = status.trim().toLowerCase();

  if (variant === "priority") {
    switch (normalized) {
      case "low":
        return tones.low;
      case "medium":
        return tones.medium;
      case "high":
        return tones.high;
      case "critical":
        return tones.critical;
      default:
        return tones.neutral;
    }
  }

  if (variant === "lead-status") {
    switch (normalized) {
      case "new":
        return tones.info;
      case "contacted":
        return tones.contacted;
      case "follow_up":
        return tones.followUp;
      case "initial_meeting":
        return tones.initialMeeting;
      case "qualified":
        return tones.qualified;
      case "proposal":
        return tones.proposal;
      case "negotiation":
        return tones.negotiation;
      case "won":
        return tones.success;
      case "lost":
        return tones.archived;
      default:
        return tones.neutral;
    }
  }

  if (variant === "campaign-status") {
    switch (normalized) {
      case "ideation":
        return tones.info;
      case "planning":
      case "in production":
      case "in_production":
        return tones.warning;
      case "live":
      case "completed":
        return tones.success;
      case "archived":
        return tones.archived;
      default:
        return tones.neutral;
    }
  }

  if (variant === "project-status") {
    switch (normalized) {
      case "draft":
        return tones.draft;
      case "active":
      case "completed":
        return tones.success;
      case "on hold":
      case "on_hold":
        return tones.warning;
      case "archived":
        return tones.archived;
      default:
        return tones.neutral;
    }
  }

  if (variant === "revision-status") {
    switch (normalized) {
      case "new":
        return tones.info;
      case "in_progress":
        return tones.warning;
      case "done":
        return tones.success;
      default:
        return tones.neutral;
    }
  }

  if (variant === "invoice-state") {
    switch (normalized) {
      case "issued":
        return tones.info;
      case "partial":
        return tones.warning;
      case "overdue":
        return tones.error;
      case "paid":
        return tones.success;
      case "cancelled":
        return tones.archived;
      default:
        return tones.draft;
    }
  }

  if (variant === "finance-status") {
    switch (normalized) {
      case "approved":
        return tones.success;
      case "pending review":
      case "pending_review":
        return tones.warning;
      case "rejected":
        return tones.error;
      case "draft":
        return tones.draft;
      default:
        return tones.neutral;
    }
  }

  if (variant === "reimbursement-status") {
    switch (normalized) {
      case "approved":
        return tones.success;
      case "paid":
        return tones.info;
      case "submitted":
        return tones.warning;
      case "rejected":
        return tones.error;
      default:
        return tones.neutral;
    }
  }

  if (variant === "employee-status") {
    switch (normalized) {
      case "active":
        return tones.success;
      case "probation":
        return tones.warning;
      case "resigned":
      case "terminated":
        return tones.error;
      default:
        return tones.neutral;
    }
  }

  if (variant === "subscription-status") {
    switch (normalized) {
      case "active":
        return tones.success;
      case "cancelled":
      case "expired":
        return tones.error;
      default:
        return tones.neutral;
    }
  }

  if (variant === "renewal-alert") {
    switch (normalized) {
      case "30_days":
      case "30 days":
        return tones.renewal30;
      case "7_days":
      case "7 days":
        return tones.renewal7;
      case "1_day":
      case "1 day":
        return tones.renewal1;
      default:
        return tones.neutral;
    }
  }

  if (variant === "assignment") {
    switch (normalized) {
      case "auto":
        return tones.info;
      case "manual":
        return tones.neutral;
      default:
        return tones.neutral;
    }
  }

  if (variant === "audit-action") {
    switch (normalized) {
      case "create":
      case "register":
      case "login":
      case "submit":
      case "send":
        return tones.success;
      case "update":
      case "edit":
      case "review":
      case "move":
      case "toggle":
      case "trigger":
        return tones.info;
      case "view":
        return tones.neutral;
      case "approve":
        return tones.success;
      case "reject":
      case "delete":
      case "logout":
        return tones.error;
      default:
        return tones.neutral;
    }
  }

  if (variant === "module") {
    switch (normalized) {
      case "operational":
        return tones.ops;
      case "hris":
        return tones.qualified;
      case "marketing":
        return tones.proposal;
      default:
        return tones.neutral;
    }
  }

  if (variant === "wa-log-status") {
    switch (normalized) {
      case "sent":
        return tones.success;
      case "failed":
        return tones.error;
      case "skipped_no_phone":
      case "skipped_no_wa":
      case "skipped_disabled":
        return tones.neutral;
      case "daily_limit_reached":
        return tones.warning;
      default:
        return tones.neutral;
    }
  }

  if (variant === "wa-trigger") {
    switch (normalized) {
      case "auto_scheduled":
        return tones.success;
      case "event_triggered":
        return tones.info;
      case "manual":
      case "manual_quick_send":
        return tones.neutral;
      default:
        return tones.neutral;
    }
  }

  switch (normalized) {
    case "active":
    case "approved":
    case "won":
    case "completed":
      return tones.success;
    case "pending":
    case "submitted":
    case "on hold":
    case "on_hold":
      return tones.warning;
    case "rejected":
    case "failed":
    case "lost":
      return tones.error;
    case "draft":
    case "new":
      return tones.draft;
    case "productive":
      return tones.success;
    case "unproductive":
      return tones.error;
    case "archived":
    case "inactive":
      return tones.archived;
    default:
      return tones.neutral;
  }
}

export function StatusBadge({
  status,
  variant = "semantic",
  className,
  label,
}: StatusBadgeProps) {
  const value = (status ?? "").trim();
  if (!value) {
    return null;
  }

  const resolved = resolveTone(value, variant);

  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium",
        resolved.bgClassName,
        resolved.textClassName,
        className,
      )}
    >
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", resolved.dotClassName)} />
      <span>{label ?? (variant === "campaign-status" ? humanizeValue(value) : statusLabel(value))}</span>
    </span>
  );
}
