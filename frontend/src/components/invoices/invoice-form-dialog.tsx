import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserPlus } from "lucide-react";

import { currencySymbols } from "@/components/invoices/invoice-display";
import { PartyFormDialog } from "@/components/legal/party-form-dialog";
import { formHintClassName, formLabelClassName, RequiredMark } from "@/components/shared/form-field";
import { FormModal } from "@/components/shared/form-modal";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useRBAC } from "@/hooks/use-rbac";
import { formatMoney } from "@/lib/currency";
import { formatCalendarDate, formatDateInputValue, parseCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { getInvoiceOptions, getInvoiceSowPrefill, invoiceKeys, saveInvoice } from "@/services/invoices";
import { toast } from "@/stores/toast-store";
import type { InvoiceCurrency, InvoiceDetail, InvoiceOptions, InvoiceSowPrefill } from "@/types/invoice";

const DEFAULT_DUE_DAYS = 14;
const MAX_ITEMS = 50;

interface ItemRow {
  key: number;
  description: string;
  quantity: string;
  unit_price: number;
  milestone?: string;
}

interface FormState {
  party_id: string;
  sow_document_id: string;
  project_id: string;
  title: string;
  issue_date: string;
  due_date: string;
  currency: InvoiceCurrency;
  items: ItemRow[];
  tax_percent: string;
  payment_bank: string;
  payment_account_number: string;
  payment_account_name: string;
  notes: string;
}

let nextItemKey = 0;

function itemRow(item: Partial<Omit<ItemRow, "key">> = {}): ItemRow {
  nextItemKey += 1;
  return { description: "", quantity: "1", unit_price: 0, ...item, key: nextItemKey };
}

function addDays(value: string, days: number) {
  const date = parseCalendarDate(value);
  return date ? formatDateInputValue(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)) : "";
}

function initialState(invoice: InvoiceDetail | null, options: InvoiceOptions): FormState {
  if (!invoice) {
    const today = formatDateInputValue();
    return {
      party_id: "",
      sow_document_id: "",
      project_id: "",
      title: "",
      issue_date: today,
      due_date: addDays(today, DEFAULT_DUE_DAYS),
      currency: "IDR",
      items: [itemRow()],
      tax_percent: String(options.tax_rate_bp / 100),
      payment_bank: options.payment_bank,
      payment_account_number: options.payment_account_number,
      payment_account_name: options.payment_account_name,
      notes: "",
    };
  }
  return {
    party_id: invoice.party_id,
    sow_document_id: invoice.sow_document_id ?? "",
    project_id: invoice.project_id ?? "",
    title: invoice.title,
    issue_date: invoice.issue_date ?? "",
    due_date: invoice.due_date ?? "",
    currency: invoice.currency,
    items: invoice.items.length > 0 ? invoice.items.map((item) => itemRow({ ...item, quantity: String(item.quantity) })) : [itemRow()],
    tax_percent: String(invoice.tax_rate_bp / 100),
    payment_bank: invoice.payment_bank,
    payment_account_number: invoice.payment_account_number,
    payment_account_name: invoice.payment_account_name,
    notes: invoice.notes,
  };
}

function isBlank(item: ItemRow) {
  return !item.description.trim() && item.unit_price === 0;
}

/** Create or edit a client invoice. Choosing a SOW fills in the client, the
 *  project and the milestones that can be billed. */
export function InvoiceFormDialog({
  isOpen,
  invoice,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  invoice: InvoiceDetail | null;
  onClose: () => void;
  onSaved: (invoice: InvoiceDetail) => void;
}) {
  const optionsQuery = useQuery({ queryKey: invoiceKeys.options(), queryFn: getInvoiceOptions, enabled: isOpen });

  if (!isOpen) {
    return null;
  }
  if (!optionsQuery.data) {
    return (
      <FormModal
        error={optionsQuery.error instanceof Error ? optionsQuery.error.message : null}
        isOpen
        onClose={onClose}
        onSubmit={(event) => event.preventDefault()}
        size="xl"
        submitDisabled
        submitLabel="Simpan"
        title={invoice ? "Ubah invoice" : "Invoice baru"}
      >
        <p className="text-sm text-text-secondary">{optionsQuery.error ? null : "Memuat pilihan…"}</p>
      </FormModal>
    );
  }
  return <InvoiceForm invoice={invoice} onClose={onClose} onSaved={onSaved} options={optionsQuery.data} />;
}

