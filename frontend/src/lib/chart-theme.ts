// One look for every chart. The series colours are tokens in index.css, picked
// so neighbours stay apart for colour-blind readers in light and dark; use them
// in this order and keep a colour with its series.
export const chartSeries = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-other)",
] as const;

// Money in is green and money out is orange on every page.
export const chartColors = {
  income: chartSeries[2],
  outcome: chartSeries[1],
} as const;

export const chartGrid = { stroke: "hsl(var(--border))" } as const;

export const chartAxis = {
  axisLine: false,
  tickLine: false,
  stroke: "hsl(var(--text-secondary))",
  tick: { fontSize: 13, fill: "hsl(var(--text-secondary))" },
} as const;

export const chartTooltip = {
  contentStyle: {
    backgroundColor: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    boxShadow: "0 8px 24px -8px rgb(16 20 32 / 0.18)",
    fontSize: 14,
    padding: "8px 12px",
  },
  labelStyle: { color: "hsl(var(--text-primary))", fontWeight: 600, marginBottom: 2 },
  itemStyle: { color: "hsl(var(--text-secondary))", padding: 0 },
} as const;

export const chartBarCursor = { fill: "hsl(var(--surface-muted))" } as const;

/** Thickest a bar may get, so a chart with two bars does not become two slabs. */
export const chartBarSize = 64;

/** Round values for an axis in seconds: quarters of an hour, or whole hours. */
export function durationTicks(largest: number) {
  const step = largest <= 3600 ? 900 : Math.ceil(largest / 3600 / 4) * 3600;
  const count = Math.max(1, Math.ceil(largest / step));
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}
