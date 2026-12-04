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
  reviewDebtInstallment,
  submitDebtRepayment,
  uploadDebtAttachments,
  uploadDebtInstallmentAttachments,
} from "@/services/hris-debts";
import { toast } from "@/stores/toast-store";
import type { DebtDetail, DebtInstallment, DebtInstallmentMethod } from "@/types/debts";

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

/**
 * "record": HR records a confirmed installment. "repayment": the borrower
 * sends their own proof, which waits for HR; a receipt is required and the
 * amount is capped by what is not already waiting.
 */
export function InstallmentDialog({ debt, isOpen, onClose, mode = "record" }: DialogProps & { mode?: "record" | "repayment" }) {
  const repayment = mode === "repayment";
  const limit = repayment ? Math.max(0, debt.outstanding_amount - debt.pending_amount) : debt.outstanding_amount;
  const suggested = Math.min(plannedInstallmentAmount(debt) ?? limit, limit);
  const defaultMethod: DebtInstallmentMethod = repayment || debt.kind !== "employee" ? "transfer" : "payroll";
  const methods = (Object.keys(installmentMethodLabels) as DebtInstallmentMethod[]).filter((value) => !repayment || value !== "payroll");
  const [date, setDate] = useState(formatDateInputValue());
  const [amount, setAmount] = useState(suggested);
  const [method, setMethod] = useState<DebtInstallmentMethod>(defaultMethod);
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const report = useDebtResult();

  useEffect(() => {
    if (isOpen) {
      setDate(formatDateInputValue());
      setAmount(suggested);
      setMethod(defaultMethod);
      setNotes("");
      setFiles([]);
      setError(null);
    }
  }, [isOpen, suggested, defaultMethod]);

  const mutation = useMutation({
    mutationFn: async () => {
      const values = { paid_on: date, amount, method, notes: notes.trim() };
      const saved = repayment ? await submitDebtRepayment(debt.id, values) : await recordDebtInstallment(debt.id, values);
      const { uploaded, uploadError } = await uploadAfter(files, (chosen) =>
        uploadDebtInstallmentAttachments(debt.id, saved.installment_id, chosen),
      );
      return { saved: uploaded ?? saved, uploadError };
    },
    onSuccess: async ({ saved, uploadError }) => {
      const title = repayment ? "Bukti cicilan dikirim, menunggu verifikasi HR" : saved.status === "paid_off" ? "Cicilan dicatat — lunas" : "Cicilan dicatat";
      await report(saved, uploadError, title);
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan cicilan"),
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
    if (amount > limit) {
      setError(
        repayment && debt.pending_amount > 0
          ? `Nominal melebihi sisa yang belum dikirim buktinya (${formatIDR(limit)})`
          : `Nominal melebihi sisa utang (${formatIDR(limit)})`,
      );
      return;
    }
    if (repayment && files.length === 0) {
      setError("Lampirkan bukti transfer atau kuitansi supaya HR bisa memeriksa");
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
      submitLabel={repayment ? "Kirim bukti" : "Catat cicilan"}
      subtitle={
        repayment
          ? `Sisa utangmu ${formatIDR(debt.outstanding_amount)}. Cicilan ini dihitung setelah HR mengonfirmasi buktinya.`
          : `Sisa sekarang ${formatIDR(debt.outstanding_amount)} dari ${formatIDR(debt.principal_amount)}`
      }
      title={repayment ? "Kirim bukti cicilan" : "Catat cicilan"}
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
              options={methods.map((value) => ({ value, label: installmentMethodLabels[value] }))}
              value={method}
            />
          </DebtField>
        </div>
        <DebtField
          hint={
            repayment
              ? debt.pending_amount > 0
                ? `${formatIDR(debt.pending_amount)} lain masih menunggu verifikasi.`
                : undefined
              : remaining === 0
                ? "Cicilan ini melunasi utang."
                : `Sisa setelah ini ${formatIDR(remaining)}`
          }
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
        <DebtField label={repayment ? "Bukti transfer atau kuitansi" : "Bukti cicilan"}>
          <ProofPicker files={files} onChange={setFiles} />
        </DebtField>
      </div>
    </FormModal>
  );
}

/** HR confirms (the amount then counts) or rejects an employee's repayment proof. */
export function ReviewInstallmentDialog({
  debt,
  installment,
  decision,
  isOpen,
  onClose,
}: DialogProps & { installment: DebtInstallment; decision: "confirmed" | "rejected" }) {
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const report = useDebtResult();
  const confirming = decision === "confirmed";

  useEffect(() => {
    if (isOpen) {
      setNotes("");
      setError(null);
    }
  }, [isOpen]);

  const mutation = useMutation({
    mutationFn: () => reviewDebtInstallment(debt.id, installment.id, decision, notes.trim()),
    onSuccess: async (saved) => {
      await report(saved, null, confirming ? (saved.status === "paid_off" ? "Cicilan dikonfirmasi — lunas" : "Cicilan dikonfirmasi") : "Bukti cicilan ditolak");
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan keputusan"),
  });

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirming && !notes.trim()) {
          setError("Tulis alasan penolakan supaya karyawan tahu");
          return;
        }
        mutation.mutate();
      }}
      size="md"
      submitLabel={confirming ? "Konfirmasi" : "Tolak"}
      subtitle={`${formatIDR(installment.amount)} · ${installmentMethodLabels[installment.method]} · dikirim ${installment.submitted_by_name || debt.employee_name}`}
      title={confirming ? "Konfirmasi bukti cicilan?" : "Tolak bukti cicilan?"}
    >
      {confirming ? (
        <p className="mb-3 text-[13px] text-text-secondary">
          Pastikan dana sudah masuk ke rekening kantor. Setelah dikonfirmasi, sisa utang menjadi{" "}
          <span className="font-semibold text-text-primary">{formatIDR(Math.max(0, debt.outstanding_amount - installment.amount))}</span>.
        </p>
      ) : null}
      <DebtField htmlFor="debt-installment-review-notes" label={confirming ? "Catatan (opsional)" : "Alasan penolakan"}>
        <Textarea
          id="debt-installment-review-notes"
          maxLength={2000}
          onChange={(event) => setNotes(event.target.value)}
          placeholder={confirming ? "mis. sudah masuk 6 Des" : "mis. nominal di bukti tidak sama dengan mutasi rekening"}
          rows={3}
          value={notes}
        />
      </DebtField>
    </FormModal>
  );
}
