import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { DebtField, installmentMethodLabels, plannedInstallmentAmount, ProofPicker } from "@/components/debts/debt-display";
import { FormModal } from "@/components/shared/form-modal";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatIDR } from "@/lib/currency";
import { formatDateInputValue } from "@/lib/date";
import {
  debtsKeys,
  disburseDebt,
  recordDebtInstallment,
  reviewDebt,
  uploadDebtAttachments,
  uploadDebtInstallmentAttachments,
} from "@/services/hris-debts";
import { toast } from "@/stores/toast-store";
import type { DebtDetail, DebtInstallmentMethod } from "@/types/debts";

type DialogProps = { debt: DebtDetail; isOpen: boolean; onClose: () => void };

/** Saves the debt result in the query cache and reports a failed proof upload. */
function useDebtResult() {
  const queryClient = useQueryClient();
  return async (saved: DebtDetail, uploadError: string | null, successTitle: string) => {
    queryClient.setQueryData(debtsKeys.detail(saved.id), saved);
    await queryClient.invalidateQueries({ queryKey: debtsKeys.all });
    if (uploadError) {
      toast.error("Tersimpan, tapi bukti gagal diunggah", `${uploadError}. Unggah ulang dari daftar bukti.`);
    } else {
      toast.success(successTitle, saved.title);
    }
  };
}

async function uploadAfter<T>(files: File[], upload: (files: File[]) => Promise<T>) {
  if (files.length === 0) {
    return { uploaded: null as T | null, uploadError: null as string | null };
  }
  try {
    return { uploaded: await upload(files), uploadError: null };
  } catch (error) {
    return { uploaded: null, uploadError: error instanceof Error ? error.message : "Bukti gagal diunggah" };
  }
}

export function ReviewDebtDialog({ debt, isOpen, onClose, decision }: DialogProps & { decision: "approved" | "rejected" }) {
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const report = useDebtResult();
  const approving = decision === "approved";

  useEffect(() => {
    if (isOpen) {
      setNotes("");
      setError(null);
    }
  }, [isOpen]);

  const mutation = useMutation({
    mutationFn: () => reviewDebt(debt.id, decision, notes.trim()),
    onSuccess: async (saved) => {
      await report(saved, null, approving ? "Kasbon disetujui" : "Kasbon ditolak");
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan keputusan"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!approving && !notes.trim()) {
      setError("Tulis alasan penolakan supaya karyawan tahu");
      return;
    }
    mutation.mutate();
  };

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={submit}
      size="md"
      submitLabel={approving ? "Setujui" : "Tolak"}
      subtitle={`${debt.employee_name} · ${formatIDR(debt.principal_amount)} · ${debt.title}`}
      title={approving ? "Setujui kasbon?" : "Tolak kasbon?"}
    >
      <DebtField htmlFor="debt-review-notes" label={approving ? "Catatan (opsional)" : "Alasan penolakan"}>
        <Textarea
          id="debt-review-notes"
          maxLength={2000}
          onChange={(event) => setNotes(event.target.value)}
          placeholder={approving ? "mis. dicairkan bersama gaji bulan ini" : "mis. melebihi batas kasbon"}
          rows={3}
          value={notes}
        />
      </DebtField>
      {approving ? (
        <p className="mt-3 text-[12px] text-text-tertiary">Setelah disetujui, catat pencairannya begitu dana ditransfer.</p>
      ) : null}
    </FormModal>
  );
}

export function DisburseDebtDialog({ debt, isOpen, onClose }: DialogProps) {
  const [date, setDate] = useState(formatDateInputValue());
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const report = useDebtResult();

  useEffect(() => {
    if (isOpen) {
      setDate(formatDateInputValue());
      setNotes("");
      setFiles([]);
      setError(null);
    }
  }, [isOpen]);

  const mutation = useMutation({
    mutationFn: async () => {
      const saved = await disburseDebt(debt.id, date, notes.trim());
      const { uploaded, uploadError } = await uploadAfter(files, (chosen) => uploadDebtAttachments(debt.id, chosen));
      return { saved: uploaded ?? saved, uploadError };
    },
    onSuccess: async ({ saved, uploadError }) => {
      await report(saved, uploadError, "Pencairan dicatat");
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal mencatat pencairan"),
  });

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (!date) {
          setError("Isi tanggal transfer");
          return;
        }
        mutation.mutate();
      }}
      size="md"
      submitLabel="Catat pencairan"
      subtitle={`${formatIDR(debt.principal_amount)} ke ${debt.employee_name}. Setelah ini cicilan bisa dicatat.`}
      title="Catat pencairan kasbon"
    >
      <div className="space-y-4">
        <DebtField htmlFor="debt-disburse-date" label="Tanggal transfer">
          <Input id="debt-disburse-date" max={formatDateInputValue()} onChange={(event) => setDate(event.target.value)} type="date" value={date} />
        </DebtField>
        <DebtField htmlFor="debt-disburse-notes" label="Catatan (opsional)">
          <Input
            id="debt-disburse-notes"
            maxLength={2000}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="mis. transfer BCA ke rekening gaji"
            value={notes}
          />
        </DebtField>
        <DebtField label="Bukti transfer">
          <ProofPicker files={files} onChange={setFiles} />
        </DebtField>
      </div>
    </FormModal>
  );
}

