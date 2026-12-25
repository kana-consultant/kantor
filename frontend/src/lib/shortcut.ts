const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** "⌘K" on a Mac, "Ctrl K" elsewhere. */
export function shortcutLabel(key: string) {
  return isMac ? `⌘${key}` : `Ctrl ${key}`;
}
