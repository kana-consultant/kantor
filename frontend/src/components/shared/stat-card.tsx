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

// Colour is kept for the figures that need attention. A total is only a total.
const toneClasses: Partial<Record<StatTone, string>> = {
  warning: "text-warning",
  error: "text-error",
};

export function StatCard({ label, value, icon: Icon, tone = "ops", helper, trend }: StatCardProps) {
  // Nothing waiting and nothing failed is not something to warn about.
  const attention = value === "0" ? undefined : toneClasses[tone];

  return (
    <Card className="flex min-w-0 flex-col p-4">
      <div className="flex items-start gap-2 text-sm text-text-secondary">
        <Icon className={cn("mt-[3px] h-4 w-4 shrink-0", attention ?? "text-text-tertiary")} strokeWidth={1.75} />
        <span className="min-w-0 text-pretty">{label}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className={cn("text-xl font-semibold tracking-[-0.015em] sm:text-2xl", attention ?? "text-text-primary")}>
          {value}
        </p>
        {trend ? <TrendBadge direction={trend.direction} value={trend.value} /> : null}
      </div>
      {helper ? <p className="mt-1 text-xs text-text-tertiary">{helper}</p> : null}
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
