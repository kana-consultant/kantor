import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Link back to the list, on detail pages. */
  back?: ReactNode;
  /** Status pills of the record, under its title. */
  meta?: ReactNode;
  /** Buttons for the whole page, the main action last. */
  children?: ReactNode;
  className?: string;
}

/** The top of every page: what this is, and what you can do here. The module
 *  is already in the breadcrumb, so it is not repeated. */
export function PageHeader({ title, description, back, meta, children, className }: PageHeaderProps) {
  // On a phone the buttons come after the text; from sm they sit next to the title.
  return (
    <header className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-6 sm:grid-cols-[minmax(0,1fr)_auto]", className)} data-spot="header">
      {back ? <div className="pb-2 sm:col-span-2">{back}</div> : null}
      <h1 className="col-start-1 min-w-0 text-balance break-words text-2xl font-semibold text-text-primary sm:self-center">{title}</h1>
      {description ? (
        <p className="mt-1 max-w-[110ch] text-pretty text-sm text-text-secondary sm:col-span-2">{description}</p>
      ) : null}
      {meta ? <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:col-span-2">{meta}</div> : null}
      {children ? (
        <div
          className={cn(
            "mt-3 flex min-w-0 flex-wrap items-center gap-2 sm:col-start-2 sm:mt-0 sm:justify-end",
            back ? "sm:row-start-2" : "sm:row-start-1",
          )}
        >
          {children}
        </div>
      ) : null}
    </header>
  );
}
