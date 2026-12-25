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

/** The form or detail panel that is open on top of the page, if any. */
export function openPanel(): HTMLElement | null {
  const panels = document.querySelectorAll<HTMLElement>('[data-modal-root="open"] [role="dialog"]');
  return panels[panels.length - 1] ?? null;
}

/** Closes it the way a click beside it does. */
export function closePanel() {
  openPanel()?.closest("[data-modal-root]")?.querySelector<HTMLElement>(":scope > button")?.click();
}

/** The label of a form field together with its control. */
function findField(panel: HTMLElement, name: string): HTMLElement | null {
  const label = Array.from(panel.querySelectorAll<HTMLElement>("label, legend, p")).find((element) =>
    (element.textContent ?? "").trim().startsWith(name),
  );
  if (!label) {
    return null;
  }
  const control = label instanceof HTMLLabelElement && label.htmlFor ? document.getElementById(label.htmlFor) : null;
  let field = label.parentElement;
  while (field && control && !field.contains(control)) {
    field = field.parentElement;
  }
  return field && panel.contains(field) ? field : label;
}

/** The element a guide step points at, or null when it is not on the page.
 *  With `inPanel` it is looked for in the open form, and stands for the whole
 *  form when that field is not there (it may depend on what is filled in). */
export function findSpot(spot: Spot, inPanel = false): HTMLElement | null {
  if (typeof spot === "string") {
    return firstOnScreen(document.querySelectorAll<HTMLElement>(spot));
  }
  if (inPanel) {
    const panel = openPanel();
    if (!panel) {
      return null;
    }
    if ("field" in spot) {
      return findField(panel, spot.field) ?? panel;
    }
    if ("button" in spot) {
      return (
        Array.from(panel.querySelectorAll<HTMLElement>("button")).find((element) =>
          (element.textContent ?? "").trim().startsWith(spot.button),
        ) ?? panel
      );
    }
    return panel;
  }
  if ("button" in spot) {
    return firstOnScreen(startsWith(`${CONTENT} button, ${CONTENT} a`, spot.button));
  }
  if ("heading" in spot) {
    const heading = firstOnScreen(startsWith(`${CONTENT} h2, ${CONTENT} h3`, spot.heading));
    return heading?.closest<HTMLElement>(`[data-card], section:not(${CONTENT})`) ?? heading?.parentElement ?? null;
  }
  return null;
}

/** The box that scrolls the element: the page, or the body of a form. */
function scrollBox(element: HTMLElement): HTMLElement | null {
  const page = element.closest<HTMLElement>(CONTENT);
  if (page) {
    return page;
  }
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(box).overflowY)) {
      return box;
    }
  }
  return null;
}

/** Scrolls the page, or the form, just enough to show the element. */
export function revealSpot(element: HTMLElement) {
  const page = scrollBox(element);
  if (!page) {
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
  const view = scrollBox(element)?.getBoundingClientRect();
  const left = Math.max(box.left - padding, view?.left ?? 0);
  const top = Math.max(box.top - padding, view?.top ?? 0);
  const right = Math.min(box.right + padding, view?.right ?? window.innerWidth);
  const bottom = Math.min(box.bottom + padding, view?.bottom ?? window.innerHeight);

  return { x: left, y: top, width: Math.max(right - left, 0), height: Math.max(bottom - top, 0) };
}
