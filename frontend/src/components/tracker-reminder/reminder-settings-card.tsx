import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Send } from "lucide-react";

import { SectionHeading } from "@/components/shared/detail-list";
import { EmptyState } from "@/components/shared/empty-state";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/date";
import {
  getTrackerReminderConfig,
  sendTrackerReminderTest,
  trackerReminderKeys,
  updateTrackerReminderConfig,
  type TrackerReminderConfig,
  type UpdateTrackerReminderConfigPayload,
} from "@/services/tracker-reminder";
import { toast } from "@/stores/toast-store";

const TIMEZONE_OPTIONS = [
  { value: "Asia/Jakarta", label: "WIB (Jakarta)" },
  { value: "Asia/Makassar", label: "WITA (Makassar)" },
  { value: "Asia/Jayapura", label: "WIT (Jayapura)" },
  { value: "UTC", label: "UTC" },
];

const HOUR_OPTIONS = Array.from({ length: 25 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, "0")}.00`,
}));

const STALE_OPTIONS = [5, 10, 15, 30, 60].map((minutes) => ({ value: String(minutes), label: `${minutes} menit` }));

function formatNextReminder(iso: string | null | undefined, timezone: string) {
  if (!iso) {
    return "Belum ada jadwal";
  }
  try {
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return formatDateTime(iso);
  }
}

function toForm(config: TrackerReminderConfig): UpdateTrackerReminderConfigPayload {
  return {
    enabled: config.enabled,
    start_hour: config.start_hour,
    end_hour: config.end_hour,
    weekdays_only: config.weekdays_only,
    timezone: config.timezone,
    heartbeat_stale_minutes: config.heartbeat_stale_minutes,
    notify_in_app: config.notify_in_app,
    notify_whatsapp: config.notify_whatsapp,
  };
}

/** Reminds people during work hours when their tracker is not running. */
export function ReminderSettingsCard() {
  const configQuery = useQuery({ queryKey: trackerReminderKeys.config(), queryFn: getTrackerReminderConfig });

  if (configQuery.data) {
    return <ReminderForm config={configQuery.data} />;
  }
  if (configQuery.isError) {
    return (
      <EmptyState
        actionLabel="Coba lagi"
        description="Periksa koneksimu, lalu coba lagi."
        icon={BellRing}
        onAction={() => void configQuery.refetch()}
        title="Pengaturan pengingat gagal dimuat"
      />
    );
  }
  return (
    <Card className="max-w-3xl space-y-4 p-6">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </Card>
  );
}

function ReminderForm({ config }: { config: TrackerReminderConfig }) {
  const queryClient = useQueryClient();
  const saved = toForm(config);
  // Only what was changed, so a refresh in the background never undoes typing.
  const [changes, setChanges] = useState<Partial<UpdateTrackerReminderConfigPayload>>({});
  const form = { ...saved, ...changes };
  const set = (change: Partial<UpdateTrackerReminderConfigPayload>) => setChanges((current) => ({ ...current, ...change }));

  const hasChanges = (Object.keys(saved) as (keyof typeof saved)[]).some((key) => saved[key] !== form[key]);
  const isBackwards = form.end_hour <= form.start_hour;
  const hasNoChannel = form.enabled && !form.notify_in_app && !form.notify_whatsapp;

  const save = useMutation({
    mutationFn: updateTrackerReminderConfig,
    onSuccess: (data) => {
      queryClient.setQueryData<TrackerReminderConfig>(trackerReminderKeys.config(), data);
      setChanges({});
      toast.success("Pengaturan pengingat tersimpan");
    },
    onError: () => toast.error("Pengaturan gagal disimpan. Coba lagi."),
  });

  const test = useMutation({
    mutationFn: sendTrackerReminderTest,
    onSuccess: (data) => {
      const channels = [
        data.delivered_in_app ? "notifikasi KANTOR" : "",
        data.delivered_whatsapp ? "WhatsApp" : "",
      ].filter(Boolean);
      if (channels.length > 0) {
        toast.success(`Contoh terkirim ke kamu lewat ${channels.join(" dan ")}`);
      } else if (!data.whatsapp_error) {
        toast.info("Belum ada cara kirim yang aktif");
      }
      if (data.whatsapp_error) {
        toast.error("WhatsApp gagal terkirim", data.whatsapp_error);
      }
    },
    onError: () => toast.error("Contoh gagal dikirim. Coba lagi."),
  });

  return (
    <Card className="max-w-3xl p-6">
      <form
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isBackwards) {
            save.mutate(form);
          }
        }}
      >
        <SectionHeading
          description="Kalau tracker seseorang belum jalan di jam kerja, dia diingatkan tiap jam."
          title="Pengingat tracker"
        >
          <StatusBadge label={saved.enabled ? "Aktif" : "Nonaktif"} status={saved.enabled ? "active" : "neutral"} />
        </SectionHeading>

        <CheckRow
          checked={form.enabled}
          hint={
            saved.enabled ? `Berikutnya: ${formatNextReminder(config.next_reminder_at, config.timezone)}` : undefined
          }
          label="Ingatkan otomatis"
          onChange={(enabled) => set({ enabled })}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mulai jam">
            {(id) => (
              <Select
                id={id}
                onValueChange={(value) => set({ start_hour: Number(value) })}
                options={HOUR_OPTIONS.slice(0, 24)}
                value={String(form.start_hour)}
              />
            )}
          </Field>
          <Field error={isBackwards ? "Harus lebih dari jam mulai." : undefined} label="Sampai jam">
            {(id) => (
              <Select
                id={id}
                onValueChange={(value) => set({ end_hour: Number(value) })}
                options={HOUR_OPTIONS.slice(1)}
                value={String(form.end_hour)}
              />
            )}
          </Field>
          <Field label="Zona waktu">
            {(id) => (
              <Select
                id={id}
                onValueChange={(timezone) => set({ timezone })}
                options={TIMEZONE_OPTIONS}
                value={form.timezone}
              />
            )}
          </Field>
          <Field label="Ingatkan kalau tidak ada data selama">
            {(id) => (
              <Select
                id={id}
                onValueChange={(value) => set({ heartbeat_stale_minutes: Number(value) })}
                options={STALE_OPTIONS}
                value={String(form.heartbeat_stale_minutes)}
              />
            )}
          </Field>
        </div>

        <div className="space-y-3">
          <CheckRow
            checked={form.weekdays_only}
            label="Hari kerja saja (Senin sampai Jumat)"
            onChange={(weekdays_only) => set({ weekdays_only })}
          />
          <CheckRow
            checked={form.notify_in_app}
            label="Lewat notifikasi KANTOR"
            onChange={(notify_in_app) => set({ notify_in_app })}
          />
          <CheckRow
            checked={form.notify_whatsapp}
            hint="Perlu WhatsApp tersambung di WA Broadcast, dan nomor orangnya sudah diisi."
            label="Lewat WhatsApp"
            onChange={(notify_whatsapp) => set({ notify_whatsapp })}
          />
          {hasNoChannel ? (
            <p className="text-sm text-error" role="alert">
              Pilih minimal satu cara kirim, supaya pengingatnya sampai.
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          {hasChanges ? <p className="mr-auto text-sm text-text-secondary">Ada perubahan yang belum disimpan.</p> : null}
          <Button
            disabled={test.isPending || hasChanges || (!saved.notify_in_app && !saved.notify_whatsapp)}
            onClick={() => test.mutate()}
            title={hasChanges ? "Simpan dulu perubahannya" : undefined}
            type="button"
            variant="outline"
          >
            <Send className="h-4 w-4" />
            {test.isPending ? "Mengirim..." : "Kirim contoh ke saya"}
          </Button>
          <Button disabled={save.isPending || !hasChanges || isBackwards || hasNoChannel} type="submit">
            {save.isPending ? "Menyimpan..." : "Simpan"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Field({ children, error, label }: { label: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-text-primary" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="text-sm text-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CheckRow({
  checked,
  hint,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  hint?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        checked={checked}
        className="mt-0.5 h-4 w-4 shrink-0"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-text-primary">{label}</span>
        {hint ? <span className="block text-pretty text-sm text-text-secondary">{hint}</span> : null}
      </span>
    </label>
  );
}
