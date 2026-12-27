import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type StatTone = "ops" | "hr" | "mkt" | "success" | "warning" | "error" | "info";

interface StatCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  tone?: StatTone;
  mono?: boolean;
  helper?: string;
  trend?: {
    value: string;
    direction: "up" | "down" | "neutral";
  };
}

const toneClasses: Record<StatTone, { tile: string; top: string }> = {
  ops: { tile: "bg-ops-light text-ops", top: "border-t-ops" },
  hr: { tile: "bg-hr-light text-hr", top: "border-t-hr" },
  mkt: { tile: "bg-mkt-light text-mkt", top: "border-t-mkt" },
  success: { tile: "bg-success-light text-success-vivid", top: "border-t-success-vivid" },
  warning: { tile: "bg-warning-light text-warning-vivid", top: "border-t-warning-vivid" },
  error: { tile: "bg-error-light text-error", top: "border-t-error" },
  info: { tile: "bg-info-light text-info-vivid", top: "border-t-info-vivid" },
};

// Without a tone the card takes the colour of the module it is in.
const moduleTone = { tile: "bg-module-light text-module", top: "border-t-module" };

export function StatCard({ label, value, icon: Icon, tone, helper, trend }: StatCardProps) {
  // Nothing waiting and nothing failed is not something to warn about.
  const calm = value === "0" && (tone === "warning" || tone === "error");
  const style = tone && !calm ? toneClasses[tone] : moduleTone;

  return (
    <Card className={cn("flex min-w-0 flex-col p-4 border-t-[3px] sm:p-5", style.top)}>
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-pretty pt-0.5 text-[11px] font-semibold uppercase leading-4 text-text-secondary sm:text-xs sm:tracking-[0.06em]">
          {label}
        </span>
        <span aria-hidden="true" className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-11 sm:w-11 sm:rounded-xl", style.tile)}>
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2} />
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="stat-value font-display font-bold tracking-[-0.015em] text-text-primary">
          {/* A real minus sign stays on the line of its number. */}
          {value.replace(/^-(?=\S)/, "\u2212")}
        </p>
        {trend ? <TrendBadge direction={trend.direction} value={trend.value} /> : null}
      </div>
      {helper ? <p className="mt-1 text-xs text-text-secondary">{helper}</p> : null}
    </Card>
  );
}

function TrendBadge({ direction, value }: { direction: "up" | "down" | "neutral"; value: string }) {
  const Icon = direction === "down" ? ArrowDownRight : ArrowUpRight;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
        direction === "up" && "text-success",
        direction === "down" && "text-error",
        direction === "neutral" && "text-text-tertiary",
      )}
    >
      {direction === "neutral" ? null : <Icon className="h-3.5 w-3.5" />}
      {value}
    </span>
  );
}
