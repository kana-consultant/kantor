import { StatusBadge } from "@/components/shared/status-badge";

/** Whether time on a site counts as productive, or that nobody decided yet. */
export function SiteRating({ isProductive, isRated = true }: { isProductive: boolean; isRated?: boolean }) {
  if (!isRated) {
    return <StatusBadge label="Belum diatur" status="neutral" />;
  }
  return <StatusBadge status={isProductive ? "productive" : "unproductive"} />;
}
