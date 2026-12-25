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

interface BreakdownBarsProps {
  rows: ReadonlyArray<{ key: string; label: string; value: number }>;
  formatValue: (value: number) => string;
  emptyLabel?: string;
}

/** Parts of a whole, largest first. Reads faster than a donut, and the name
 *  and amount sit on the bar they belong to. */
export function BreakdownBars({ rows, formatValue, emptyLabel = "Belum ada data." }: BreakdownBarsProps) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const largest = rows.reduce((max, row) => Math.max(max, row.value), 0);

  if (rows.length === 0 || total <= 0) {
    return <p className="text-sm text-text-secondary">{emptyLabel}</p>;
  }

  return (
    <ul className="space-y-4">
      {[...rows]
        .sort((left, right) => right.value - left.value)
        .map((row) => (
          <li key={row.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium text-text-primary">{row.label}</span>
              <span className="shrink-0 tabular-nums text-text-primary">
                {formatValue(row.value)}
                <span className="ml-2 inline-block w-10 text-right text-text-tertiary">
                  {Math.round((row.value / total) * 100)}%
                </span>
              </span>
            </div>
            <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
              <div className="h-full rounded-full bg-module" style={{ width: `${(row.value / largest) * 100}%` }} />
            </div>
          </li>
        ))}
    </ul>
  );
}
