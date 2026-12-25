import type { Spot } from "@/lib/guides";

const CONTENT = "#konten";

function firstOnScreen(elements: Iterable<HTMLElement>) {
  for (const element of elements) {
    const rect = element.getBoundingClientRect();
    // The phone menu waits outside the left edge until it is opened.
    if (rect.width > 0 && rect.height > 0 && rect.left >= 0) {
      return element;
    }
  }
  return null;
}

function startsWith(selector: string, text: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((element) =>
    (element.textContent ?? "").trim().startsWith(text),
  );
}

/** The element a guide step points at, or null when it is not on the page. */
export function findSpot(spot: Spot): HTMLElement | null {
  if (typeof spot === "string") {
    return firstOnScreen(document.querySelectorAll<HTMLElement>(spot));
  }
  if ("button" in spot) {
    return firstOnScreen(startsWith(`${CONTENT} button, ${CONTENT} a`, spot.button));
  }
  const heading = firstOnScreen(startsWith(`${CONTENT} h2, ${CONTENT} h3`, spot.heading));
  return heading?.closest<HTMLElement>(`[data-card], section:not(${CONTENT})`) ?? heading?.parentElement ?? null;
}

/** Scrolls the page just enough to show the element. */
export function revealSpot(element: HTMLElement) {
  const page = element.closest<HTMLElement>(CONTENT);
  if (!page) {
    element.scrollIntoView({ block: "nearest" });
    return;
  }
  const margin = 16;
  const box = element.getBoundingClientRect();
  const view = page.getBoundingClientRect();
  const isTall = box.height > view.height * 0.6;

  if (box.top < view.top + margin || (isTall && box.top > view.top + view.height * 0.4)) {
    page.scrollTop += box.top - view.top - margin;
  } else if (!isTall && box.bottom > view.bottom - margin) {
    page.scrollTop += box.top - view.top - (view.height - box.height) / 2;
  }
}

export interface SpotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the element is, with a little air around it, cut off where the page
 *  itself is cut off. */
export function spotRect(element: HTMLElement): SpotRect {
  const padding = 4;
  const box = element.getBoundingClientRect();
  const view = element.closest(CONTENT)?.getBoundingClientRect();
  const left = Math.max(box.left - padding, view?.left ?? 0);
  const top = Math.max(box.top - padding, view?.top ?? 0);
  const right = Math.min(box.right + padding, view?.right ?? window.innerWidth);
  const bottom = Math.min(box.bottom + padding, view?.bottom ?? window.innerHeight);

  return { x: left, y: top, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0) };
}
