import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Save } from "lucide-react";

import { formHintClassName } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { adminRbacKeys, updateLeadFollowUp } from "@/services/admin-rbac";
import { leadsKeys } from "@/services/marketing-leads";
import { toast } from "@/stores/toast-store";
import type { LeadFollowUpSetting } from "@/types/admin";

const MAX_IDLE_DAYS = 60;

/** When a quiet lead counts as "perlu follow-up", and how sales hears of it. */
export function LeadFollowUpCard({ setting, canManage }: { setting: LeadFollowUpSetting; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(setting.enabled);
  const [idleDays, setIdleDays] = useState(String(setting.idle_days));
  const [inApp, setInApp] = useState(setting.channels.in_app);
  const [whatsapp, setWhatsApp] = useState(setting.channels.whatsapp);

  useEffect(() => {
    setEnabled(setting.enabled);
    setIdleDays(String(setting.idle_days));
    setInApp(setting.channels.in_app);
    setWhatsApp(setting.channels.whatsapp);
  }, [setting]);

  const days = Number(idleDays);
  const daysValid = Number.isInteger(days) && days >= 1 && days <= MAX_IDLE_DAYS;

  const mutation = useMutation({
    mutationFn: updateLeadFollowUp,
    onSuccess: async (settings) => {
      queryClient.setQueryData(adminRbacKeys.settings(), settings);
      toast.success("Pengingat follow-up lead disimpan");
      await queryClient.invalidateQueries({ queryKey: leadsKeys.all });
    },
    onError: (error) => toast.error("Gagal menyimpan pengingat follow-up lead", error instanceof Error ? error.message : undefined),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (daysValid) {
      mutation.mutate({ enabled, idle_days: days, channels: { in_app: inApp, whatsapp } });
    }
  };

  return (
    <Card className="p-6 xl:col-span-2">
      <form className="space-y-5" onSubmit={submit}>
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-surface-muted p-2.5 text-text-secondary">
            <AlarmClock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-text-primary">Pengingat follow-up lead</h2>
            <p className="mt-1 text-pretty text-sm text-text-secondary">
              Lead yang masih berjalan tapi didiamkan akan ditandai di halaman Leads, dan sales-nya diingatkan di hari kerja. Lead tanpa sales
              diingatkan ke semua orang yang bisa mengubah lead.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-semibold text-text-primary" htmlFor="lead-idle-days">
            Dianggap didiamkan setelah
          </label>
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <Input
              aria-describedby="lead-idle-days-hint"
              className="w-20"
              disabled={!canManage}
              id="lead-idle-days"
              max={MAX_IDLE_DAYS}
              min={1}
              onChange={(event) => setIdleDays(event.target.value)}
              required
              type="number"
              value={idleDays}
            />
            hari tanpa aktivitas
          </div>
          <p className={formHintClassName} id="lead-idle-days-hint">
            1 sampai {MAX_IDLE_DAYS} hari. Catatan, follow-up, dan perubahan status dihitung sebagai aktivitas.
          </p>
        </div>

        <fieldset className="space-y-3" disabled={!canManage}>
          <legend className="sr-only">Cara mengingatkan</legend>
          <Toggle checked={enabled} hint="Saat nonaktif, lead tetap ditandai di halaman Leads tapi tidak ada yang diingatkan." label="Ingatkan sales" onChange={setEnabled} />
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Check checked={inApp} disabled={!enabled} label="Notifikasi di aplikasi" onChange={setInApp} />
            <Check checked={whatsapp} disabled={!enabled} label="WhatsApp" onChange={setWhatsApp} />
          </div>
          <p className={formHintClassName}>WhatsApp butuh WA Broadcast yang aktif dan nomor WA di profil sales.</p>
        </fieldset>

        <div className="flex justify-end">
          <Button disabled={!canManage || !daysValid || mutation.isPending} type="submit">
            <Save className="h-4 w-4" />
            Simpan pengingat
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-md border border-border bg-surface-muted/60 p-4">
      <span>
        <span className="block text-sm font-semibold text-text-primary">{label}</span>
        <span className="block text-xs text-text-secondary">{hint}</span>
      </span>
      <input
        checked={checked}
        className="h-5 w-5 shrink-0 accent-[var(--module-primary)]"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
    </label>
  );
}

function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-text-primary">
      <input
        checked={checked}
        className="h-4 w-4 accent-[var(--module-primary)]"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      {label}
    </label>
  );
}
