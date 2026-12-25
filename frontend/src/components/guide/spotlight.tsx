import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";

import { findSpot, revealSpot, spotRect, type SpotRect } from "@/lib/find-spot";
import type { Spot } from "@/lib/guides";

// Long enough for a menu group or a form to open and stop moving.
const SETTLE_TIME = 700;

interface SpotOptions {
  fallback?: Spot;
  /** Look in the form that is open on top of the page. */
  inPanel?: boolean;
}

/** Follows the element on screen: the page may scroll or be resized, and a form
 *  slides in. */
export function useSpotRect(spot: Spot, { fallback, inPanel = false }: SpotOptions = {}): SpotRect | null {
  const [rect, setRect] = useState<SpotRect | null>(null);

  useLayoutEffect(() => {
    const startedAt = performance.now();
    let frame = 0;
    let revealed: HTMLElement | null = null;

    const measure = () => {
      const element = findSpot(spot, inPanel) ?? (fallback ? findSpot(fallback) : null);
      const isSettling = performance.now() - startedAt < SETTLE_TIME;
      if (element && isSettling && element !== revealed) {
        revealed = element;
        revealSpot(element);
      }
      const next = element ? spotRect(element) : null;
      setRect((current) => {
        // While a form opens, the light waits where it was.
        if (!next) {
          return isSettling ? current : null;
        }
        return current && isSameRect(current, next) ? current : next;
      });
      return isSettling;
    };
    const follow = () => {
      if (measure()) {
        frame = window.requestAnimationFrame(follow);
      }
    };

    frame = window.requestAnimationFrame(follow);
    window.addEventListener("resize", measure);
    document.addEventListener("scroll", measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      document.removeEventListener("scroll", measure, true);
    };
  }, [spot, fallback, inPanel]);

  return rect;
}

function isSameRect(a: SpotRect, b: SpotRect) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

interface SpotlightDialogProps {
  labelledBy: string;
  /** The part to keep lit; the whole page is dimmed without it. */
  rect: SpotRect | null;
  /** Changes with every step, so the ring draws attention again. */
  stepKey?: string | number;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSpotClick?: () => void;
  onDimClick?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void;
  children: ReactNode;
}

/** Dims the page except one part of it. A native modal: it keeps the keyboard
 *  inside, and gives focus back when it closes. */
export function SpotlightDialog({
  labelledBy,
  rect,
  stepKey,
  initialFocusRef,
  onClose,
  onSpotClick,
  onDimClick,
  onKeyDown,
  children,
}: SpotlightDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    initialFocusRef?.current?.focus();
    return () => dialog?.close();
  }, [initialFocusRef]);

  return (
    <dialog
      aria-labelledby={labelledBy}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-text-primary backdrop:bg-transparent"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        // A form under the guide, or the page's shortcuts, must not react.
        event.stopPropagation();
        onKeyDown?.(event);
      }}
      ref={dialogRef}
    >
      {rect ? (
        <div
          aria-hidden="true"
          className="spotlight"
          onClick={onSpotClick}
          style={{
            transform: `translate(${rect.x}px, ${rect.y}px)`,
            width: rect.width,
            height: rect.height,
            cursor: onSpotClick ? "pointer" : undefined,
          }}
        >
          <span className="spotlight-pulse" key={stepKey} />
        </div>
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-[rgb(12_14_20/0.5)]" onClick={onDimClick} />
      )}
      {children}
    </dialog>
  );
}