export function InstallmentDialog({ debt, isOpen, onClose }: DialogProps) {
  const suggested = Math.min(plannedInstallmentAmount(debt) ?? debt.outstanding_amount, debt.outstanding_amount);
  const [date, setDate] = useState(formatDateInputValue());
  const [amount, setAmount] = useState(suggested);
  const [method, setMethod] = useState<DebtInstallmentMethod>(debt.kind === "employee" ? "payroll" : "transfer");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const report = useDebtResult();

  useEffect(() => {
    if (isOpen) {
      setDate(formatDateInputValue());
      setAmount(suggested);
      setMethod(debt.kind === "employee" ? "payroll" : "transfer");
      setNotes("");
      setFiles([]);
      setError(null);
    }
  }, [isOpen, suggested, debt.kind]);

  const mutation = useMutation({
    mutationFn: async () => {
      const saved = await recordDebtInstallment(debt.id, { paid_on: date, amount, method, notes: notes.trim() });
      const { uploaded, uploadError } = await uploadAfter(files, (chosen) =>
        uploadDebtInstallmentAttachments(debt.id, saved.installment_id, chosen),
      );
      return { saved: uploaded ?? saved, uploadError };
    },
    onSuccess: async ({ saved, uploadError }) => {
      await report(saved, uploadError, saved.status === "paid_off" ? "Cicilan dicatat — lunas" : "Cicilan dicatat");
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal mencatat cicilan"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!date) {
      setError("Isi tanggal bayar");
      return;
    }
    if (amount < 1) {
      setError("Isi nominal cicilan");
      return;
    }
    if (amount > debt.outstanding_amount) {
      setError(`Nominal melebihi sisa utang (${formatIDR(debt.outstanding_amount)})`);
      return;
    }
    mutation.mutate();
  };

  const remaining = Math.max(0, debt.outstanding_amount - amount);
  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={submit}
      size="md"
      submitLabel="Catat cicilan"
      subtitle={`Sisa sekarang ${formatIDR(debt.outstanding_amount)} dari ${formatIDR(debt.principal_amount)}`}
      title="Catat cicilan"
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <DebtField htmlFor="debt-installment-date" label="Tanggal bayar">
            <Input
              id="debt-installment-date"
              max={formatDateInputValue()}
              min={debt.disbursed_on ?? undefined}
              onChange={(event) => setDate(event.target.value)}
              type="date"
              value={date}
            />
          </DebtField>
          <DebtField htmlFor="debt-installment-method" label="Cara bayar">
            <Select
              id="debt-installment-method"
              onValueChange={(value) => setMethod(value as DebtInstallmentMethod)}
              options={(Object.keys(installmentMethodLabels) as DebtInstallmentMethod[]).map((value) => ({
                value,
                label: installmentMethodLabels[value],
              }))}
              value={method}
            />
          </DebtField>
        </div>
        <DebtField
          hint={remaining === 0 ? "Cicilan ini melunasi utang." : `Sisa setelah ini ${formatIDR(remaining)}`}
          htmlFor="debt-installment-amount"
          label="Nominal"
        >
          <CurrencyInput id="debt-installment-amount" onValueChange={setAmount} value={amount} variant="field" />
        </DebtField>
        <DebtField htmlFor="debt-installment-notes" label="Catatan (opsional)">
          <Input
            id="debt-installment-notes"
            maxLength={2000}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={method === "payroll" ? "mis. potong gaji Desember 2026" : "mis. transfer dari rekening pribadi"}
            value={notes}
          />
        </DebtField>
        <DebtField label="Bukti cicilan">
          <ProofPicker files={files} onChange={setFiles} />
        </DebtField>
      </div>
    </FormModal>
  );
}
