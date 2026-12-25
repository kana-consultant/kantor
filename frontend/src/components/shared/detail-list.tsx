import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Class for the "back to the list" link above a detail page's title. */
export const backLinkClass =
  "inline-flex items-center gap-1.5 rounded text-sm font-medium text-text-secondary transition-colors duration-150 hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none";

/** Facts about one record, read top to bottom: label left, value right. */
export function DetailList({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("divide-y divide-border", className)}>{children}</dl>;
}

export function DetailItem({
  label,
  stacked = false,
  value,
}: {
  label: ReactNode;
  value: ReactNode;
  /** Long values (an address, a description) go under their label. */
  stacked?: boolean;
}) {
  return (
    <div
      className={cn(
        "py-2.5 first:pt-0 last:pb-0",
        stacked ? "space-y-1" : "flex items-baseline justify-between gap-6",
      )}
    >
      <dt className="shrink-0 text-sm text-text-secondary">{label}</dt>
      <dd className={cn("min-w-0 break-words text-sm font-medium text-text-primary", !stacked && "text-right")}>{value}</dd>
    </div>
  );
}

/** Title of one block on a detail page, with its action on the right. */
export function SectionHeading({
  children,
  description,
  title,
}: {
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="text-base font-semibold text-text-primary">{title}</h2>
        {description ? <p className="mt-0.5 text-pretty text-sm text-text-secondary">{description}</p> : null}
      </div>
      {children ? <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}
