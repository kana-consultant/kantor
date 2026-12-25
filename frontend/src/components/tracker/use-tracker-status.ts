import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/hooks/use-auth";
import { triggerDownload } from "@/lib/download";
import {
  downloadTrackerExtension,
  getTrackerConsent,
  getTrackerExtensionStatus,
  revokeTrackerConsent,
  trackerKeys,
} from "@/services/operational-tracker";
import { toast } from "@/stores/toast-store";

import { listExtensionTokens, useTrackerExtension } from "./use-tracker-extension";

/** What the user needs to know, or do, about their own tracker. */
export type TrackerState =
  | "checking"
  /** On a phone, where the extension does not run. */
  | "phone"
  /** No extension in this browser. */
  | "install"
  /** Extension found, tracker turned off. */
  | "turn-on"
  /** Recording from this browser. */
  | "running"
  /** Recording, but from another browser. */
  | "elsewhere"
  /** Turned on; the first data of this visit is on its way. */
  | "waiting"
  /** Turned on, but nothing comes in. */
  | "silent";

export type BrowserKind = "chrome" | "edge" | "firefox" | "safari" | "phone";

export function detectBrowser(userAgent = navigator.userAgent): BrowserKind {
  if (/android|iphone|ipad|mobile/i.test(userAgent)) {
    return "phone";
  }
  if (/firefox/i.test(userAgent)) {
    return "firefox";
  }
  if (/edg\//i.test(userAgent)) {
    return "edge";
  }
  return /safari/i.test(userAgent) && !/chrome|chromium/i.test(userAgent) ? "safari" : "chrome";
}

// The extension sends something every 30 seconds while the browser is open.
const REFRESH_MS = 30_000;
const LIVE_MS = 3 * 60_000;
const FIRST_DATA_MS = 60_000;

export function useTrackerStatus() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { installed, isConnecting, connect } = useTrackerExtension();
  const [browser] = useState(() => detectBrowser());
  const storageKey = `kantor.tracker.${session?.user.id ?? ""}`;

  const consentQuery = useQuery({ queryKey: trackerKeys.consent(), queryFn: getTrackerConsent });
  const versionQuery = useQuery({ queryKey: trackerKeys.extensionStatus(), queryFn: getTrackerExtensionStatus });
  const consented = Boolean(consentQuery.data?.consented);
  const tokensQuery = useQuery({
    queryKey: trackerKeys.extensionTokens(),
    queryFn: listExtensionTokens,
    enabled: consented,
    refetchInterval: REFRESH_MS,
  });
  const token = tokensQuery.data?.[0];
  const lastSeenAt = token?.last_used_at ?? null;

  const [now, setNow] = useState(() => Date.now());
  const [openedAt] = useState(now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // A computer whose clock is wrong would call every timestamp old, so new data
  // since the page was opened counts as live too.
  const seen = useRef<{ value: string | null; at: number }>({ value: null, at: 0 });
  useEffect(() => {
    if (lastSeenAt && lastSeenAt !== seen.current.value) {
      seen.current = { value: lastSeenAt, at: seen.current.value ? Date.now() : 0 };
    }
  }, [lastSeenAt]);
  const isLive =
    lastSeenAt !== null && (now - new Date(lastSeenAt).getTime() < LIVE_MS || now - seen.current.at < LIVE_MS);

  const connectedHere = window.localStorage.getItem(storageKey);
  const isElsewhere =
    browser === "phone" || installed === false || (connectedHere !== null && token !== undefined && connectedHere !== token.id);

  let state: TrackerState;
  if (consentQuery.isLoading || (consented && tokensQuery.isLoading)) {
    state = "checking";
  } else if (consented && isLive) {
    state = isElsewhere ? "elsewhere" : "running";
  } else if (browser === "phone") {
    state = "phone";
  } else if (installed === null) {
    state = "checking";
  } else if (!installed) {
    state = "install";
  } else if (!consented) {
    state = "turn-on";
  } else {
    state = now - openedAt < FIRST_DATA_MS ? "waiting" : "silent";
  }

  const refresh = () =>
    Promise.all(
      [trackerKeys.consent(), trackerKeys.consents(), trackerKeys.extensionTokens(), trackerKeys.extensionStatus()].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );

  async function turnOn() {
    try {
      const tokenId = await connect();
      if (!tokenId) {
        return;
      }
      window.localStorage.setItem(storageKey, tokenId);
      await refresh();
      setNow(Date.now());
      toast.success("Tracker menyala", "Kerja seperti biasa aja, jam kerjamu tercatat sendiri.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Gagal menghubungkan ekstensi. Coba lagi.");
    }
  }

  const turnOff = useMutation({
    mutationFn: revokeTrackerConsent,
    onSuccess: async () => {
      await refresh();
      toast.success("Tracker dimatikan", "Tidak ada lagi yang dicatat sampai kamu menyalakannya.");
    },
    onError: () => toast.error("Tracker gagal dimatikan. Coba lagi."),
  });

  const download = useMutation({
    mutationFn: async (target: "chrome" | "firefox") => {
      const file = await downloadTrackerExtension(target);
      triggerDownload(file.blob, file.filename || "kantor-activity-tracker.zip");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Ekstensi gagal diunduh. Coba lagi."),
  });

  return {
    state,
    // Browsers connected before this was remembered, and browsers that never
    // were: the extension does not say which of the two it is.
    isUnsureWhere: state === "running" && connectedHere === null,
    browser,
    installed: installed === true,
    consented,
    lastSeenAt,
    now,
    timezone: session?.user.browser_timezone ?? null,
    version: versionQuery.data,
    isConnecting,
    turnOn,
    turnOff,
    download,
  };
}

export type TrackerStatus = ReturnType<typeof useTrackerStatus>;