function InvoiceForm({
  invoice,
  options,
  onClose,
  onSaved,
}: {
  invoice: InvoiceDetail | null;
  options: InvoiceOptions;
  onClose: () => void;
  onSaved: (invoice: InvoiceDetail) => void;
}) {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const canAddClient = hasPermission(permissions.operationalLegalManage);
  const [form, setForm] = useState<FormState>(() => initialState(invoice, options));
  const [error, setError] = useState<string | null>(null);
  const [partyDialogOpen, setPartyDialogOpen] = useState(false);
  const issued = invoice?.status === "issued";

  const set = <Key extends keyof FormState>(key: Key, value: FormState[Key]) => setForm((current) => ({ ...current, [key]: value }));
  const setItem = (key: number, patch: Partial<ItemRow>) =>
    setForm((current) => ({ ...current, items: current.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) }));

  const sowOption = options.sows.find((sow) => sow.id === form.sow_document_id);
  const prefillQuery = useQuery({
    queryKey: invoiceKeys.prefill(form.sow_document_id),
    queryFn: () => getInvoiceSowPrefill(form.sow_document_id),
    enabled: Boolean(sowOption),
  });
  const prefill = prefillQuery.data;

  // The SOW picked in this form, not the one the invoice was opened with:
  // opening an invoice must never change what is stored on it.
  const [pickedSow, setPickedSow] = useState<string | null>(null);
  useEffect(() => {
    if (!prefill || pickedSow !== prefill.sow_document_id) {
      return;
    }
    setPickedSow(null);
    setForm((current) => ({
      ...current,
      party_id: prefill.party_id,
      project_id: prefill.project_id && options.projects.some((project) => project.id === prefill.project_id) ? prefill.project_id : current.project_id,
      title: current.title.trim() ? current.title : prefill.title,
      currency: prefill.currency,
      due_date: current.issue_date && prefill.due_days > 0 ? addDays(current.issue_date, prefill.due_days) : current.due_date,
    }));
  }, [prefill, pickedSow, options.projects]);

  const pickSow = (sowId: string) => {
    setPickedSow(sowId || null);
    setForm((current) => ({
      ...current,
      sow_document_id: sowId,
      // Lines of another SOW's milestones do not belong here any more.
      items: keepOne(current.items.filter((item) => !item.milestone)),
    }));
  };

  const pickClient = (partyId: string) => {
    const keepsSow = !sowOption || sowOption.party_id === partyId;
    setForm((current) => ({
      ...current,
      party_id: partyId,
      sow_document_id: keepsSow ? current.sow_document_id : "",
      items: keepsSow ? current.items : keepOne(current.items.filter((item) => !item.milestone)),
    }));
  };

  const toggleMilestone = (milestone: InvoiceSowPrefill["milestones"][number], checked: boolean) =>
    setForm((current) => ({
      ...current,
      items: checked
        ? [...current.items.filter((item) => !isBlank(item)), itemRow({ description: milestone.name, unit_price: milestone.amount, milestone: milestone.name })]
        : keepOne(current.items.filter((item) => item.milestone !== milestone.name)),
    }));

  const money = (value: number) => formatMoney(value, form.currency);
  const taxRateBP = Math.round(Number(form.tax_percent.replace(",", ".") || 0) * 100);
  const taxValid = Number.isFinite(taxRateBP) && taxRateBP >= 0 && taxRateBP <= 10000;
  const subtotal = form.items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * item.unit_price, 0);
  const tax = taxValid ? Math.round((subtotal * taxRateBP) / 10000) : 0;

  const mutation = useMutation({
    mutationFn: () =>
      saveInvoice(invoice?.id ?? null, {
        party_id: form.party_id,
        sow_document_id: form.sow_document_id || null,
        project_id: form.project_id || null,
        title: form.title.trim(),
        issue_date: form.issue_date || null,
        due_date: form.due_date || null,
        currency: form.currency,
        items: form.items
          .filter((item) => !isBlank(item))
          .map((item) => ({ description: item.description.trim(), quantity: Number(item.quantity), unit_price: item.unit_price, milestone: item.milestone })),
        tax_rate_bp: taxRateBP,
        payment_bank: form.payment_bank.trim(),
        payment_account_number: form.payment_account_number.trim(),
        payment_account_name: form.payment_account_name.trim(),
        notes: form.notes.trim(),
      }),
    meta: { errorShownInline: true },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: invoiceKeys.all, refetchType: "none" });
      toast.success(invoice ? "Invoice disimpan" : "Draf invoice dibuat", saved.title);
      onSaved(saved);
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Invoice gagal disimpan"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = !form.party_id
      ? "Pilih klien dulu."
      : !form.title.trim()
        ? "Isi judul invoice."
        : form.items.some((item) => !isBlank(item) && !item.description.trim())
          ? "Setiap item harus punya uraian."
          : form.items.some((item) => !isBlank(item) && !(Number.isInteger(Number(item.quantity)) && Number(item.quantity) >= 1))
            ? "Jumlah item harus angka bulat, minimal 1."
            : form.issue_date && form.due_date && form.due_date < form.issue_date
              ? "Jatuh tempo tidak boleh sebelum tanggal invoice."
              : !taxValid
                ? "Pajak harus antara 0 dan 100 persen."
                : null;
    setError(problem);
    if (!problem) {
      mutation.mutate();
    }
  };

  const sowOptions = options.sows.filter((sow) => !form.party_id || sow.party_id === form.party_id || sow.id === form.sow_document_id);
  // The linked SOW may be hidden from this person, or cancelled since.
  const lockedSow = form.sow_document_id && !sowOption ? [{ value: form.sow_document_id, label: invoice?.sow_number ?? invoice?.sow_title ?? "SOW terkait" }] : [];
  const lockedProject =
    form.project_id && !options.projects.some((project) => project.id === form.project_id)
      ? [{ value: form.project_id, label: invoice?.project_name ?? "Project terkait" }]
      : [];

  return (
    <>
      <FormModal
        error={error}
        isLoading={mutation.isPending}
        isOpen
        onClose={onClose}
        onSubmit={submit}
        size="xl"
        submitLabel={invoice ? "Simpan" : "Simpan draf"}
        subtitle={
          issued
            ? "Invoice sudah terbit: nomornya tetap, PDF ikut berubah. Kirim ulang kalau klien sudah menerima yang lama."
            : "Disimpan sebagai draf. Nomor invoice baru dibuat saat diterbitkan."
        }
        title={invoice ? "Ubah invoice" : "Invoice baru"}
      >
        <div className="grid gap-4 md:grid-cols-2">
          {options.sows.length > 0 || form.sow_document_id ? (
            <div className="space-y-1.5 md:col-span-2">
              <label className={formLabelClassName} htmlFor="invoice-sow">
                Ambil dari SOW
              </label>
              <Select
                id="invoice-sow"
                onValueChange={pickSow}
                options={[
                  { value: "", label: "Tanpa SOW" },
                  ...lockedSow,
                  ...sowOptions.map((sow) => ({ value: sow.id, label: sow.title, description: [sow.doc_number, sow.party_name].filter(Boolean).join(" · ") })),
                ]}
                value={form.sow_document_id}
              />
              <p className={formHintClassName}>Mengisi klien, project, mata uang, dan daftar milestone yang bisa ditagih.</p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <label className={formLabelClassName} htmlFor="invoice-client">
                Klien
                <RequiredMark />
              </label>
              {canAddClient ? (
                <button
                  className="inline-flex items-center gap-1 rounded text-sm font-medium text-text-secondary hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
                  onClick={() => setPartyDialogOpen(true)}
                  type="button"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Klien baru
                </button>
              ) : null}
            </div>
            <Select
              id="invoice-client"
              onValueChange={pickClient}
              options={options.clients.map((client) => ({ value: client.id, label: client.name, description: client.email || undefined }))}
              placeholder={options.clients.length > 0 ? "Pilih klien" : "Belum ada klien"}
              value={form.party_id}
            />
            {options.clients.length === 0 ? (
              <p className={formHintClassName}>Klien diambil dari Dokumen Legal, bagian Daftar pihak.</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-project">
              Project
            </label>
            <Select
              id="invoice-project"
              onValueChange={(value) => set("project_id", value)}
              options={[{ value: "", label: "Tanpa project" }, ...lockedProject, ...options.projects.map((project) => ({ value: project.id, label: project.name }))]}
              value={form.project_id}
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className={formLabelClassName} htmlFor="invoice-title">
              Judul
              <RequiredMark />
            </label>
            <Input
              id="invoice-title"
              maxLength={200}
              onChange={(event) => set("title", event.target.value)}
              placeholder="Contoh: Pembuatan website, termin 1"
              value={form.title}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-issue-date">
              Tanggal invoice
              {issued ? <RequiredMark /> : null}
            </label>
            <Input id="invoice-issue-date" onChange={(event) => set("issue_date", event.target.value)} required={issued} type="date" value={form.issue_date} />
          </div>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-due-date">
              Jatuh tempo
              {issued ? <RequiredMark /> : null}
            </label>
            <Input
              id="invoice-due-date"
              min={form.issue_date || undefined}
              onChange={(event) => set("due_date", event.target.value)}
              required={issued}
              type="date"
              value={form.due_date}
            />
          </div>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-currency">
              Mata uang
            </label>
            <Select
              id="invoice-currency"
              onValueChange={(value) => set("currency", value as InvoiceCurrency)}
              options={[
                { value: "IDR", label: "Rupiah (IDR)" },
                { value: "USD", label: "Dolar AS (USD)" },
                { value: "SGD", label: "Dolar Singapura (SGD)" },
              ]}
              value={form.currency}
            />
          </div>
        </div>

        {prefill && prefill.milestones.length > 0 ? (
          <fieldset className="rounded-xl border border-border p-4">
            <legend className={`${formLabelClassName} px-1`}>Milestone di SOW</legend>
            <ul className="space-y-2">
              {prefill.milestones.map((milestone) => {
                const checked = form.items.some((item) => item.milestone === milestone.name);
                const billed = milestone.billed_on !== null && !checked;
                return (
                  <li key={milestone.name}>
                    <label className={`flex items-start gap-3 text-sm ${billed ? "text-text-tertiary" : "text-text-primary"}`}>
                      <input
                        checked={checked}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--module-primary)]"
                        disabled={billed}
                        onChange={(event) => toggleMilestone(milestone, event.target.checked)}
                        type="checkbox"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block">{milestone.name}</span>
                        {billed || milestone.target_date ? (
                          <span className="block text-xs text-text-secondary">
                            {billed ? `Sudah ditagih di ${milestone.billed_on}` : `Target ${formatMilestoneDate(milestone.target_date)}`}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatMoney(milestone.amount, prefill.currency)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ) : null}

        <section aria-label="Item invoice" className="space-y-3">
          <div className="hidden gap-3 text-sm font-medium text-text-secondary md:grid md:grid-cols-[minmax(0,1fr)_5rem_11rem_9rem_2.25rem]">
            <span>Uraian</span>
            <span>Jumlah</span>
            <span>Harga satuan</span>
            <span className="text-right">Total</span>
            <span />
          </div>
          <ul className="space-y-3 md:space-y-2">
            {form.items.map((item, index) => (
              <li
                className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.25rem] items-center gap-2 border-b border-border pb-3 md:grid-cols-[minmax(0,1fr)_5rem_11rem_9rem_2.25rem] md:gap-3 md:border-0 md:pb-0"
                key={item.key}
              >
                <Input
                  aria-label={`Uraian item ${index + 1}`}
                  className="col-span-3 md:col-span-1"
                  maxLength={500}
                  onChange={(event) => setItem(item.key, { description: event.target.value })}
                  placeholder="Uraian pekerjaan"
                  value={item.description}
                />
                <Input
                  aria-label={`Jumlah item ${index + 1}`}
                  inputMode="numeric"
                  min={1}
                  onChange={(event) => setItem(item.key, { quantity: event.target.value })}
                  type="number"
                  value={item.quantity}
                />
                <CurrencyInput
                  aria-label={`Harga satuan item ${index + 1}`}
                  onValueChange={(value) => setItem(item.key, { unit_price: value })}
                  symbol={currencySymbols[form.currency]}
                  value={item.unit_price}
                  variant="field"
                />
                <span className="order-last col-span-3 text-right text-sm tabular-nums text-text-primary md:order-none md:col-span-1">
                  {money((Number(item.quantity) || 0) * item.unit_price)}
                </span>
                <Button
                  aria-label={`Hapus item ${index + 1}`}
                  disabled={form.items.length === 1 && isBlank(item)}
                  onClick={() => set("items", keepOne(form.items.filter((other) => other.key !== item.key)))}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Button disabled={form.items.length >= MAX_ITEMS} onClick={() => set("items", [...form.items, itemRow()])} size="sm" type="button" variant="outline">
              <Plus className="h-4 w-4" />
              Tambah item
            </Button>
            <dl className="w-full max-w-xs space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-text-secondary">Subtotal</dt>
                <dd className="tabular-nums">{money(subtotal)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-text-secondary">
                  <label htmlFor="invoice-tax">Pajak</label>
                  <Input
                    className="h-8 w-16 text-right"
                    id="invoice-tax"
                    inputMode="decimal"
                    onChange={(event) => set("tax_percent", event.target.value)}
                    value={form.tax_percent}
                  />
                  %
                </dt>
                <dd className="tabular-nums">{money(tax)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-border pt-2 font-semibold text-text-primary">
                <dt>Total</dt>
                <dd className="tabular-nums">{money(subtotal + tax)}</dd>
              </div>
            </dl>
          </div>
          {prefill?.tax_note ? <p className={formHintClassName}>Catatan pajak di SOW: {prefill.tax_note}</p> : null}
        </section>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-1.5 text-sm font-semibold text-text-primary">Rekening tujuan</legend>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-bank">
              Bank
            </label>
            <Input id="invoice-bank" maxLength={100} onChange={(event) => set("payment_bank", event.target.value)} value={form.payment_bank} />
          </div>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-account">
              Nomor rekening
            </label>
            <Input
              id="invoice-account"
              inputMode="numeric"
              maxLength={50}
              onChange={(event) => set("payment_account_number", event.target.value)}
              value={form.payment_account_number}
            />
          </div>
          <div className="space-y-1.5">
            <label className={formLabelClassName} htmlFor="invoice-account-name">
              Atas nama
            </label>
            <Input id="invoice-account-name" maxLength={200} onChange={(event) => set("payment_account_name", event.target.value)} value={form.payment_account_name} />
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="invoice-notes">
            Catatan untuk klien
          </label>
          <Textarea id="invoice-notes" maxLength={2000} onChange={(event) => set("notes", event.target.value)} rows={3} value={form.notes} />
          <p className={formHintClassName}>Ikut tercetak di PDF invoice.</p>
        </div>
      </FormModal>

      {canAddClient ? (
        <PartyFormDialog
          defaultType="company"
          isOpen={partyDialogOpen}
          onClose={() => setPartyDialogOpen(false)}
          onSaved={(party) => {
            queryClient.setQueryData<InvoiceOptions>(invoiceKeys.options(), (current) =>
              current ? { ...current, clients: [...current.clients, { id: party.id, name: party.name, email: party.email }] } : current,
            );
            pickClient(party.id);
          }}
          party={null}
        />
      ) : null}
    </>
  );
}

function keepOne(items: ItemRow[]) {
  return items.length > 0 ? items : [itemRow()];
}

/** A SOW may say "Minggu ke-4" where another one gives a date. */
function formatMilestoneDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatCalendarDate(value) : value;
}
