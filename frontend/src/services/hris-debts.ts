import { authGetJSON, authPostJSON, authRequestEnvelope, authRequestJSON } from "@/lib/api-client";
import type {
  Debt,
  DebtDetail,
  DebtFilters,
  DebtFormValues,
  DebtInstallmentFormValues,
  DebtSummary,
} from "@/types/debts";

export const debtsKeys = {
  all: ["hris", "debts"] as const,
  list: (filters: DebtFilters) => [...debtsKeys.all, "list", filters] as const,
  summary: () => [...debtsKeys.all, "summary"] as const,
  detail: (debtId: string) => [...debtsKeys.all, "detail", debtId] as const,
};

export async function listDebts(filters: DebtFilters) {
  const search = new URLSearchParams({ page: String(filters.page), per_page: String(filters.perPage) });
  if (filters.kind) search.set("kind", filters.kind);
  if (filters.status) search.set("status", filters.status);
  if (filters.search) search.set("search", filters.search);

  const envelope = await authRequestEnvelope<Debt[]>(`/hris/debts?${search.toString()}`, { method: "GET" });
  return {
    items: envelope.data,
    meta: envelope.meta as { page: number; per_page: number; total: number },
  };
}

export function getDebtSummary() {
  return authGetJSON<DebtSummary>("/hris/debts/summary");
}

export function getDebt(debtId: string) {
  return authGetJSON<DebtDetail>(`/hris/debts/${debtId}`);
}

function debtBody(values: DebtFormValues) {
  return {
    ...values,
    employee_id: values.employee_id || undefined,
    due_date: values.due_date || null,
    received_on: values.received_on || null,
  };
}

export function createDebt(values: DebtFormValues) {
  return authPostJSON<DebtDetail, Record<string, unknown>>("/hris/debts", debtBody(values));
}

export function updateDebt(debtId: string, values: DebtFormValues) {
  return sendJSON<DebtDetail>(`/hris/debts/${debtId}`, "PUT", debtBody(values));
}

export function deleteDebt(debtId: string) {
  return authRequestJSON<{ deleted: boolean }>(`/hris/debts/${debtId}`, { method: "DELETE" });
}

export function cancelDebt(debtId: string) {
  return sendJSON<DebtDetail>(`/hris/debts/${debtId}/cancel`, "POST", {});
}

export function reviewDebt(debtId: string, decision: "approved" | "rejected", notes = "") {
  return sendJSON<DebtDetail>(`/hris/debts/${debtId}/review`, "PATCH", { decision, notes });
}

export function disburseDebt(debtId: string, disbursedOn: string, notes = "") {
  return sendJSON<DebtDetail>(`/hris/debts/${debtId}/disburse`, "POST", { disbursed_on: disbursedOn, notes });
}

export function recordDebtInstallment(debtId: string, values: DebtInstallmentFormValues) {
  return sendJSON<DebtDetail & { installment_id: string }>(`/hris/debts/${debtId}/installments`, "POST", values);
}

export function submitDebtRepayment(debtId: string, values: DebtInstallmentFormValues) {
  return sendJSON<DebtDetail & { installment_id: string }>(`/hris/debts/${debtId}/repayments`, "POST", values);
}

export function reviewDebtInstallment(debtId: string, installmentId: string, decision: "confirmed" | "rejected", notes = "") {
  return sendJSON<DebtDetail>(`/hris/debts/${debtId}/installments/${installmentId}/review`, "PATCH", { decision, notes });
}

export function deleteDebtInstallment(debtId: string, installmentId: string) {
  return authRequestJSON<DebtDetail>(`/hris/debts/${debtId}/installments/${installmentId}`, { method: "DELETE" });
}

export function uploadDebtAttachments(debtId: string, files: File[]) {
  return uploadFiles(`/hris/debts/${debtId}/attachments`, files);
}

export function uploadDebtInstallmentAttachments(debtId: string, installmentId: string, files: File[]) {
  return uploadFiles(`/hris/debts/${debtId}/installments/${installmentId}/attachments`, files);
}

function sendJSON<TData>(path: string, method: "POST" | "PUT" | "PATCH", body: unknown) {
  return authRequestJSON<TData>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function uploadFiles(path: string, files: File[]) {
  const payload = new FormData();
  files.forEach((file) => payload.append("files", file));
  return authRequestJSON<DebtDetail>(path, { method: "POST", body: payload });
}
