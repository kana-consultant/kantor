import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatDateInputValue } from "@/lib/date";

type Preset = "today" | "yesterday" | "week" | "month" | "custom";

export interface TrackerRange {
  preset: Preset;
  from: string;
  to: string;
}

const PRESETS: { value: Preset; label: string }[] = [
  { value: "today", label: "Hari ini" },
  { value: "yesterday", label: "Kemarin" },
  { value: "week", label: "7 hari terakhir" },
  { value: "month", label: "30 hari terakhir" },
  { value: "custom", label: "Pilih tanggal" },
];

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return formatDateInputValue(date);
}

function presetRange(preset: Preset, current?: TrackerRange): TrackerRange {
  switch (preset) {
    case "yesterday":
      return { preset, from: daysAgo(1), to: daysAgo(1) };
    case "week":
      return { preset, from: daysAgo(6), to: daysAgo(0) };
    case "month":
      return { preset, from: daysAgo(29), to: daysAgo(0) };
    case "custom":
      return { preset, from: current?.from ?? daysAgo(0), to: current?.to ?? daysAgo(0) };
    default:
      return { preset, from: daysAgo(0), to: daysAgo(0) };
  }
}

export function useTrackerRange() {
  return useState<TrackerRange>(() => presetRange("today"));
}

/** The date part of a `.filter-bar`. */
export function TrackerRangeFields({ onChange, range }: { onChange: (range: TrackerRange) => void; range: TrackerRange }) {
  // An emptied date field keeps the last date; an inverted range moves along.
  const setDate = (side: "from" | "to", value: string) => {
    if (!value) {
      return;
    }
    const next = { ...range, [side]: value };
    if (next.from > next.to) {
      next[side === "from" ? "to" : "from"] = value;
    }
    onChange(next);
  };

  return (
    <>
      <Select
        aria-label="Rentang waktu"
        onValueChange={(value) => onChange(presetRange(value as Preset, range))}
        options={PRESETS}
        value={range.preset}
      />
      {range.preset === "custom" ? (
        <>
          <Input
            aria-label="Dari tanggal"
            max={daysAgo(0)}
            onChange={(event) => setDate("from", event.target.value)}
            type="date"
            value={range.from}
          />
          <Input
            aria-label="Sampai tanggal"
            max={daysAgo(0)}
            onChange={(event) => setDate("to", event.target.value)}
            type="date"
            value={range.to}
          />
        </>
      ) : null}
    </>
  );
}
