import * as React from "react";

import { cn } from "@/lib/utils";

export type InputProps = React.ComponentPropsWithoutRef<"input">;

// The look of every text control (Input, Textarea, the "field" CurrencyInput),
// so they share one border, fill and focus style.
export const inputBaseClassName =
  "flex w-full rounded-lg border border-border-strong bg-input px-3 text-sm text-text-primary outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-text-tertiary hover:border-text-tertiary/60 focus-visible:border-module focus-visible:shadow-field aria-[invalid=true]:border-error disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-tertiary";

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => (
    <input
      className={cn(inputBaseClassName, "h-10 py-1.5", className)}
      ref={ref}
      type={type}
      {...props}
    />
  ),
);

Input.displayName = "Input";

export { Input };
