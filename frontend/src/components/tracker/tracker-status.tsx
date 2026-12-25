import { useEffect, useState, type ReactNode } from "react";
import { Copy, Download, Settings2 } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, formatTimeAgo } from "@/lib/date";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast-store";

import type { BrowserKind, TrackerState, TrackerStatus } from "./use-tracker-status";

const WHAT_IS_RECORDED = "Yang dicatat cuma alamat dan judul halaman, plus lamanya.";

/** Set right before the page reloads to look for a just installed extension. */
const CHECK_KEY = "kantor.tracker.check";

const EXTENSIONS_PAGE: Record<BrowserKind, string> = {
  chrome: "chrome://extensions",
  edge: "edge://extensions",
  firefox: "about:debugging#/runtime/this-firefox",
  safari: "chrome://extensions",
  phone: "chrome://extensions",
};

/** The first thing on the page: is my tracker running, and if not, what now. */
export function TrackerStatusPanel({ status }: { status: TrackerStatus }) {
  const [isManaging, setIsManaging] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [movesHere, setMovesHere] = useState(false);
  const { browser, consented, isConnecting, lastSeenAt, now, state, turnOn, version } = status;

  if (state === "checking") {
    return (
      <Card className="flex items-center gap-3 px-4 py-3.5">
        <Skeleton className="h-2.5 w-2.5 rounded-full" />
        <Skeleton className="h-5 w-56" />
      </Card>
    );
  }

  const manage = (
    <Button onClick={() => setIsManaging(true)} type="button" variant="outline">
      <Settings2 className="h-4 w-4" />
      Kelola tracker
    </Button>
  );
  const dialogs = (
    <>
      <ManageDialog isOpen={isManaging} onClose={() => setIsManaging(false)} status={status} />
      <UpdateDialog isOpen={isUpdating} onClose={() => setIsUpdating(false)} status={status} />
    </>
  );

  if (state === "install" || (state === "elsewhere" && movesHere && !status.installed)) {
    return (
      <>
        <SetupCard status={status}>{consented ? manage : null}</SetupCard>
        {dialogs}
      </>
    );
  }

  const lastData = lastSeenAt ? `Data terakhir masuk ${formatTimeAgo(lastSeenAt, now)}.` : "Belum pernah ada data yang masuk.";
  const lines: Record<Exclude<TrackerState, "checking" | "install">, { title: string; body: string }> = {
    "turn-on": { title: "Tracker belum nyala", body: `Ekstensinya sudah terpasang, tinggal satu klik. ${WHAT_IS_RECORDED}` },
    running: {
      title: "Tracker jalan",
      body: status.isUnsureWhere ? `${lastData} Baru pindah ke browser ini? Sambungkan lagi dari Kelola tracker.` : lastData,
    },
    elsewhere:
      browser === "phone"
        ? { title: "Tracker jalan di komputermu", body: lastData }
        : { title: "Tracker jalan di browser lain", body: `${lastData} Satu akun cuma bisa satu browser.` },
    waiting: { title: "Menunggu data dari browser ini", body: "Biasanya masuk dalam setengah menit." },
    silent: { title: "Tracker nyala, tapi datanya tidak masuk", body: `${lastData} Sambungkan lagi, biasanya langsung beres.` },
    phone: { title: "Tracker dipasang di komputer", body: "Buka halaman ini di Chrome, Edge, atau Firefox di komputermu." },
  };
  const line = lines[state];

  return (
    <>
      <Card className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <StatusDot state={state} />
          <div className="min-w-0" role="status">
            <p className="text-sm font-semibold text-text-primary">{line.title}</p>
            <p className="text-pretty text-sm text-text-secondary">
              {line.body}
              {version?.needs_update && state !== "phone" ? ` Ekstensi versi baru (v${version.latest_version}) sudah ada.` : ""}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {state === "turn-on" ? (
            <Button disabled={isConnecting} onClick={() => void turnOn()} type="button">
              {isConnecting ? "Menghubungkan..." : "Hubungkan & Aktifkan"}
            </Button>
          ) : null}
          {state === "silent" ? (
            <Button disabled={isConnecting} onClick={() => void turnOn()} type="button">
              {isConnecting ? "Menyambungkan..." : "Sambungkan lagi"}
            </Button>
          ) : null}
          {state === "elsewhere" && browser !== "phone" ? (
            <Button
              disabled={isConnecting}
              onClick={() => (status.installed ? void turnOn() : setMovesHere(true))}
              type="button"
              variant="outline"
            >
              {isConnecting ? "Menyambungkan..." : "Pindah ke browser ini"}
            </Button>
          ) : null}
          {version?.needs_update && state !== "phone" ? (
            <Button onClick={() => setIsUpdating(true)} type="button" variant="outline">
              Cara memperbarui
            </Button>
          ) : null}
          {consented ? manage : null}
        </div>
      </Card>
      {dialogs}
    </>
  );
}

