import { authDownload, authGetJSON, authPostJSON, authRequestJSON } from "@/lib/api-client";
import type {
  InvoiceDetail,
  InvoiceFilters,
  InvoiceListItem,
  InvoiceOptions,
  InvoicePayload,
  InvoicePaymentPayload,
  InvoiceSendResponse,
  InvoiceSowPrefill,
  InvoiceSummary,
} from "@/types/invoice";

const base = "/operational/client-invoices";

export const invoiceKeys = {
  all: ["operational", "invoices"] as const,
  list: (filters: InvoiceFilters) => [...invoiceKeys.all, "list", { ...filters }] as const,
  summary: () => [...invoiceKeys.all, "summary"] as const,
  options: () => [...invoiceKeys.all, "options"] as const,
  prefill: (sowId: string) => [...invoiceKeys.all, "prefill", sowId] as const,
  detail: (invoiceId: string) => [...invoiceKeys.all, "detail", invoiceId] as const,
};

export function listInvoices(filters: InvoiceFilters) {
  const params = new URLSearchParams();
  if (filters.state) params.set("state", filters.state);
  if (filters.partyId) params.set("party_id", filters.partyId);
  if (filters.search) params.set("search", filters.search);
  const query = params.toString();
  return authGetJSON<InvoiceListItem[]>(query ? `${base}?${query}` : base);
}

export function getInvoiceSummary() {
  return authGetJSON<InvoiceSummary>(`${base}/summary`);
}

export function getInvoiceOptions() {
  return authGetJSON<InvoiceOptions>(`${base}/options`);
}

export function getInvoiceSowPrefill(sowId: string) {
  return authGetJSON<InvoiceSowPrefill>(`${base}/sow-prefill/${sowId}`);
}

export function getInvoice(invoiceId: string) {
  return authGetJSON<InvoiceDetail>(`${base}/${invoiceId}`);
}

export function saveInvoice(invoiceId: string | null, payload: InvoicePayload) {
  return invoiceId
    ? authRequestJSON<InvoiceDetail>(`${base}/${invoiceId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
    : authPostJSON<InvoiceDetail, InvoicePayload>(base, payload);
}

export function deleteInvoice(invoiceId: string) {
  return authRequestJSON<unknown>(`${base}/${invoiceId}`, { method: "DELETE" });
}

export function issueInvoice(invoiceId: string) {
  return authPostJSON<InvoiceDetail, Record<string, never>>(`${base}/${invoiceId}/issue`, {});
}

export function cancelInvoice(invoiceId: string) {
  return authPostJSON<InvoiceDetail, Record<string, never>>(`${base}/${invoiceId}/cancel`, {});
}

export function addInvoicePayment(invoiceId: string, payload: InvoicePaymentPayload) {
  return authPostJSON<InvoiceDetail, InvoicePaymentPayload>(`${base}/${invoiceId}/payments`, payload);
}

export function deleteInvoicePayment(invoiceId: string, paymentId: string) {
  return authRequestJSON<InvoiceDetail>(`${base}/${invoiceId}/payments/${paymentId}`, { method: "DELETE" });
}

export function sendInvoice(invoiceId: string, recipient: string) {
  return authPostJSON<InvoiceSendResponse, { recipient: string }>(`${base}/${invoiceId}/send`, { recipient });
}

export function downloadInvoicePDF(invoiceId: string, disposition: "inline" | "attachment") {
  return authDownload(`${base}/${invoiceId}/pdf?disposition=${disposition}`, { method: "GET" });
}
