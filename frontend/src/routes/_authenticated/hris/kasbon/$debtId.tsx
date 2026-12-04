import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Ban, Check, HandCoins, Pencil, Plus, Send, Trash2, Undo2, X } from "lucide-react";

import { formatShortDate } from "@/components/contracts/contract-display";
import { DisburseDebtDialog, InstallmentDialog, ReviewDebtDialog, ReviewInstallmentDialog } from "@/components/debts/debt-action-dialogs";
import {
  DebtProgress,
  DebtStatusPill,
  debtKindLabels,
  InstallmentStatusPill,
  installmentMethodLabels,
  plannedInstallmentAmount,
  ProofList,
  ProofUploadButton,
} from "@/components/debts/debt-display";
import { DebtFormDialog } from "@/components/debts/debt-form-dialog";
import { formatDateTime } from "@/components/payslips/payslip-display";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useRBAC } from "@/hooks/use-rbac";
import { formatIDR } from "@/lib/currency";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import {
  cancelDebt,
  debtsKeys,
  deleteDebt,
  deleteDebtInstallment,
  getDebt,
  uploadDebtAttachments,
  uploadDebtInstallmentAttachments,
} from "@/services/hris-debts";
import { toast } from "@/stores/toast-store";
import type { DebtDetail, DebtInstallmentView } from "@/types/debts";

export const Route = createFileRoute("/_authenticated/hris/kasbon/$debtId")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisDebtView);
  },
  component: KasbonDetailPage,
});

type Dialog = "edit" | "approve" | "reject" | "disburse" | "installment" | "repayment" | "cancel" | "delete" | null;

