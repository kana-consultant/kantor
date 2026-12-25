import { cn } from "@/lib/utils";

/** Four windows of the KANTOR building. They light up for the module you are
 *  in, and stay dark for the others. */
export function LitWindows({ lit, className }: { lit: boolean; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("h-3 w-3 shrink-0 transition-opacity duration-200", lit ? "opacity-100" : "opacity-40", className)}
      viewBox="0 0 12 12"
    >
      <rect fill="currentColor" height="5" rx="1" width="5" x="0" y="0" />
      <rect fill="currentColor" height="5" opacity={lit ? 1 : 0.5} rx="1" width="5" x="7" y="0" />
      <rect fill="currentColor" height="5" opacity={lit ? 0.45 : 0.5} rx="1" width="5" x="0" y="7" />
      <rect fill="currentColor" height="5" rx="1" width="5" x="7" y="7" />
    </svg>
  );
}
