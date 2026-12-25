import type { EmailDelivery } from "@/types/documents";

export type InvoiceCurrency = "IDR" | "USD" | "SGD";
/** What people see: an issued invoice is split by its due date and by what was paid. */
export type InvoiceState = "draft" | "issued" | "partial" | "overdue" | "paid" | "cancelled";
export type InvoicePaymentMethod = "transfer" | "cash" | "withholding" | "other";

export interface InvoiceItem {
  description: string;
  quantity: number;
  unit_price: number;
  /** The SOW milestone this line bills. */
  milestone?: string;
}

export interface InvoiceListItem {
  id: string;
  status: "draft" | "issued" | "paid" | "cancelled";
  state: InvoiceState;
  title: string;
  invoice_number: string | null;
  party_id: string;
  party_name: string;
  sow_document_id: string | null;
  sow_number: string | null;
  sow_title: string | null;
  project_id: string | null;
  project_name: string | null;
  issue_date: string | null;
  due_date: string | null;
  /** Days to the due date while money is still owed. */
  days_left: number | null;
  currency: InvoiceCurrency;
  total: number;
  paid_amount: number;
  outstanding_amount: number;
  last_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoicePayment {
  id: string;
  paid_on: string;
  amount: number;
  method: InvoicePaymentMethod;
  notes: string;
  recorded_by_name: string | null;
  created_at: string;
}

export interface InvoiceDetail extends InvoiceListItem {
  items: InvoiceItem[];
  /** Tax in hundredths of a percent: 1100 is 11%. */
  tax_rate_bp: number;
  subtotal: number;
  tax_amount: number;
  payment_bank: string;
  payment_account_number: string;
  payment_account_name: string;
  notes: string;
  bill_to: { name: string; address: string; contact_name?: string; email?: string };
  payments: InvoicePayment[];
  issued_at: string | null;
  paid_at: string | null;
  /** What the invoice allows in its state; the person still needs the permission. */
  actions: { edit: boolean; issue: boolean; delete: boolean; cancel: boolean; pay: boolean; send: boolean };
  missing: string[];
  default_recipient: string;
  document_mail_ready: boolean;
  deliveries: EmailDelivery[];
}

export interface InvoicePayload {
  party_id: string;
  sow_document_id: string | null;
  project_id: string | null;
  title: string;
  issue_date: string | null;
  due_date: string | null;
  currency: InvoiceCurrency;
  items: InvoiceItem[];
  tax_rate_bp: number;
  payment_bank: string;
  payment_account_number: string;
  payment_account_name: string;
  notes: string;
}

export interface InvoicePaymentPayload {
  paid_on: string;
  amount: number;
  method: InvoicePaymentMethod;
  notes: string;
}

export interface InvoiceSummary {
  draft_count: number;
  currencies: Array<{
    currency: InvoiceCurrency;
    outstanding: number;
    outstanding_count: number;
    overdue: number;
    overdue_count: number;
    received_this_month: number;
  }>;
}

/** Choices for the form, and the defaults taken from the last invoice. */
export interface InvoiceOptions {
  clients: Array<{ id: string; name: string; email: string }>;
  sows: Array<{ id: string; title: string; doc_number: string | null; party_id: string; party_name: string }>;
  projects: Array<{ id: string; name: string; sow_document_id: string | null }>;
  tax_rate_bp: number;
  payment_bank: string;
  payment_account_number: string;
  payment_account_name: string;
}

/** What a SOW says about billing. */
export interface InvoiceSowPrefill {
  sow_document_id: string;
  party_id: string;
  project_id: string | null;
  title: string;
  currency: InvoiceCurrency;
  due_days: number;
  tax_note: string;
  milestones: Array<{ name: string; amount: number; target_date: string; billed_on: string | null }>;
}

export interface InvoiceSendResponse {
  sent: boolean;
  error_category?: string;
  error_message?: string;
  invoice: InvoiceDetail;
}

export interface InvoiceFilters {
  state: InvoiceState | "";
  partyId: string;
  search: string;
}
