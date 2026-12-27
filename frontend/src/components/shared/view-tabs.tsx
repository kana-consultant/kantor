import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface ViewTabsProps<TValue extends string> {
  label: string;
  value: TValue;
  options: ReadonlyArray<{ value: TValue; label: string; icon?: LucideIcon }>;
  onChange: (value: TValue) => void;
  className?: string;
}

/** Switches between views of the same page. The view you are in is filled, the
 *  others are plainly buttons too. */
export function ViewTabs<TValue extends string>({ label, value, options, onChange, className }: ViewTabsProps<TValue>) {
  return (
    <div
      aria-label={label}
      className={cn("inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-xs", className)}
      data-spot="tabs"
      role="group"
    >
      {options.map((option) => {
        const isActive = option.value === value;
        const Icon = option.icon;
        return (
          <button
            aria-pressed={isActive}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors duration-150 focus-visible:shadow-focus focus-visible:outline-none",
              isActive
                ? "bg-module text-module-on shadow-button"
                : "text-text-secondary hover:bg-surface-muted hover:text-text-primary",
            )}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {Icon ? <Icon className="h-4 w-4" strokeWidth={2} /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
