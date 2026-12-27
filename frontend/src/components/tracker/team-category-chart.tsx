import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartLegend } from "@/components/shared/chart-parts";
import { chartAxis, chartBarCursor, chartBarSize, chartGrid, chartTooltip, durationTicks } from "@/lib/chart-theme";
import { formatDuration } from "@/lib/date";

import { siteCategoryColor, siteCategoryLabel, siteCategoryOptions } from "./site-category";

interface PersonTime {
  id: string;
  name: string;
  activeSeconds: number;
  categories: Record<string, number>;
}

/** One bar per person, stacked by what the time went to. */
export function TeamCategoryChart({ people }: { people: PersonTime[] }) {
  const active = people.filter((person) => person.activeSeconds > 0);
  if (active.length === 0) {
    return <p className="text-sm text-text-secondary">Belum ada waktu aktif di rentang ini.</p>;
  }

  const used = new Set(active.flatMap((person) => Object.keys(person.categories)));
  const known = siteCategoryOptions.map((option) => option.value);
  const categories = [...known.filter((key) => used.has(key)), ...[...used].filter((key) => !known.includes(key))];
  const nameById = new Map(active.map((person) => [person.id, person.name]));
  const ticks = durationTicks(Math.max(...active.map((person) => person.activeSeconds)));

  return (
    <div className="flex h-full flex-col gap-4">
      <ChartLegend items={categories.map((key) => ({ label: siteCategoryLabel(key), color: siteCategoryColor(key) }))} />
      <div className="min-h-80 flex-1 overflow-x-auto">
        <div className="h-full min-h-80" style={{ minWidth: 64 + active.length * 64 }}>
          <ResponsiveContainer height="100%" minHeight={320} minWidth={1} width="100%">
            <BarChart accessibilityLayer data={active} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid {...chartGrid} vertical={false} />
              <XAxis
                dataKey="id"
                {...chartAxis}
                interval={0}
                tickFormatter={(id: string) => firstName(nameById.get(id) ?? "")}
              />
              <YAxis
                {...chartAxis}
                domain={[0, ticks[ticks.length - 1] ?? 0]}
                tickFormatter={(value: number) => (value === 0 ? "0" : formatDuration(value))}
                ticks={ticks}
                width={64}
              />
              <Tooltip
                {...chartTooltip}
                cursor={chartBarCursor}
                formatter={(value) => formatDuration(Number(value))}
                labelFormatter={(id) => nameById.get(String(id)) ?? ""}
              />
              {categories.map((key) => (
                <Bar
                  dataKey={(person: PersonTime) => person.categories[key] || undefined}
                  fill={siteCategoryColor(key)}
                  key={key}
                  maxBarSize={chartBarSize}
                  name={siteCategoryLabel(key)}
                  stackId="time"
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function firstName(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.length > 9 ? `${first.slice(0, 8)}…` : first;
}
