import type { ReactNode } from "react";

import { useModuleTheme } from "@/hooks/use-module-theme";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Photo next to the title and description, for a person. */
  avatar?: ReactNode;
  /** Link back to the list, on detail pages. */
  back?: ReactNode;
  /** Status pills of the record, under its title. */
  meta?: ReactNode;
  /** Buttons for the whole page, the main action last. */
  children?: ReactNode;
  className?: string;
}

/** The top of every page: what this is, and what you can do here. */
export function PageHeader({ title, description, avatar, back, meta, children, className }: PageHeaderProps) {
  const { module } = useModuleTheme();
  const heading = (
    <h1 className="col-start-1 min-w-0 text-balance break-words text-2xl font-bold text-text-primary sm:text-3xl sm:self-center">{title}</h1>
  );
  const summary = description ? (
    <p className="mt-1 max-w-[110ch] text-pretty text-sm text-text-secondary sm:col-span-2">{description}</p>
  ) : null;
  // On a phone the buttons come after the text; from sm they sit next to the title.
  return (
    <header className={cn("page-header grid grid-cols-[minmax(0,1fr)] gap-x-6 sm:grid-cols-[minmax(0,1fr)_auto]", className)} data-spot="header">
      {back ? (
        <div className="pb-2 sm:col-span-2">{back}</div>
      ) : (
        <p aria-hidden="true" className="pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-module sm:col-span-2">
          {module.label}
        </p>
      )}
      {avatar ? (
        <div className="col-start-1 flex min-w-0 items-center gap-4">
          <div className="shrink-0">{avatar}</div>
          <div className="min-w-0">
            {heading}
            {summary}
          </div>
        </div>
      ) : (
        <>
          {heading}
          {summary}
        </>
      )}
      {meta ? <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:col-span-2">{meta}</div> : null}
      {children ? (
        <div
          className={cn(
            "mt-3 flex min-w-0 flex-wrap items-center gap-2 sm:col-start-2 sm:mt-0 sm:justify-end",
            "sm:row-start-2",
          )}
        >
          {children}
        </div>
      ) : null}
    </header>
  );
}
