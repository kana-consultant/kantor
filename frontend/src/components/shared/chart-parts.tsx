import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import { chartSeries, chartTooltip } from "@/lib/chart-theme";
import { cn } from "@/lib/utils";

interface ChartLegendProps {
  items: ReadonlyArray<{ label: string; color: string }>;
  className?: string;
}

export function ChartLegend({ items, className }: ChartLegendProps) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1", className)}>
      {items.map((item) => (
        <li className="flex items-center gap-1.5 text-sm text-text-secondary" key={item.label}>
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

interface DonutBreakdownProps {
  /** Give a row its own color when the same thing also shows in another chart. */
  rows: ReadonlyArray<{ key: string; label: string; value: number; color?: string }>;
  formatValue: (value: number) => string;
  /** What the total in the middle stands for. Leave out when the parts do not
   *  add up to something, like income and expenses together. */
  totalLabel?: string;
  emptyLabel?: string;
}

/** Parts of a whole: a donut with the total in the middle, and below it every
 *  part with its amount, largest first. */
export function DonutBreakdown({ rows, formatValue, totalLabel, emptyLabel = "Belum ada data." }: DonutBreakdownProps) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);

  if (total <= 0) {
    return <p className="text-sm text-text-secondary">{emptyLabel}</p>;
  }

  const parts = rows
    .filter((row) => row.value > 0)
    .sort((left, right) => right.value - left.value)
    .map((row, index) => ({
      ...row,
      color: row.color ?? chartSeries[Math.min(index, chartSeries.length - 1)],
    }));

  return (
    <div className="space-y-5">
      <div className="relative h-52">
        <ResponsiveContainer height="100%" minWidth={1} width="100%">
          <PieChart>
            <Pie
              data={parts}
              dataKey="value"
              endAngle={-270}
              innerRadius="66%"
              nameKey="label"
              outerRadius="100%"
              paddingAngle={parts.length > 1 ? 1.5 : 0}
              startAngle={90}
              stroke="none"
            >
              {parts.map((part) => (
                <Cell fill={part.color} key={part.key} />
              ))}
            </Pie>
            <Tooltip {...chartTooltip} formatter={(value) => formatValue(Number(value))} wrapperStyle={{ zIndex: 1 }} />
          </PieChart>
        </ResponsiveContainer>
        {totalLabel ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="max-w-32 text-base font-bold leading-tight tabular-nums text-text-primary">{formatValue(total)}</span>
            <span className="mt-0.5 text-xs text-text-secondary">{totalLabel}</span>
          </div>
        ) : null}
      </div>
      <ul className="space-y-2.5">
        {parts.map((part) => (
          <li className="flex items-center gap-2.5 text-sm" key={part.key}>
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: part.color }} />
            <span className="min-w-0 flex-1 truncate font-medium text-text-primary">{part.label}</span>
            <span className="shrink-0 tabular-nums text-text-primary">{formatValue(part.value)}</span>
            <span className="w-9 shrink-0 text-right tabular-nums text-text-tertiary">
              {Math.round((part.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
