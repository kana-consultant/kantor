import { useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { FileText, ImageIcon, Paperclip, Upload } from "lucide-react";

import { Pill } from "@/components/payslips/payslip-display";
import { formHintClassName, formLabelClassName } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { formatIDR } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { getProtectedFileName, openProtectedFile } from "@/services/files";
import { toast } from "@/stores/toast-store";
import type { Debt, DebtInstallmentMethod, DebtInstallmentStatus, DebtKind, DebtStatus } from "@/types/debts";

type Tone = "neutral" | "info" | "success" | "warning" | "error" | "muted";

const statusMeta: Record<DebtStatus, { label: string; tone: Tone }> = {
  submitted: { label: "Menunggu persetujuan", tone: "warning" },
  approved: { label: "Disetujui, belum cair", tone: "info" },
  active: { label: "Berjalan", tone: "info" },
  paid_off: { label: "Lunas", tone: "success" },
  rejected: { label: "Ditolak", tone: "error" },
  cancelled: { label: "Dibatalkan", tone: "muted" },
};

export const debtStatusValues = ["submitted", "approved", "active", "paid_off", "rejected", "cancelled"] as const;

export const debtStatusLabels = Object.fromEntries(
  Object.entries(statusMeta).map(([status, meta]) => [status, meta.label]),
) as Record<DebtStatus, string>;

export const debtKindLabels: Record<DebtKind, string> = {
  employee: "Kasbon karyawan",
  external: "Utang kantor",
};

export const installmentMethodLabels: Record<DebtInstallmentMethod, string> = {
  transfer: "Transfer",
  payroll: "Potong gaji",
  cash: "Tunai",
  other: "Lainnya",
};

export const acceptedProofTypes = "image/*,application/pdf";

const installmentStatusMeta: Record<Exclude<DebtInstallmentStatus, "confirmed">, { label: string; tone: Tone }> = {
  pending: { label: "Menunggu verifikasi", tone: "warning" },
  rejected: { label: "Ditolak", tone: "error" },
};

/** Only the exceptions get a pill; a confirmed installment is the normal case. */
export function InstallmentStatusPill({ status }: { status: DebtInstallmentStatus }) {
  if (status === "confirmed") {
    return null;
  }
  const meta = installmentStatusMeta[status];
  return <Pill tone={meta.tone}>{meta.label}</Pill>;
}

export function DebtStatusPill({ status }: { status: DebtStatus }) {
  const meta = statusMeta[status];
  return <Pill tone={meta.tone}>{meta.label}</Pill>;
}

/** Who owes: the employee for a kasbon, the lender for a company debt. */
export function debtPartyName(debt: Pick<Debt, "kind" | "employee_name" | "counterparty_name">) {
  return debt.kind === "employee" ? debt.employee_name : debt.counterparty_name;
}

/** Monthly amount of the plan, rounded up so the last month is the smallest. */
export function plannedInstallmentAmount(debt: Pick<Debt, "principal_amount" | "planned_installments">) {
  if (!debt.planned_installments) {
    return null;
  }
  return Math.ceil(debt.principal_amount / debt.planned_installments);
}

export function DebtProgress({ debt, compact = false }: { debt: Pick<Debt, "principal_amount" | "paid_amount" | "outstanding_amount">; compact?: boolean }) {
  const ratio = debt.principal_amount > 0 ? Math.min(1, debt.paid_amount / debt.principal_amount) : 0;
  const percent = Math.round(ratio * 100);
  return (
    <div className={cn("w-full", compact ? "min-w-[140px] space-y-1" : "space-y-2")}>
      <div
        aria-label={`Terbayar ${percent}%`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent}
        className={cn("overflow-hidden rounded-full bg-surface-muted", compact ? "h-1.5" : "h-2.5")}
        role="progressbar"
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none", ratio >= 1 ? "bg-success" : "bg-hr")}
          style={{ width: `${percent}%` }}
        />
      </div>
      {compact ? (
        <p className="text-[12px] text-text-secondary">
          Sisa <span className="font-semibold text-text-primary">{formatIDR(debt.outstanding_amount)}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Proof files of a kasbon (or of one installment), opened through the protected file route. */
export function ProofList({
  debtId,
  files,
  emptyLabel = "Belum ada bukti.",
}: {
  debtId: string;
  files: string[];
  emptyLabel?: string;
}) {
  if (files.length === 0) {
    return <p className="text-[13px] text-text-tertiary">{emptyLabel}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {files.map((path) => {
        const name = getProtectedFileName(path);
        const isPDF = name.toLowerCase().endsWith(".pdf");
        const Icon = isPDF ? FileText : ImageIcon;
        return (
          <li key={path}>
            <button
              className="inline-flex max-w-[260px] items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-medium text-text-primary transition-colors hover:border-hr/40 hover:bg-hr-light/40 focus-visible:outline-none focus-visible:shadow-focus"
              onClick={() =>
                void openProtectedFile("debts", debtId, name).catch(() => toast.error("Bukti tidak bisa dibuka", name))
              }
              title={name}
              type="button"
            >
              <Icon className="h-4 w-4 shrink-0 text-hr" />
              <span className="truncate">{readableFileName(name)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Stored names start with a timestamp ("1796…-bukti.pdf"); show the original part. */
function readableFileName(name: string) {
  return name.replace(/^\d{10,}-/, "");
}

/** A button that opens the file picker and hands the chosen files over. */
export function ProofUploadButton({
  onFiles,
  isUploading,
  label = "Unggah bukti",
  size = "sm",
}: {
  onFiles: (files: File[]) => void;
  isUploading?: boolean;
  label?: string;
  size?: "sm" | "default";
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        accept={acceptedProofTypes}
        className="sr-only"
        multiple
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) {
            onFiles(files);
          }
        }}
        ref={inputRef}
        tabIndex={-1}
        type="file"
      />
      <Button disabled={isUploading} onClick={() => inputRef.current?.click()} size={size} type="button" variant="outline">
        <Upload className="h-4 w-4" />
        {isUploading ? "Mengunggah..." : label}
      </Button>
    </>
  );
}

/** File picker inside a form: lists the chosen files before they are uploaded. */
export function ProofPicker({ files, onChange, hint }: { files: File[]; onChange: (files: File[]) => void; hint?: string }) {
  const [inputKey, setInputKey] = useState(0);
  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border bg-surface-muted/50 px-4 py-3 text-[13px] text-text-secondary transition-colors hover:border-hr/50 hover:bg-hr-light/30 focus-within:shadow-focus">
        <Paperclip className="h-4 w-4 shrink-0 text-hr" />
        <span>
          <span className="font-semibold text-text-primary">Pilih file</span> (gambar atau PDF, maks. 10 MB, 5 file)
          {hint ? <span className="block text-[12px] text-text-tertiary">{hint}</span> : null}
        </span>
        <input
          accept={acceptedProofTypes}
          className="sr-only"
          key={inputKey}
          multiple
          onChange={(event) => {
            onChange([...files, ...Array.from(event.target.files ?? [])].slice(0, 5));
            setInputKey((value) => value + 1);
          }}
          type="file"
        />
      </label>
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {files.map((file, index) => (
            <li
              className="inline-flex items-center gap-2 rounded-lg bg-surface-muted px-2.5 py-1 text-[12px] text-text-primary"
              key={`${file.name}-${index}`}
            >
              <span className="max-w-[200px] truncate">{file.name}</span>
              <button
                aria-label={`Hapus ${file.name}`}
                className="text-text-tertiary hover:text-error"
                onClick={() => onChange(files.filter((_, position) => position !== index))}
                type="button"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Label + control + optional hint, as in the other HRIS dialogs. */
export function DebtField({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className={cn("block", formLabelClassName)} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint ? <p className={formHintClassName}>{hint}</p> : null}
    </div>
  );
}
