import { useId, useRef, useState, type PropsWithChildren, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

interface TooltipProps extends PropsWithChildren {
  content: ReactNode;
  side?: "left" | "right";
  className?: string;
  /** Classes for the wrapper around the trigger. */
  wrapperClassName?: string;
  disabled?: boolean;
}

/** Rendered in a portal: the sidebar and tables scroll, and a tooltip placed
 *  inside them would be cut off. */
export function Tooltip({
  children,
  content,
  side = "right",
  className,
  wrapperClassName,
  disabled = false,
}: TooltipProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  const show = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || disabled) {
      return;
    }
    setPosition({ top: rect.top + rect.height / 2, left: side === "right" ? rect.right + 8 : rect.left - 8 });
  };
  const hide = () => setPosition(null);

  return (
    <div
      aria-describedby={position ? id : undefined}
      className={cn("relative flex", wrapperClassName)}
      onBlur={hide}
      onFocus={(event) => {
        if (event.target.matches(":focus-visible")) {
          show();
        }
      }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onPointerDown={hide}
      ref={ref}
    >
      {children}
      {position
        ? createPortal(
            <div
              className={cn(
                "pointer-events-none fixed z-[120] -translate-y-1/2 whitespace-nowrap rounded-md bg-text-primary px-2 py-1 text-xs font-medium text-surface shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:duration-100",
                side === "left" && "-translate-x-full",
                className,
              )}
              id={id}
              role="tooltip"
              style={position}
            >
              {content}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
