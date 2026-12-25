import type { LucideIcon } from "lucide-react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionProps?: Omit<ButtonProps, "children" | "onClick">;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  actionProps,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-border-strong/70 px-6 py-12 text-center",
        className,
      )}
    >
      <Icon aria-hidden="true" className="h-6 w-6 text-text-tertiary" strokeWidth={1.5} />
      <h3 className="mt-3 text-base font-semibold text-text-primary">{title}</h3>
      <p className="mt-1 max-w-[42ch] text-pretty text-sm text-text-secondary">{description}</p>
      {actionLabel && onAction ? (
        <Button className="mt-4" onClick={onAction} {...actionProps}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