function StatusDot({ state }: { state: TrackerState }) {
  const isLive = state === "running" || state === "elsewhere";
  return (
    <span aria-hidden="true" className="relative mt-1.5 flex h-2.5 w-2.5 shrink-0">
      {isLive ? (
        <span className="absolute inset-0 rounded-full bg-success-vivid opacity-50 motion-safe:animate-ping motion-safe:[animation-duration:2.4s] motion-reduce:hidden" />
      ) : null}
      <span
        className={cn(
          "relative h-2.5 w-2.5 rounded-full",
          isLive ? "bg-success-vivid" : state === "silent" ? "bg-warning-vivid" : "bg-text-tertiary",
        )}
      />
    </span>
  );
}

/** Installing the extension in this browser, in three steps. */
function SetupCard({ children, status }: { children?: ReactNode; status: TrackerStatus }) {
  const { browser, download } = status;
  const [hasDownloaded, setHasDownloaded] = useState(false);
  // Read first and cleared after, so the message shows once per check.
  const [cameBack] = useState(() => window.sessionStorage.getItem(CHECK_KEY) !== null);
  useEffect(() => window.sessionStorage.removeItem(CHECK_KEY), []);

  const isFirefox = browser === "firefox";
  const page = EXTENSIONS_PAGE[browser];

  return (
    <Card className="p-5 sm:p-6">
      <SectionHeading
        description="Cukup sekali. Habis itu jam kerjamu di browser tercatat sendiri."
        title="Pasang tracker di browser ini"
      >
        {children}
      </SectionHeading>
      {browser === "safari" ? (
        <p className="mt-3 text-sm text-warning">Safari belum bisa dipakai. Buka halaman ini di Chrome, Edge, atau Firefox.</p>
      ) : null}
      <ol className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-3">
        <SetupStep number={1} title="Unduh ekstensinya">
          <p>Isinya file ZIP. Buka sampai jadi folder, lalu simpan di tempat yang tidak bakal kehapus.</p>
          <Button
            disabled={download.isPending}
            onClick={() => download.mutate(isFirefox ? "firefox" : "chrome", { onSuccess: () => setHasDownloaded(true) })}
            type="button"
            variant={hasDownloaded || cameBack ? "outline" : "default"}
          >
            <Download className="h-4 w-4" />
            {download.isPending ? "Mengunduh..." : "Unduh ekstensi"}
          </Button>
        </SetupStep>

        <SetupStep number={2} title="Pasang di browser">
          <p>
            Buka <CopyText text={page} />
            {isFirefox ? (
              <>
                , klik <Name>Load Temporary Add-on</Name>, lalu pilih file <Name>manifest.json</Name> di folder tadi. Firefox
                melupakannya tiap kali ditutup, jadi lebih enak pakai Chrome atau Edge.
              </>
            ) : (
              <>
                , nyalakan <Name>Developer mode</Name>, klik <Name>Load unpacked</Name>, lalu pilih folder tadi.
              </>
            )}
          </p>
          {cameBack ? (
            <p className="text-warning" role="alert">
              Belum kebaca. Cek di halaman tadi: KANTOR Activity Tracker sudah ada dan tombolnya menyala?
            </p>
          ) : null}
          <Button
            onClick={() => {
              // The extension only joins pages that open after it was installed.
              window.sessionStorage.setItem(CHECK_KEY, "1");
              window.location.reload();
            }}
            type="button"
            variant={hasDownloaded || cameBack ? "default" : "outline"}
          >
            Sudah kupasang
          </Button>
        </SetupStep>

        <SetupStep isUpcoming number={3} title="Nyalakan">
          <p>
            Klik <Name>Hubungkan & Aktifkan</Name> yang nanti muncul di sini.
          </p>
          <p>
            {WHAT_IS_RECORDED} Ketikan, kata sandi, dan isi halaman tidak. Yang bisa lihat: kamu dan yang punya akses
            Aktivitas tim.
          </p>
        </SetupStep>
      </ol>
    </Card>
  );
}

function SetupStep({
  children,
  isUpcoming = false,
  number,
  title,
}: {
  children: ReactNode;
  isUpcoming?: boolean;
  number: number;
  title: string;
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
          isUpcoming ? "bg-surface-muted text-text-secondary" : "bg-module-light text-module-dark",
        )}
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-3 pt-0.5 text-sm text-text-secondary [&_p]:text-pretty">
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        {children}
      </div>
    </li>
  );
}

function Name({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-text-primary">{children}</strong>;
}

/** An address the page may not open itself, so it can be copied instead. */
function CopyText({ text }: { text: string }) {
  return (
    <button
      aria-label={`Salin ${text}`}
      className="inline-flex max-w-full items-center gap-1 rounded bg-surface-muted px-1.5 align-baseline font-mono text-xs text-text-primary transition-colors duration-150 hover:bg-border focus-visible:shadow-focus focus-visible:outline-none"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => toast.success("Alamat disalin", "Tempel di kolom alamat browser."),
          () => toast.error("Gagal menyalin. Ketik sendiri alamatnya."),
        );
      }}
      type="button"
    >
      <span className="truncate">{text}</span>
      <Copy className="h-3 w-3 shrink-0" />
    </button>
  );
}

