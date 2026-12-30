import type { SalarySafetyPeriod } from "@/services/compensation-policy";

const monthLabels = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

type MonthYearPickerProps = {
  value: SalarySafetyPeriod;
  /**
   * The current period in the policy timezone (from the server). Months after
   * it cannot be picked (a period that has not started has nothing to
   * evaluate), unless `monthsAhead` allows them.
   */
  current: SalarySafetyPeriod;
  onChange: (period: SalarySafetyPeriod) => void;
  /** How many years before the current one can be picked (default 1). */
  yearsBack?: number;
  /** How many months after the current one can be picked (default 0). */
  monthsAhead?: number;
};

/** Month + year selects, limited to the current period (plus `monthsAhead`) and earlier. */
export function MonthYearPicker({ value, current, onChange, yearsBack = 1, monthsAhead = 0 }: MonthYearPickerProps) {
  const latestIndex = current.year * 12 + (current.month - 1) + Math.max(0, monthsAhead);
  const latest = { year: Math.floor(latestIndex / 12), month: (latestIndex % 12) + 1 };
  const firstYear = current.year - Math.max(0, yearsBack);
  const yearOptions = Array.from({ length: latest.year - firstYear + 1 }, (_, index) => latest.year - index);
  // A deep link to an older period must not show another year in the select.
  if (value.year < firstYear && !yearOptions.includes(value.year)) {
    yearOptions.push(value.year);
  }
  const isFutureMonth = (candidateYear: number, candidateMonth: number) =>
    candidateYear > latest.year ||
    (candidateYear === latest.year && candidateMonth > latest.month);

  return (
    <div className="flex gap-2">
      <select
        aria-label="Bulan"
        className="h-10 rounded-lg border border-border-strong bg-input px-2 text-sm text-text-primary outline-none focus:border-module focus:bg-surface"
        onChange={(event) =>
          onChange({ year: value.year, month: Number(event.target.value) })
        }
        value={value.month}
      >
        {monthLabels.map((label, index) => (
          <option
            disabled={isFutureMonth(value.year, index + 1)}
            key={label}
            value={index + 1}
          >
            {label}
          </option>
        ))}
      </select>
      <select
        aria-label="Tahun"
        className="h-10 rounded-lg border border-border-strong bg-input px-2 text-sm text-text-primary outline-none focus:border-module focus:bg-surface"
        onChange={(event) => {
          const nextYear = Number(event.target.value);
          // Switching to the latest year may leave a month that is not open yet
          // selected; clamp it to the latest open month.
          onChange({
            year: nextYear,
            month: isFutureMonth(nextYear, value.month) ? latest.month : value.month,
          });
        }}
        value={value.year}
      >
        {yearOptions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}
