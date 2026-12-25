import { StatusBadge } from "@/components/shared/status-badge";
import { statusLabel } from "@/lib/status-label";
import type { InvoiceCurrency, InvoicePaymentMethod, InvoiceState } from "@/types/invoice";

export const invoiceStates = ["draft", "issued", "partial", "overdue", "paid", "cancelled"] as const;

/** Elsewhere "paid" is "Dibayar"; a settled invoice is called "Lunas". */
export function invoiceStateLabel(state: InvoiceState) {
  return state === "paid" ? "Lunas" : statusLabel(state);
}

export function InvoiceStateBadge({ state }: { state: InvoiceState }) {
  return <StatusBadge label={invoiceStateLabel(state)} status={state} variant="invoice-state" />;
}

export const currencySymbols: Record<InvoiceCurrency, string> = { IDR: "Rp", USD: "$", SGD: "S$" };

export const paymentMethodLabels: Record<InvoicePaymentMethod, string> = {
  transfer: "Transfer bank",
  cash: "Tunai",
  withholding: "Potongan pajak (PPh)",
  other: "Lainnya",
};

/** "Lewat 3 hari", "Hari ini" or "5 hari lagi". */
export function dueText(days: number) {
  if (days < 0) return `Lewat ${-days} hari`;
  return days === 0 ? "Hari ini" : `${days} hari lagi`;
}
