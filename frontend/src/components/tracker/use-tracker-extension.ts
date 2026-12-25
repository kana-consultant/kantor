import { useCallback, useEffect, useRef, useState } from "react";

import { env } from "@/lib/env";
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  type PersonalAccessToken,
} from "@/services/personal-access-tokens";

const WEB_SOURCE = "KANTOR_WEB_APP";
const EXTENSION_SOURCE = "KANTOR_TRACKER_EXTENSION";
const TOKEN_NAME = "Activity Tracker Extension";

const PING_TIMEOUT_MS = 1500;
// Connecting makes the extension call the server several times, so it needs
// longer than a ping. Giving up too early would report a working extension as
// missing.
const CONNECT_TIMEOUT_MS = 20_000;
const STALE_TIMEOUT_MS = 2500;

const RELOAD_MESSAGE = "Ekstensinya baru diperbarui. Muat ulang halaman ini, lalu coba lagi.";

interface ExtensionMessage {
  source?: string;
  type?: string;
  requestId?: string;
  success?: boolean;
  error?: string;
  payload?: unknown;
}

function toPage(message: Record<string, unknown>) {
  window.postMessage({ source: WEB_SOURCE, ...message }, window.location.origin);
}

/** Calls onMessage for everything the extension posts to this page. */
function listenToExtension(onMessage: (message: ExtensionMessage) => void) {
  const handler = (event: MessageEvent) => {
    if (event.source !== window || !event.data || typeof event.data !== "object") {
      return;
    }
    const message = event.data as ExtensionMessage;
    if (message.source === EXTENSION_SOURCE) {
      onMessage(message);
    }
  };
  window.addEventListener("message", handler);
  return () => window.removeEventListener("message", handler);
}

function pingExtension() {
  return new Promise<boolean>((resolve) => {
    const finish = (found: boolean) => {
      stopListening();
      window.clearInterval(repeat);
      window.clearTimeout(timeout);
      resolve(found);
    };
    const stopListening = listenToExtension((message) => {
      if (message.type === "KANTOR_TRACKER_READY") {
        finish(true);
      }
    });
    const ping = () => toPage({ type: "KANTOR_TRACKER_PING" });
    const repeat = window.setInterval(ping, 400);
    const timeout = window.setTimeout(() => finish(false), PING_TIMEOUT_MS);
    ping();
  });
}

// After an extension update the old content script keeps running in open pages
// and can only fail; the new one, if there is one, may still answer.
function isStaleScriptError(error?: string) {
  return /context invalidated|sendMessage|baru diperbarui/i.test(error ?? "");
}

function enableExtension(token: string) {
  const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  return new Promise<unknown>((resolve, reject) => {
    const finish = (settle: () => void) => {
      stopListening();
      window.clearTimeout(timeout);
      settle();
    };
    let timeout = window.setTimeout(
      () => finish(() => reject(new Error("Ekstensinya tidak menjawab. Muat ulang halaman ini, lalu coba lagi."))),
      CONNECT_TIMEOUT_MS,
    );
    const stopListening = listenToExtension((message) => {
      if (message.type !== "KANTOR_TRACKER_RESULT" || message.requestId !== requestId) {
        return;
      }
      if (message.success) {
        finish(() => resolve(message.payload));
      } else if (isStaleScriptError(message.error)) {
        window.clearTimeout(timeout);
        timeout = window.setTimeout(() => finish(() => reject(new Error(RELOAD_MESSAGE))), STALE_TIMEOUT_MS);
      } else {
        finish(() => reject(new Error(message.error || "Gagal menghubungkan ekstensi. Coba lagi.")));
      }
    });
    toPage({
      type: "KANTOR_TRACKER_ENABLE",
      requestId,
      payload: {
        apiBaseUrl: new URL(env.VITE_API_BASE_URL, window.location.origin).toString(),
        dashboardUrl: window.location.href,
        token,
      },
    });
  });
}

// The extension signs in with a personal access token: it cannot renew the
// 15-minute token of the web app, because the refresh cookie is not sent from an
// extension. One account has one connected browser, so earlier tokens go away,
// but only after the new one works: a failed attempt must not cut off a browser
// that is still recording.
async function connectExtension() {
  const created = await createPersonalAccessToken({ name: TOKEN_NAME, expires_in_days: 365, scope: "tracker" });
  const state = (await enableExtension(created.token)) as { consented?: boolean; lastError?: string } | undefined;
  if (state?.consented === false) {
    throw new Error("Tracker belum menyala, server tidak terjangkau dari ekstensi. Coba lagi sebentar lagi.");
  }

  try {
    const earlier = (await listExtensionTokens()).filter((token) => token.id !== created.token_info.id);
    await Promise.all(earlier.map((token) => revokePersonalAccessToken(token.id)));
  } catch {
    // The next connection cleans up what is left.
  }
  return created.token_info.id;
}

/** The tokens the extension uses, the last used one first. */
export async function listExtensionTokens(): Promise<PersonalAccessToken[]> {
  const tokens = await listPersonalAccessTokens();
  return tokens
    .filter((token) => token.name === TOKEN_NAME)
    .sort((left, right) => (right.last_used_at ?? "").localeCompare(left.last_used_at ?? ""));
}

/** The extension in this browser: whether it is there, and connecting it. */
export function useTrackerExtension() {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const connecting = useRef(false);

  useEffect(() => {
    let active = true;
    const stopListening = listenToExtension((message) => {
      if (message.type === "KANTOR_TRACKER_READY") {
        setInstalled(true);
      }
    });
    void pingExtension().then((found) => {
      if (active) {
        setInstalled(found);
      }
    });
    return () => {
      active = false;
      stopListening();
    };
  }, []);

  /** Connects this browser and turns the tracker on. Returns the id of the
   *  token it uses from now on. */
  const connect = useCallback(async () => {
    if (connecting.current) {
      return null;
    }
    connecting.current = true;
    setIsConnecting(true);
    try {
      // Ask first, so nothing changes when there is no extension here.
      if (!(await pingExtension())) {
        setInstalled(false);
        throw new Error("Ekstensinya belum kebaca di browser ini. Pasang dulu, lalu muat ulang halaman ini.");
      }
      setInstalled(true);
      return await connectExtension();
    } finally {
      connecting.current = false;
      setIsConnecting(false);
    }
  }, []);

  return { installed, isConnecting, connect };
}
