import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { DebtField, plannedInstallmentAmount, ProofPicker } from "@/components/debts/debt-display";
import { FormModal } from "@/components/shared/form-modal";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatIDR } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { createDebt, debtsKeys, updateDebt, uploadDebtAttachments } from "@/services/hris-debts";
import { employeesKeys, listEmployees } from "@/services/hris-employees";
import { toast } from "@/stores/toast-store";
import type { DebtDetail, DebtFormValues, DebtKind } from "@/types/debts";

const employeeFilters = { page: 1, perPage: 100, search: "", department: "", status: "" };

function emptyValues(kind: DebtKind): DebtFormValues {
  return {
    kind,
    employee_id: "",
    counterparty_name: "",
    counterparty_contact: "",
    title: "",
    principal_amount: 0,
    planned_installments: null,
    due_date: null,
    received_on: null,
    notes: "",
  };
}

function valuesOf(debt: DebtDetail): DebtFormValues {
  return {
    kind: debt.kind,
    employee_id: debt.employee_id ?? "",
    counterparty_name: debt.counterparty_name,
    counterparty_contact: debt.counterparty_contact,
    title: debt.title,
    principal_amount: debt.principal_amount,
    planned_installments: debt.planned_installments,
    due_date: debt.due_date,
    received_on: debt.disbursed_on,
    notes: debt.notes,
  };
}

/**
 * Create or edit a kasbon. HR (canManage) picks the borrower or records a
 * company debt; everyone else files a kasbon for themselves.
 */
