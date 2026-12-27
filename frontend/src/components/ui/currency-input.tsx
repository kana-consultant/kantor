import * as React from "react";

import { inputBaseClassName } from "@/components/ui/input";
import { formatRupiahInput, parseRupiahInput } from "@/lib/currency";
import { cn } from "@/lib/utils";

interface CurrencyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value?: number;
  onValueChange?: (value: number) => void;
  // "field" gives it the shared Input look (forms that mix it with Input and
  // Select); "default" keeps the original compact look used by HRIS.
  variant?: "default" | "field";
  /** Shown before the amount; at most two characters fit. */
  symbol?: string;
}

const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  ({ className, onValueChange, placeholder = "0", value = 0, variant = "default", symbol = "Rp", ...props }, ref) => (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-text-secondary">
        {symbol}
      </span>
      <input
        {...props}
        className={cn(
          variant === "field"
            ? cn(inputBaseClassName, "h-10 py-1.5 pl-9 pr-3 tabular-nums")
            : "flex h-10 w-full rounded-lg border border-border-strong bg-input py-2 pl-10 pr-3 text-sm tabular-nums text-text-primary shadow-none outline-none transition-all duration-150 placeholder:text-text-tertiary focus-visible:border-module focus-visible:shadow-field disabled:cursor-not-allowed disabled:text-text-tertiary",
          className,
        )}
        inputMode="numeric"
        onChange={(event) => onValueChange?.(parseRupiahInput(event.target.value))}
        placeholder={placeholder}
        ref={ref}
        type="text"
        value={formatRupiahInput(value)}
      />
    </div>
  ),
);

CurrencyInput.displayName = "CurrencyInput";

export { CurrencyInput };
