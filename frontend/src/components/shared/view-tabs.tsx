import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface ViewTabsProps<TValue extends string> {
  label: string;
  value: TValue;
  options: ReadonlyArray<{ value: TValue; label: string; icon?: LucideIcon }>;
  onChange: (value: TValue) => void;
  className?: string;
}

/** Switches between views of the same page. Looks different from a button on
 *  purpose: it changes what you see, it does not do anything. */
export function ViewTabs<TValue extends string>({ label, value, options, onChange, className }: ViewTabsProps<TValue>) {
  return (
    <div
      aria-label={label}
      className={cn("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-muted p-0.5", className)}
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
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors duration-150 focus-visible:shadow-focus focus-visible:outline-none",
              isActive
                ? "border-border bg-surface text-text-primary shadow-xs"
                : "border-transparent text-text-secondary hover:text-text-primary",
            )}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {Icon ? <Icon className={cn("h-4 w-4", isActive ? "text-module" : "text-text-tertiary")} strokeWidth={1.75} /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