function ManageDialog({ isOpen, onClose, status }: { isOpen: boolean; onClose: () => void; status: TrackerStatus }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const { installed, isConnecting, lastSeenAt, timezone, turnOff, turnOn, version } = status;

  return (
    <>
      <Dialog onOpenChange={(open) => (!open ? onClose() : undefined)} open={isOpen && !isConfirming}>
        <DialogContent size="md">
          <DialogHeader className="flex items-start justify-between gap-4">
            <div>
              <DialogTitle>Kelola tracker</DialogTitle>
              <DialogDescription>{WHAT_IS_RECORDED}</DialogDescription>
            </div>
            <DialogClose />
          </DialogHeader>
          <DialogBody className="space-y-5">
            <DetailList>
              <DetailItem label="Data terakhir" value={lastSeenAt ? formatDateTime(lastSeenAt) : "Belum ada"} />
              <DetailItem
                label="Versi ekstensi"
                value={
                  version?.reported_version
                    ? `v${version.reported_version}${version.needs_update ? `, terbaru v${version.latest_version}` : ""}`
                    : "Belum diketahui"
                }
              />
              <DetailItem label="Zona waktu" value={timezone ?? "Belum diketahui"} />
            </DetailList>
            <div className="divide-y divide-border border-t border-border">
              <ManageAction
                body={
                  installed
                    ? "Jam kerjamu tidak bertambah? Sambungkan ulang browser ini."
                    : "Ekstensinya tidak ada di browser ini. Pasang dulu untuk menyambungkannya."
                }
                title="Data tidak masuk"
              >
                <Button
                  disabled={isConnecting || !installed}
                  onClick={() => void turnOn().then(onClose)}
                  type="button"
                  variant="outline"
                >
                  {isConnecting ? "Menyambungkan..." : "Sambungkan lagi"}
                </Button>
              </ManageAction>
              <ManageAction
                body="Buka halaman ini di sana, lalu ikuti langkahnya. Browser yang lama otomatis berhenti."
                title="Ganti browser atau komputer"
              />
              <ManageAction body="Ekstensinya tetap terpasang, tapi tidak mencatat apa-apa." title="Berhenti dicatat">
                <Button className="text-error-strong" onClick={() => setIsConfirming(true)} type="button" variant="outline">
                  Matikan tracker
                </Button>
              </ManageAction>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        confirmLabel="Matikan tracker"
        description="Jam kerjamu tidak dicatat sampai kamu menyalakannya lagi. Data yang sudah ada tetap tersimpan."
        isLoading={turnOff.isPending}
        isOpen={isOpen && isConfirming}
        onClose={() => setIsConfirming(false)}
        onConfirm={() =>
          turnOff.mutate(undefined, {
            onSuccess: () => {
              setIsConfirming(false);
              onClose();
            },
          })
        }
        title="Matikan tracker?"
        tone="warning"
      />
    </>
  );
}

function ManageAction({ body, children, title }: { body: string; children?: ReactNode; title: string }) {
  return (
    <div className="flex flex-col gap-3 py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-text-primary">{title}</p>
        <p className="mt-0.5 text-pretty text-sm text-text-secondary">{body}</p>
      </div>
      {children ? <div className="shrink-0">{children}</div> : null}
    </div>
  );
}

function UpdateDialog({ isOpen, onClose, status }: { isOpen: boolean; onClose: () => void; status: TrackerStatus }) {
  const { browser, download, version } = status;
  const isFirefox = browser === "firefox";

  return (
    <Dialog onOpenChange={(open) => (!open ? onClose() : undefined)} open={isOpen}>
      <DialogContent size="sm">
        <DialogHeader className="flex items-start justify-between gap-4">
          <div>
            <DialogTitle>Perbarui ekstensi</DialogTitle>
            <DialogDescription>
              {`Punyamu v${version?.reported_version ?? "?"}, yang terbaru v${version?.latest_version ?? "?"}.`}
            </DialogDescription>
          </div>
          <DialogClose />
        </DialogHeader>
        <DialogBody>
          <ol className="list-decimal space-y-2.5 pl-5 text-sm text-text-secondary marker:font-semibold marker:text-text-primary">
            <li>Unduh versi baru dan buka ZIP-nya.</li>
            <li>
              Salin isinya ke folder ekstensi yang lama, timpa semuanya. Dengan begitu data yang belum terkirim tidak hilang.
            </li>
            <li>
              Buka <CopyText text={EXTENSIONS_PAGE[browser]} />, lalu klik {isFirefox ? <Name>Reload</Name> : "ikon muat ulang"} di
              KANTOR Activity Tracker.
            </li>
            <li>Muat ulang halaman ini. Kalau datanya tidak masuk, klik Sambungkan lagi.</li>
          </ol>
          <Button
            className="mt-5"
            disabled={download.isPending}
            onClick={() => download.mutate(isFirefox ? "firefox" : "chrome")}
            type="button"
          >
            <Download className="h-4 w-4" />
            {download.isPending ? "Mengunduh..." : "Unduh versi baru"}
          </Button>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