function KasbonDetailPage() {
  const { debtId } = Route.useParams();
  const query = useQuery({ queryKey: debtsKeys.detail(debtId), queryFn: () => getDebt(debtId) });

  if (query.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (query.error || !query.data) {
    return (
      <Card className="space-y-3 p-8">
        <p className="text-[15px] font-semibold text-text-primary">Kasbon tidak ditemukan</p>
        <p className="text-sm text-text-secondary">
          {query.error instanceof Error ? query.error.message : "Data ini mungkin sudah dihapus atau bukan milikmu."}
        </p>
        <BackLink />
      </Card>
    );
  }
  return <KasbonDetail debt={query.data} />;
}

function BackLink() {
  return (
    <Link className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-hr hover:underline" to="/hris/kasbon">
      <ArrowLeft className="h-4 w-4" />
      Kembali ke Kasbon
    </Link>
  );
}

function KasbonDetail({ debt }: { debt: DebtDetail }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useRBAC();
  const [dialog, setDialog] = useState<Dialog>(null);
  const { actions } = debt;
  const isEmployee = debt.kind === "employee";
  const running = debt.status === "active" || debt.status === "paid_off";

  const store = (saved: DebtDetail) => {
    queryClient.setQueryData(debtsKeys.detail(saved.id), saved);
    return queryClient.invalidateQueries({ queryKey: debtsKeys.all });
  };
  const fail = (title: string) => (error: unknown) => toast.error(title, error instanceof Error ? error.message : undefined);

  const cancelMutation = useMutation({
    mutationFn: () => cancelDebt(debt.id),
    onSuccess: async (saved) => {
      await store(saved);
      toast.success("Kasbon dibatalkan", saved.title);
      setDialog(null);
    },
    onError: fail("Gagal membatalkan"),
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteDebt(debt.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: debtsKeys.all });
      toast.success("Kasbon dihapus", debt.title);
      void navigate({ to: "/hris/kasbon" });
    },
    onError: fail("Gagal menghapus"),
  });
  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadDebtAttachments(debt.id, files),
    onSuccess: async (saved) => {
      await store(saved);
      toast.success("Bukti diunggah");
    },
    onError: fail("Bukti gagal diunggah"),
  });

  const perMonth = plannedInstallmentAmount(debt);
  const partyLabel = isEmployee ? "Peminjam" : "Pemberi pinjaman";

  return (
    <div className="space-y-6">
      <BackLink />

      <Card className="p-6 sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-hr">{debtKindLabels[debt.kind]}</span>
              <DebtStatusPill status={debt.status} />
            </div>
            <h3 className="text-[26px] font-[700] leading-tight text-text-primary [text-wrap:balance]">{debt.title}</h3>
            <p className="text-[14px] text-text-secondary">
              {partyLabel}: <span className="font-semibold text-text-primary">{isEmployee ? debt.employee_name : debt.counterparty_name}</span>
              {!isEmployee && debt.counterparty_contact ? ` · ${debt.counterparty_contact}` : null}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            {actions.review ? (
              <>
                <Button onClick={() => setDialog("reject")} type="button" variant="outline">
                  <X className="h-4 w-4" />
                  Tolak
                </Button>
                <Button onClick={() => setDialog("approve")} type="button" variant="hr">
                  <Check className="h-4 w-4" />
                  Setujui
                </Button>
              </>
            ) : null}
            {actions.disburse ? (
              <Button onClick={() => setDialog("disburse")} type="button" variant="hr">
                <HandCoins className="h-4 w-4" />
                Catat pencairan
              </Button>
            ) : null}
            {actions.record_installment ? (
              <Button onClick={() => setDialog("installment")} type="button" variant="hr">
                <Plus className="h-4 w-4" />
                Catat cicilan
              </Button>
            ) : null}
            {actions.submit_repayment && !actions.record_installment ? (
              <Button onClick={() => setDialog("repayment")} type="button" variant="hr">
                <Send className="h-4 w-4" />
                Kirim bukti cicilan
              </Button>
            ) : null}
            {actions.edit ? (
              <Button onClick={() => setDialog("edit")} type="button" variant="outline">
                <Pencil className="h-4 w-4" />
                Ubah
              </Button>
            ) : null}
            {actions.cancel ? (
              <Button onClick={() => setDialog("cancel")} type="button" variant="ghost">
                <Ban className="h-4 w-4" />
                Batalkan
              </Button>
            ) : null}
            {actions.delete ? (
              <Button aria-label="Hapus kasbon" onClick={() => setDialog("delete")} size="icon" type="button" variant="ghost">
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Amount label="Pinjaman" value={debt.principal_amount} />
              <Amount label="Terbayar" value={debt.paid_amount} />
              <Amount emphasis label="Sisa" value={running ? debt.outstanding_amount : debt.principal_amount} />
            </div>
            {running ? <DebtProgress debt={debt} /> : null}
            {debt.pending_amount > 0 ? (
              <p className="rounded-xl bg-warning-light px-4 py-2.5 text-[13px] text-text-primary">
                {formatIDR(debt.pending_amount)} dari {debt.pending_installment_count} bukti cicilan menunggu verifikasi HR, belum dihitung di sisa.
              </p>
            ) : null}
            <p className="text-[13px] text-text-secondary">
              {perMonth
                ? `Rencana ${debt.planned_installments}× cicilan, sekitar ${formatIDR(perMonth)} per cicilan.`
                : "Belum ada rencana jumlah cicilan."}
              {debt.due_date ? ` Target lunas ${formatShortDate(debt.due_date)}.` : null}
            </p>
            {debt.notes ? (
              <p className="whitespace-pre-line rounded-xl bg-surface-muted px-4 py-3 text-[13px] text-text-primary">{debt.notes}</p>
            ) : null}
          </div>

          <ol className="space-y-3">
            <Step
              done
              title={isEmployee ? "Diajukan" : "Dicatat"}
              detail={`${formatDateTime(debt.created_at)}${debt.requested_by_name ? ` oleh ${debt.requested_by_name}` : ""}`}
            />
            {isEmployee ? (
              <Step
                done={debt.reviewed_at !== null}
                title={debt.status === "rejected" ? "Ditolak" : "Disetujui"}
                tone={debt.status === "rejected" ? "error" : undefined}
                detail={
                  debt.reviewed_at
                    ? `${formatDateTime(debt.reviewed_at)}${debt.reviewed_by_name ? ` oleh ${debt.reviewed_by_name}` : ""}${debt.review_notes ? ` — “${debt.review_notes}”` : ""}`
                    : debt.status === "cancelled"
                      ? "Dibatalkan sebelum ditinjau"
                      : "Menunggu HR"
                }
              />
            ) : null}
            <Step
              done={debt.disbursed_on !== null}
              title={isEmployee ? "Dana dicairkan" : "Dana diterima"}
              detail={
                debt.disbursed_on
                  ? `${formatShortDate(debt.disbursed_on)}${debt.disbursement_notes ? ` — ${debt.disbursement_notes}` : ""}`
                  : debt.status === "approved"
                    ? "Menunggu transfer dari kantor"
                    : "Belum"
              }
            />
            <Step
              done={debt.status === "paid_off"}
              title="Lunas"
              tone={debt.status === "paid_off" ? "success" : undefined}
              detail={
                debt.status === "paid_off" && debt.paid_off_at
                  ? `${formatDateTime(debt.paid_off_at)} · ${debt.installment_count} cicilan`
                  : running
                    ? `${debt.installment_count} cicilan tercatat`
                    : "Belum"
              }
            />
          </ol>
        </div>
      </Card>

      <Card className="space-y-4 p-6">
        <SectionHeader
          action={
            actions.add_attachments ? (
              <ProofUploadButton isUploading={uploadMutation.isPending} onFiles={(files) => uploadMutation.mutate(files)} />
            ) : null
          }
          subtitle={isEmployee ? "Bukti pendukung pengajuan dan bukti transfer pencairan." : "Perjanjian pinjaman atau bukti dana diterima."}
          title="Bukti"
        />
        <ProofList debtId={debt.id} files={debt.attachments} />
      </Card>

      <Card className="space-y-4 p-6">
        <SectionHeader
          subtitle={
            running
              ? actions.submit_repayment && !actions.record_installment
                ? "Sudah bayar? Kirim buktinya; cicilan dihitung setelah HR mengonfirmasi."
                : "Setiap pembayaran beserta buktinya."
              : "Cicilan bisa dicatat setelah dana dicairkan."
          }
          title="Riwayat cicilan"
        />
        {debt.installments.length === 0 ? (
          <p className="text-[13px] text-text-tertiary">Belum ada cicilan.</p>
        ) : (
          <ul className="divide-y divide-border">
            {debt.installments.map((installment, index) => (
              <InstallmentRow debt={debt} installment={installment} key={installment.id} number={index + 1} onChanged={store} />
            ))}
          </ul>
        )}
      </Card>

      <DebtFormDialog canManage={hasPermission(permissions.hrisDebtManage)} debt={debt} isOpen={dialog === "edit"} onClose={() => setDialog(null)} />
      {isEmployee ? (
        <>
          <ReviewDebtDialog debt={debt} decision="approved" isOpen={dialog === "approve"} onClose={() => setDialog(null)} />
          <ReviewDebtDialog debt={debt} decision="rejected" isOpen={dialog === "reject"} onClose={() => setDialog(null)} />
          <DisburseDebtDialog debt={debt} isOpen={dialog === "disburse"} onClose={() => setDialog(null)} />
        </>
      ) : null}
      <InstallmentDialog debt={debt} isOpen={dialog === "installment"} onClose={() => setDialog(null)} />
      <InstallmentDialog debt={debt} isOpen={dialog === "repayment"} mode="repayment" onClose={() => setDialog(null)} />
      <ConfirmDialog
        confirmLabel="Batalkan kasbon"
        description="Pengajuan ini akan ditutup dan tidak bisa diproses lagi. Ajukan baru kalau masih dibutuhkan."
        isLoading={cancelMutation.isPending}
        isOpen={dialog === "cancel"}
        onClose={() => setDialog(null)}
        onConfirm={() => cancelMutation.mutate()}
        title="Batalkan kasbon?"
        tone="warning"
      />
      <ConfirmDialog
        confirmLabel="Hapus"
        description={`"${debt.title}" dan buktinya akan dihapus permanen.`}
        isLoading={deleteMutation.isPending}
        isOpen={dialog === "delete"}
        onClose={() => setDialog(null)}
        onConfirm={() => deleteMutation.mutate()}
        title="Hapus kasbon?"
        tone="danger"
      />
    </div>
  );
}

function InstallmentRow({
  debt,
  installment,
  number,
  onChanged,
}: {
  debt: DebtDetail;
  installment: DebtInstallmentView;
  number: number;
  onChanged: (saved: DebtDetail) => Promise<unknown>;
}) {
  const debtId = debt.id;
  const { actions } = installment;
  const [confirming, setConfirming] = useState(false);
  const [review, setReview] = useState<"confirmed" | "rejected" | null>(null);
  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadDebtInstallmentAttachments(debtId, installment.id, files),
    onSuccess: async (saved) => {
      await onChanged(saved);
      toast.success("Bukti cicilan diunggah");
    },
    onError: (error) => toast.error("Bukti gagal diunggah", error instanceof Error ? error.message : undefined),
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteDebtInstallment(debtId, installment.id),
    onSuccess: async (saved) => {
      await onChanged(saved);
      toast.success(actions.withdraw ? "Bukti cicilan ditarik" : "Cicilan dihapus", `Sisa sekarang ${formatIDR(saved.outstanding_amount)}`);
      setConfirming(false);
    },
    onError: (error) => {
      setConfirming(false);
      toast.error("Gagal menghapus cicilan", error instanceof Error ? error.message : undefined);
    },
  });

  const rejected = installment.status === "rejected";
  const who =
    installment.status === "confirmed" && installment.submitted_by_name
      ? `Dikirim ${installment.submitted_by_name}, dikonfirmasi ${installment.reviewed_by_name || "HR"}`
      : installment.submitted_by_name
        ? `Dikirim ${installment.submitted_by_name}`
        : installment.recorded_by_name
          ? `Dicatat ${installment.recorded_by_name}`
          : "";

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 gap-3">
        <span
          className={
            rejected
              ? "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-muted text-[12px] font-semibold tabular-nums text-text-tertiary"
              : "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-hr-light text-[12px] font-semibold tabular-nums text-hr"
          }
        >
          {number}
        </span>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[14px] text-text-primary">
              <span className={rejected ? "font-semibold tabular-nums text-text-tertiary line-through" : "font-semibold tabular-nums"}>
                {formatIDR(installment.amount)}
              </span>
              <span className="text-text-secondary">
                {" "}
                · {installmentMethodLabels[installment.method]} · {formatShortDate(installment.paid_on)}
              </span>
            </p>
            <InstallmentStatusPill status={installment.status} />
          </div>
          {installment.notes ? <p className="text-[13px] text-text-secondary">{installment.notes}</p> : null}
          {rejected && installment.review_notes ? (
            <p className="text-[13px] text-error-strong">Alasan ditolak: {installment.review_notes}</p>
          ) : null}
          <ProofList debtId={debtId} emptyLabel="Tanpa bukti." files={installment.attachments} />
          {who ? <p className="text-[12px] text-text-tertiary">{who}</p> : null}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 pl-10 sm:pl-0">
        {actions.review ? (
          <>
            <Button onClick={() => setReview("rejected")} size="sm" type="button" variant="outline">
              <X className="h-4 w-4" />
              Tolak
            </Button>
            <Button onClick={() => setReview("confirmed")} size="sm" type="button" variant="hr">
              <Check className="h-4 w-4" />
              Konfirmasi
            </Button>
          </>
        ) : null}
        {actions.add_attachments && !rejected ? (
          <ProofUploadButton isUploading={uploadMutation.isPending} label="Bukti" onFiles={(files) => uploadMutation.mutate(files)} size="sm" />
        ) : null}
        {actions.withdraw && !actions.delete ? (
          <Button onClick={() => setConfirming(true)} size="sm" type="button" variant="ghost">
            <Undo2 className="h-4 w-4" />
            Tarik
          </Button>
        ) : null}
        {actions.delete ? (
          <Button aria-label={`Hapus cicilan ${number}`} onClick={() => setConfirming(true)} size="icon" type="button" variant="ghost">
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        confirmLabel={actions.withdraw && !actions.delete ? "Tarik bukti" : "Hapus cicilan"}
        description={
          actions.withdraw && !actions.delete
            ? `Bukti cicilan ${formatIDR(installment.amount)} batal dikirim ke HR. Kirim ulang kalau ada yang salah.`
            : `Cicilan ${formatIDR(installment.amount)} tanggal ${formatShortDate(installment.paid_on)} beserta buktinya akan dihapus. Pakai ini untuk membetulkan salah catat.`
        }
        isLoading={deleteMutation.isPending}
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => deleteMutation.mutate()}
        title={actions.withdraw && !actions.delete ? "Tarik bukti cicilan?" : "Hapus cicilan?"}
        tone="danger"
      />
      {actions.review ? (
        <>
          <ReviewInstallmentDialog debt={debt} decision="confirmed" installment={installment} isOpen={review === "confirmed"} onClose={() => setReview(null)} />
          <ReviewInstallmentDialog debt={debt} decision="rejected" installment={installment} isOpen={review === "rejected"} onClose={() => setReview(null)} />
        </>
      ) : null}
    </li>
  );
}

function Amount({ label, value, emphasis = false }: { label: string; value: number; emphasis?: boolean }) {
  return (
    <div className="rounded-xl bg-surface-muted px-3 py-3">
      <p className="text-[12px] text-text-secondary">{label}</p>
      <p className={emphasis ? "mt-1 text-[17px] font-[700] tabular-nums text-text-primary" : "mt-1 text-[15px] font-semibold tabular-nums text-text-primary"}>
        {formatIDR(value)}
      </p>
    </div>
  );
}

function Step({ title, detail, done, tone }: { title: string; detail: string; done: boolean; tone?: "success" | "error" }) {
  const dot = tone === "error" ? "bg-error" : tone === "success" ? "bg-success" : done ? "bg-hr" : "bg-border";
  return (
    <li className="flex gap-3">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <div className="min-w-0">
        <p className={done ? "text-[14px] font-semibold text-text-primary" : "text-[14px] font-semibold text-text-tertiary"}>{title}</p>
        <p className="text-[13px] text-text-secondary">{detail}</p>
      </div>
    </li>
  );
}

function SectionHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h4 className="text-[16px] font-semibold text-text-primary">{title}</h4>
        <p className="mt-0.5 text-[13px] text-text-secondary">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}
