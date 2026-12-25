import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const solid = "bg-module text-module-on shadow-xs hover:bg-module/90 active:bg-module/95";

const buttonVariants = cva(
  "inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:shadow-focus active:scale-[0.98] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: solid,
        primary: solid,
        // Kept so existing pages compile; the module colour comes from the page.
        ops: solid,
        hr: solid,
        mkt: solid,
        secondary: "bg-module-light text-module-dark hover:bg-module-light/70",
        outline: "border border-border-strong bg-surface text-text-primary hover:bg-surface-muted",
        ghost: "text-text-secondary hover:bg-surface-muted hover:text-text-primary",
        danger: "bg-error text-error-foreground shadow-xs hover:bg-error/90",
      },
      size: {
        default: "h-9 px-3.5 text-sm",
        sm: "h-8 px-3 text-sm",
        xs: "h-7 px-2.5 text-sm",
        icon: "h-9 w-9 px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/** Inside a table a filled button on every row competes with the page's one
 *  main action, so there the default button is drawn as an outline. */
export const ButtonInTableContext = React.createContext(false);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    const inTable = React.useContext(ButtonInTableContext);
    const isSolid = !variant || ["default", "primary", "ops", "hr", "mkt"].includes(variant);

    return (
      <button
        className={cn(
          buttonVariants({
            variant: inTable && isSolid ? "outline" : variant,
            size: inTable && (!size || size === "default") ? "sm" : size,
          }),
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);

Button.displayName = "Button";

export { Button, buttonVariants };
