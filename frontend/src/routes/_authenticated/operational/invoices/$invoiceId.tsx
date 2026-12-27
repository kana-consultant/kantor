import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowLeft, Ban, Download, HandCoins, Info, Mail, Pencil, Stamp, Trash2, TriangleAlert } from "lucide-react";

import { currencySymbols, dueText, InvoiceStateBadge, paymentMethodLabels } from "@/components/invoices/invoice-display";
import { InvoiceFormDialog } from "@/components/invoices/invoice-form-dialog";
import { DeliveryStatusPill, formatDateTime } from "@/components/payslips/payslip-display";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { backLinkClass, DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { formHintClassName, formLabelClassName, RequiredMark } from "@/components/shared/form-field";
import { FormModal } from "@/components/shared/form-modal";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useRBAC } from "@/hooks/use-rbac";
import { formatMoney } from "@/lib/currency";
import { formatCalendarDate, formatDateInputValue } from "@/lib/date";
import { triggerDownload } from "@/lib/download";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import {
  addInvoicePayment,
  cancelInvoice,
  deleteInvoice,
  deleteInvoicePayment,
  downloadInvoicePDF,
  getInvoice,
  invoiceKeys,
  issueInvoice,
  sendInvoice,
} from "@/services/invoices";
import { toast } from "@/stores/toast-store";
import type { InvoiceDetail, InvoicePayment, InvoicePaymentMethod } from "@/types/invoice";

export const Route = createFileRoute("/_authenticated/operational/invoices/$invoiceId")({
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalInvoiceView);
  },
  component: InvoicePage,
});

type Confirm = { kind: "issue" | "cancel" | "delete" } | { kind: "payment"; payment: InvoicePayment };