export function DebtFormDialog({
  isOpen,
  onClose,
  onSaved,
  canManage,
  debt,
  defaultKind = "employee",
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (debt: DebtDetail) => void;
  canManage: boolean;
  debt?: DebtDetail | null;
  defaultKind?: DebtKind;
}) {
  const queryClient = useQueryClient();
  const editing = Boolean(debt);
  const [values, setValues] = useState<DebtFormValues>(() => (debt ? valuesOf(debt) : emptyValues(defaultKind)));
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValues(debt ? valuesOf(debt) : emptyValues(defaultKind));
      setFiles([]);
      setError(null);
    }
  }, [isOpen, debt, defaultKind]);

  const isExternal = values.kind === "external";
  const pickEmployee = canManage && !editing && !isExternal;
  const employeesQuery = useQuery({
    queryKey: employeesKeys.list(employeeFilters),
    queryFn: () => listEmployees(employeeFilters),
    enabled: isOpen && pickEmployee,
  });

  const set = <K extends keyof DebtFormValues>(key: K, value: DebtFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const mutation = useMutation({
    mutationFn: async () => {
      const saved = debt ? await updateDebt(debt.id, values) : await createDebt(values);
      if (files.length === 0) {
        return { saved, uploadError: null as string | null };
      }
      try {
        return { saved: await uploadDebtAttachments(saved.id, files), uploadError: null };
      } catch (uploadError) {
        return { saved, uploadError: uploadError instanceof Error ? uploadError.message : "Bukti gagal diunggah" };
      }
    },
    onSuccess: async ({ saved, uploadError }) => {
      await queryClient.invalidateQueries({ queryKey: debtsKeys.all });
      if (uploadError) {
        toast.error("Tersimpan, tapi bukti gagal diunggah", `${uploadError}. Unggah ulang dari halaman detail.`);
      } else {
        toast.success(editing ? "Perubahan disimpan" : isExternal ? "Utang kantor dicatat" : canManage ? "Kasbon dicatat" : "Kasbon diajukan", saved.title);
      }
      onClose();
      onSaved?.(saved);
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan kasbon"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pickEmployee && !values.employee_id) {
      setError("Pilih karyawan yang meminjam");
      return;
    }
    if (isExternal && !values.counterparty_name?.trim()) {
      setError("Nama pemberi pinjaman wajib diisi");
      return;
    }
    if (isExternal && !values.received_on) {
      setError("Tanggal dana diterima wajib diisi");
      return;
    }
    if (values.title.trim().length < 2) {
      setError("Isi keperluan kasbon");
      return;
    }
    if (values.principal_amount < 1) {
      setError("Nominal pinjaman wajib diisi");
      return;
    }
    mutation.mutate();
  };

  const perMonth = plannedInstallmentAmount(values);
  const title = editing ? "Ubah kasbon" : isExternal ? "Catat utang kantor" : canManage ? "Kasbon baru" : "Ajukan kasbon";
  const subtitle = isExternal
    ? "Pinjaman yang diterima kantor dari pihak luar. Cicilan dicatat setelahnya."
    : canManage
      ? "Pengajuan ini tetap perlu disetujui, lalu dicatat pencairannya."
      : "HR akan meninjau pengajuanmu. Setelah disetujui dan dana ditransfer, cicilanmu tercatat di sini.";

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      submitLabel={editing ? "Simpan" : canManage || isExternal ? "Catat" : "Ajukan"}
      subtitle={subtitle}
      title={title}
    >
      <div className="space-y-5">
        {canManage && !editing ? (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1" role="radiogroup" aria-label="Jenis">
            {(
              [
                ["employee", "Kasbon karyawan", "Karyawan berutang ke kantor"],
                ["external", "Utang kantor", "Kantor berutang ke pihak luar"],
              ] as const
            ).map(([kind, label, hint]) => (
              <button
                aria-checked={values.kind === kind}
                className={cn(
                  "rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:shadow-focus",
                  values.kind === kind ? "bg-surface text-text-primary shadow-xs" : "text-text-secondary hover:text-text-primary",
                )}
                key={kind}
                onClick={() => setValues((current) => ({ ...emptyValues(kind), title: current.title, principal_amount: current.principal_amount, notes: current.notes }))}
                role="radio"
                type="button"
              >
                <span className="block text-[13px] font-semibold">{label}</span>
                <span className="block text-[12px] text-text-tertiary">{hint}</span>
              </button>
            ))}
          </div>
        ) : null}

        {pickEmployee ? (
          <DebtField htmlFor="debt-employee" label="Karyawan">
            <Select
              id="debt-employee"
              onValueChange={(value) => set("employee_id", value)}
              options={(employeesQuery.data?.items ?? []).map((employee) => ({
                value: employee.id,
                label: employee.full_name,
                description: [employee.position, employee.department].filter(Boolean).join(" · ") || undefined,
              }))}
              placeholder={employeesQuery.isLoading ? "Memuat karyawan..." : "Pilih karyawan"}
              value={values.employee_id ?? ""}
            />
          </DebtField>
        ) : null}

        {isExternal ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <DebtField htmlFor="debt-counterparty" label="Pemberi pinjaman">
              <Input
                id="debt-counterparty"
                maxLength={200}
                onChange={(event) => set("counterparty_name", event.target.value)}
                placeholder="mis. PT Mitra Modal, Bank BCA"
                value={values.counterparty_name ?? ""}
              />
            </DebtField>
            <DebtField htmlFor="debt-contact" label="Kontak (opsional)">
              <Input
                id="debt-contact"
                maxLength={200}
                onChange={(event) => set("counterparty_contact", event.target.value)}
                placeholder="Nomor HP atau email"
                value={values.counterparty_contact ?? ""}
              />
            </DebtField>
          </div>
        ) : null}

        <DebtField htmlFor="debt-title" label="Keperluan">
          <Input
            id="debt-title"
            maxLength={200}
            onChange={(event) => set("title", event.target.value)}
            placeholder={isExternal ? "mis. Modal kerja proyek Q1" : "mis. Biaya rumah sakit"}
            value={values.title}
          />
        </DebtField>

        <div className="grid gap-4 sm:grid-cols-2">
          <DebtField htmlFor="debt-amount" label="Nominal pinjaman">
            <CurrencyInput
              id="debt-amount"
              onValueChange={(value) => set("principal_amount", value)}
              value={values.principal_amount}
              variant="field"
            />
          </DebtField>
          <DebtField
            hint={perMonth ? `≈ ${formatIDR(perMonth)} per cicilan` : "Kosongkan kalau belum ditentukan"}
            htmlFor="debt-plan"
            label="Rencana cicilan (kali)"
          >
            <Input
              id="debt-plan"
              inputMode="numeric"
              max={120}
              min={1}
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                set("planned_installments", Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 120) : null);
              }}
              placeholder="mis. 3"
              type="number"
              value={values.planned_installments ?? ""}
            />
          </DebtField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {isExternal ? (
            <DebtField htmlFor="debt-received" label="Tanggal dana diterima">
              <Input
                id="debt-received"
                onChange={(event) => set("received_on", event.target.value || null)}
                type="date"
                value={values.received_on ?? ""}
              />
            </DebtField>
          ) : null}
          <DebtField htmlFor="debt-due" label="Target lunas (opsional)">
            <Input id="debt-due" onChange={(event) => set("due_date", event.target.value || null)} type="date" value={values.due_date ?? ""} />
          </DebtField>
        </div>

        <DebtField htmlFor="debt-notes" label="Catatan (opsional)">
          <Textarea
            id="debt-notes"
            maxLength={2000}
            onChange={(event) => set("notes", event.target.value)}
            placeholder={isExternal ? "Bunga, jaminan, atau kesepakatan lain" : "Penjelasan singkat untuk HR"}
            rows={3}
            value={values.notes}
          />
        </DebtField>

        {!editing ? (
          <DebtField label={isExternal ? "Bukti dana diterima (opsional)" : "Bukti pendukung (opsional)"}>
            <ProofPicker
              files={files}
              hint={isExternal ? "mis. mutasi rekening atau perjanjian pinjaman" : "mis. surat dokter atau tagihan"}
              onChange={setFiles}
            />
          </DebtField>
        ) : null}
      </div>
    </FormModal>
  );
}
