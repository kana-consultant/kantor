import { adsPlatformMeta, channelMeta, leadSourceMeta, platformFitsChannel, platformMismatchNote } from "@/lib/marketing";
import { cn } from "@/lib/utils";
import type { LeadSourceChannel } from "@/types/marketing";

interface ChannelBadgeProps {
  channel: string;
  /** "channel" for a campaign's channel, "platform" for an ads-metric platform. */
  kind?: "channel" | "platform";
  className?: string;
}

// Neutral pill with a small coloured dot: the platform colour is an identity
// mark only, the label stays dark text for contrast in both themes.
export function ChannelBadge({ channel, kind = "channel", className }: ChannelBadgeProps) {
  const meta = kind === "platform" ? adsPlatformMeta(channel) : channelMeta(channel);

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface-muted px-2 py-0.5 text-xs font-medium dark:bg-surface text-text-primary",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", meta.dotClassName)} />
      <span className="truncate">{meta.label}</span>
    </span>
  );
}

/** Where a lead came from, in the colour of that channel. `wrap` lets a long
 *  name take two lines when a table column is short of room. */
export function LeadSourceBadge({ className, source, wrap = false }: { source: LeadSourceChannel; className?: string; wrap?: boolean }) {
  const meta = leadSourceMeta(source);
  const Icon = meta.icon;

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white",
        meta.dotClassName,
        className,
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span className={wrap ? undefined : "truncate"}>{meta.label}</span>
    </span>
  );
}

// Small note under an ads metric's platform when it does not fit the
// campaign's channel (never blocking, see platformFitsChannel). Short on
// screen; the tooltip and screen readers get both names.
export function PlatformMismatchNote({ channel, platform }: { channel?: string | null; platform: string }) {
  if (!channel || platformFitsChannel(channel, platform)) {
    return null;
  }
  const message = `Platform ${adsPlatformMeta(platform).label} beda dari kanal campaign (${channelMeta(channel).label})`;
  return (
    <p className="relative mt-1 text-xs text-text-secondary" title={message}>
      {/* Phone tables are narrow: the short form keeps the note on one line. */}
      <span aria-hidden="true" className="sm:hidden">Beda kanal</span>
      <span aria-hidden="true" className="hidden sm:inline">{platformMismatchNote}</span>
      <span className="sr-only">{message}</span>
    </p>
  );
}