function InvoicePage() {
  const { invoiceId } = Route.useParams();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const canManage = hasPermission(permissions.operationalInvoiceManage);
  const canSend = hasPermission(permissions.operationalInvoiceSend);
  const [editOpen, setEditOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const invoiceQuery = useQuery({ queryKey: invoiceKeys.detail(invoiceId), queryFn: () => getInvoice(invoiceId) });
  const invoice = invoiceQuery.data;

  const apply = (next: InvoiceDetail) => {
    void queryClient.invalidateQueries({ queryKey: invoiceKeys.all, refetchType: "none" });
    queryClient.setQueryData(invoiceKeys.detail(invoiceId), next);
  };

  const actionMutation = useMutation({
    mutationFn: async (action: Confirm): Promise<InvoiceDetail | null> => {
      switch (action.kind) {
        case "issue":
          return issueInvoice(invoiceId);
        case "cancel":
          return cancelInvoice(invoiceId);
        case "payment":
          return deleteInvoicePayment(invoiceId, action.payment.id);
        case "delete":
          await deleteInvoice(invoiceId);
          return null;
      }
    },
    meta: { errorShownInline: true },
    onSuccess: (next, action) => {
      setConfirm(null);
      if (!next) {
        toast.success("Draf dihapus");
        void navigate({ to: "/operational/invoices" }).then(() => queryClient.invalidateQueries({ queryKey: invoiceKeys.all }));
        return;
      }
      apply(next);
      toast.success(
        action.kind === "issue" ? "Invoice terbit" : action.kind === "cancel" ? "Invoice dibatalkan" : "Pembayaran dihapus",
        action.kind === "issue" ? `Nomor ${next.invoice_number}` : undefined,
      );
    },
    onError: (error) => {
      setConfirm(null);
      toast.error("Gagal", error instanceof Error ? error.message : undefined);
    },
  });

  const downloadMutation = useMutation({
    mutationFn: () => downloadInvoicePDF(invoiceId, "attachment"),
    onSuccess: (file) => triggerDownload(file.blob, file.filename ?? "invoice.pdf"),
  });

  if (invoiceQuery.error instanceof Error) {
    return (
      <Card className="p-8">
        <p className="text-sm text-error-strong" role="alert">
          {invoiceQuery.error.message}
        </p>
      </Card>
    );
  }
  if (!invoice) {
    return <Skeleton className="h-[480px] w-full rounded-2xl" />;
  }

  const { actions } = invoice;
  const money = (value: number) => formatMoney(value, invoice.currency);
  const canIssue = canManage && actions.issue;
  const confirmText = confirm ? confirmTexts(confirm, money) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        back={
          <Link className={backLinkClass} to="/operational/invoices">
            <ArrowLeft className="h-4 w-4" />
            Invoice
          </Link>
        }
        meta={
          <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
            <InvoiceStateBadge state={invoice.state} />
            <span>{invoice.invoice_number ?? "Belum ada nomor"}</span>
            <span>·</span>
            <span>{invoice.party_name}</span>
          </div>
        }
        title={invoice.title}
      >
        {canManage && actions.edit ? (
          <Button onClick={() => setEditOpen(true)} type="button" variant="outline">
            <Pencil className="h-4 w-4" />
            Ubah
          </Button>
        ) : null}
        {canSend && actions.send ? (
          <Button disabled={!invoice.document_mail_ready} onClick={() => setSendOpen(true)} type="button" variant="outline">
            <Mail className="h-4 w-4" />
            Kirim email
          </Button>
        ) : null}
        {canIssue ? (
          <Button disabled={invoice.missing.length > 0} onClick={() => setConfirm({ kind: "issue" })} type="button" variant="ops">
            <Stamp className="h-4 w-4" />
            Terbitkan
          </Button>
        ) : null}
        {canManage && actions.pay ? (
          <Button onClick={() => setPayOpen(true)} type="button" variant="ops">
            <HandCoins className="h-4 w-4" />
            Catat pembayaran
          </Button>
        ) : null}
      </PageHeader>

      {canIssue && invoice.missing.length > 0 ? <Notice tone="warning">Lengkapi dulu sebelum diterbitkan: {invoice.missing.join(", ")}.</Notice> : null}
      {canSend && actions.send && !invoice.document_mail_ready ? (
        <Notice tone="info">Email Dokumen belum aktif, jadi invoice belum bisa dikirim lewat email. Admin bisa mengaktifkannya di Pengaturan.</Notice>
      ) : null}

      {invoice.status !== "draft" ? (
        <div className="stat-strip">
          <Figure label="Total tagihan" value={money(invoice.total)} />
          <Figure label="Sudah dibayar" value={money(invoice.paid_amount)} />
          <Figure label="Sisa tagihan" value={money(invoice.status === "issued" ? invoice.outstanding_amount : 0)} />
          <Figure
            helper={invoice.days_left === null ? undefined : dueText(invoice.days_left)}
            label="Jatuh tempo"
            tone={invoice.state === "overdue" ? "text-error-strong" : undefined}
            value={invoice.due_date ? formatCalendarDate(invoice.due_date) : "-"}
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card className="p-5">
            <SectionHeading title="Rincian" />
            {invoice.items.length === 0 ? (
              <p className="mt-3 text-sm text-text-secondary">Belum ada item.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border">
                {invoice.items.map((item, index) => (
                  <li className="flex items-start justify-between gap-4 py-2.5 text-sm first:pt-0" key={index}>
                    <div className="min-w-0">
                      <p className="break-words font-medium text-text-primary">{item.description}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                        {item.quantity.toLocaleString("id-ID")} × {money(item.unit_price)}
                      </p>
                    </div>
                    <span className="shrink-0 tabular-nums text-text-primary">{money(item.quantity * item.unit_price)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="mt-2 space-y-2 border-t border-border pt-3 text-sm">
              <Total label="Subtotal" value={money(invoice.subtotal)} />
              {invoice.tax_rate_bp > 0 ? (
                <Total label={`Pajak ${(invoice.tax_rate_bp / 100).toLocaleString("id-ID")}%`} value={money(invoice.tax_amount)} />
              ) : null}
              <Total label="Total" strong value={money(invoice.total)} />
            </dl>
          </Card>

          {invoice.status !== "draft" ? (
            <Card className="p-5">
              <SectionHeading description="Mencatat pembayaran di sini belum menambah pemasukan di halaman Keuangan." title="Pembayaran" />
              {invoice.payments.length === 0 ? (
                <p className="mt-3 text-sm text-text-secondary">Belum ada pembayaran.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {invoice.payments.map((payment) => (
                    <li className="flex items-center justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0" key={payment.id}>
                      <div className="min-w-0">
                        <p className="font-medium text-text-primary">
                          {formatCalendarDate(payment.paid_on)} · {paymentMethodLabels[payment.method]}
                        </p>
                        <p className="mt-0.5 break-words text-xs text-text-secondary">
                          {[payment.notes, payment.recorded_by_name ? `dicatat ${payment.recorded_by_name}` : null].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="tabular-nums text-text-primary">{money(payment.amount)}</span>
                        {canManage ? (
                          <Button
                            aria-label={`Hapus pembayaran ${money(payment.amount)}`}
                            onClick={() => setConfirm({ kind: "payment", payment })}
                            size="icon"
                            type="button"
                            variant="dangerSoft"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <Card className="p-5">
            <SectionHeading title="Data invoice" />
            <DetailList className="mt-3">
              <DetailItem label="Ditagihkan ke" value={invoice.bill_to.name || invoice.party_name} />
              <DetailItem label="Tanggal invoice" value={invoice.issue_date ? formatCalendarDate(invoice.issue_date) : "Saat diterbitkan"} />
              <DetailItem label="Jatuh tempo" value={invoice.due_date ? formatCalendarDate(invoice.due_date) : "14 hari setelah terbit"} />
              {invoice.sow_document_id ? (
                <DetailItem
                  label="SOW"
                  value={
                    hasPermission(permissions.operationalLegalView) ? (
                      <Link className="underline underline-offset-4" params={{ documentId: invoice.sow_document_id }} to="/operational/legal-documents/$documentId">
                        {invoice.sow_number ?? invoice.sow_title}
                      </Link>
                    ) : (
                      (invoice.sow_number ?? invoice.sow_title)
                    )
                  }
                />
              ) : null}
              {invoice.project_id ? (
                <DetailItem
                  label="Project"
                  value={
                    hasPermission(permissions.operationalProjectView) ? (
                      <Link className="underline underline-offset-4" params={{ projectId: invoice.project_id }} search={{ view: "contract" }} to="/operational/projects/$projectId">
                        {invoice.project_name}
                      </Link>
                    ) : (
                      invoice.project_name
                    )
                  }
                />
              ) : null}
              <DetailItem
                label="Rekening tujuan"
                value={invoice.payment_account_number ? `${invoice.payment_bank} ${invoice.payment_account_number} a.n. ${invoice.payment_account_name}` : "Belum diisi"}
              />
              {invoice.notes ? <DetailItem label="Catatan untuk klien" stacked value={<span className="whitespace-pre-line font-normal">{invoice.notes}</span>} /> : null}
            </DetailList>
            {canManage && (actions.delete || actions.cancel) ? (
              <div className="mt-4 border-t border-border pt-3">
                <Button onClick={() => setConfirm({ kind: actions.delete ? "delete" : "cancel" })} size="sm" type="button" variant="dangerSoft">
                  {actions.delete ? <Trash2 className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                  {actions.delete ? "Hapus draf" : "Batalkan invoice"}
                </Button>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card className="p-5">
            <SectionHeading title="PDF">
              <Button disabled={downloadMutation.isPending} onClick={() => downloadMutation.mutate()} size="sm" type="button" variant="outline">
                <Download className="h-4 w-4" />
                Unduh
              </Button>
            </SectionHeading>
            <PdfPreview invoiceId={invoiceId} version={`${invoice.updated_at}-${invoice.paid_amount}`} />
          </Card>
          {invoice.status !== "draft" ? (
            <Card className="p-5">
              <SectionHeading title="Riwayat pengiriman" />
              {invoice.deliveries.length === 0 ? (
                <p className="mt-3 text-sm text-text-secondary">Belum pernah dikirim.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {invoice.deliveries.map((delivery) => (
                    <li className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0" key={delivery.id}>
                      <div className="min-w-0">
                        <p className="truncate text-text-primary">{delivery.recipient}</p>
                        <p className="text-xs text-text-secondary">{formatDateTime(delivery.sent_at ?? delivery.created_at)}</p>
                      </div>
                      <DeliveryStatusPill delivery={{ status: delivery.status, error: delivery.error }} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      </div>

      {canManage ? (
        <InvoiceFormDialog
          invoice={invoice}
          isOpen={editOpen}
          onClose={() => setEditOpen(false)}
          onSaved={(next) => {
            apply(next);
            setEditOpen(false);
          }}
        />
      ) : null}
      {canManage && payOpen ? <PaymentDialog invoice={invoice} onClose={() => setPayOpen(false)} onSaved={apply} /> : null}
      {canSend && sendOpen ? <SendDialog invoice={invoice} onClose={() => setSendOpen(false)} onSent={apply} /> : null}
      <ConfirmDialog
        confirmLabel={confirmText?.label ?? ""}
        description={confirmText?.description ?? ""}
        isLoading={actionMutation.isPending}
        isOpen={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm && actionMutation.mutate(confirm)}
        title={confirmText?.title ?? ""}
        tone={confirm?.kind === "issue" ? "warning" : "danger"}
      />
    </div>
  );
}

function confirmTexts(confirm: Confirm, money: (value: number) => string) {
  switch (confirm.kind) {
    case "issue":
      return {
        title: "Terbitkan invoice?",
        description: "Invoice mendapat nomor resmi. Setelah itu tidak bisa dihapus, hanya dibatalkan. Invoice belum dikirim ke klien.",
        label: "Terbitkan",
      };
    case "cancel":
      return {
        title: "Batalkan invoice?",
        description: "Invoice tidak bisa diubah, dibayar, atau dikirim lagi. Nomornya tetap tercatat dan tidak dipakai ulang.",
        label: "Batalkan invoice",
      };
    case "delete":
      return { title: "Hapus draf?", description: "Draf ini belum punya nomor dan akan dihapus.", label: "Hapus draf" };
    case "payment":
      return {
        title: "Hapus pembayaran?",
        description: `Pembayaran ${money(confirm.payment.amount)} tanggal ${formatCalendarDate(confirm.payment.paid_on)} dihapus dan sisa tagihan bertambah lagi.`,
        label: "Hapus pembayaran",
      };
  }
}

function Notice({ tone, children }: { tone: "warning" | "info"; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : Info;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-xl border px-4 py-3 text-sm text-text-primary",
        tone === "warning" ? "border-warning/30 bg-warning-light" : "border-info/30 bg-info-light",
      )}
      role="status"
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone === "warning" ? "text-warning" : "text-info")} />
      <p>{children}</p>
    </div>
  );
}

function Figure({ label, value, helper, tone }: { label: string; value: string; helper?: string; tone?: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-text-secondary">{label}</p>
      <p className={cn("mt-2 text-lg font-semibold tracking-[-0.015em] text-text-primary sm:text-xl", tone)}>{value}</p>
      {helper ? <p className={cn("mt-1 text-xs text-text-tertiary", tone)}>{helper}</p> : null}
    </Card>
  );
}

function Total({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-4", strong && "font-semibold text-text-primary")}>
      <dt className={strong ? undefined : "text-text-secondary"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** The PDF as the client gets it. Loaded again whenever the invoice changes. */
function PdfPreview({ invoiceId, version }: { invoiceId: string; version: string }) {
  const pdfQuery = useQuery({
    queryKey: [...invoiceKeys.detail(invoiceId), "pdf", version],
    queryFn: async () => (await downloadInvoicePDF(invoiceId, "inline")).blob,
    staleTime: Infinity,
    gcTime: 0,
  });
  const blob = pdfQuery.data;
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      return undefined;
    }
    const next = URL.createObjectURL(blob.type === "application/pdf" ? blob : new Blob([blob], { type: "application/pdf" }));
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setUrl(null);
    };
  }, [blob]);

  if (pdfQuery.error instanceof Error) {
    return (
      <p className="mt-3 text-sm text-error-strong" role="alert">
        {pdfQuery.error.message}
      </p>
    );
  }
  if (!url) {
    return <Skeleton className="mt-3 h-[640px] w-full rounded-xl" />;
  }
  return <iframe className="mt-3 h-[640px] w-full rounded-xl border border-border bg-surface-muted" src={`${url}#navpanes=0&view=FitH`} title="Pratinjau PDF invoice" />;
}

function PaymentDialog({ invoice, onClose, onSaved }: { invoice: InvoiceDetail; onClose: () => void; onSaved: (invoice: InvoiceDetail) => void }) {
  const today = formatDateInputValue();
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState(invoice.outstanding_amount);
  const [method, setMethod] = useState<InvoicePaymentMethod>("transfer");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => addInvoicePayment(invoice.id, { paid_on: paidOn, amount, method, notes: notes.trim() }),
    meta: { errorShownInline: true },
    onSuccess: (next) => {
      onSaved(next);
      toast.success(next.status === "paid" ? "Invoice lunas" : "Pembayaran dicatat", formatMoney(amount, invoice.currency));
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Pembayaran gagal dicatat"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (amount < 1) {
      setError("Isi jumlah yang diterima.");
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen
      onClose={onClose}
      onSubmit={submit}
      size="md"
      submitLabel="Catat pembayaran"
      subtitle={`Sisa tagihan ${formatMoney(invoice.outstanding_amount, invoice.currency)}. Invoice jadi lunas begitu sisanya nol.`}
      title="Catat pembayaran"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="payment-date">
            Tanggal diterima
            <RequiredMark />
          </label>
          <Input id="payment-date" max={today} onChange={(event) => setPaidOn(event.target.value)} required type="date" value={paidOn} />
        </div>
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="payment-amount">
            Jumlah
            <RequiredMark />
          </label>
          <CurrencyInput id="payment-amount" onValueChange={setAmount} symbol={currencySymbols[invoice.currency]} value={amount} variant="field" />
        </div>
      </div>
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="payment-method">
          Cara bayar
        </label>
        <Select
          id="payment-method"
          onValueChange={(value) => setMethod(value as InvoicePaymentMethod)}
          options={Object.entries(paymentMethodLabels).map(([value, label]) => ({ value, label }))}
          value={method}
        />
        <p className={formHintClassName}>Kalau klien memotong PPh, catat potongannya terpisah sebagai &ldquo;Potongan pajak&rdquo; supaya invoice bisa lunas.</p>
      </div>
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="payment-notes">
          Catatan
        </label>
        <Input id="payment-notes" maxLength={1000} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: nomor referensi transfer" value={notes} />
      </div>
    </FormModal>
  );
}

function SendDialog({ invoice, onClose, onSent }: { invoice: InvoiceDetail; onClose: () => void; onSent: (invoice: InvoiceDetail) => void }) {
  const [recipient, setRecipient] = useState(invoice.default_recipient);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => sendInvoice(invoice.id, recipient.trim()),
    meta: { errorShownInline: true },
    onSuccess: (result) => {
      onSent(result.invoice);
      if (!result.sent) {
        setError(result.error_message ?? "Email gagal dikirim");
        return;
      }
      toast.success("Invoice terkirim", recipient.trim());
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Email gagal dikirim"),
  });

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        mutation.mutate();
      }}
      size="md"
      submitLabel="Kirim"
      subtitle={`PDF ${invoice.invoice_number ?? ""} dikirim sebagai lampiran.`}
      title="Kirim invoice"
    >
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="invoice-recipient">
          Email penerima
          <RequiredMark />
        </label>
        <Input id="invoice-recipient" onChange={(event) => setRecipient(event.target.value)} required type="email" value={recipient} />
        <p className={formHintClassName}>Bawaan: email {invoice.party_name} di Daftar pihak. Periksa lagi sebelum mengirim.</p>
      </div>
    </FormModal>
  );
}
