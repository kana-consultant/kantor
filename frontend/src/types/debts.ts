export type DebtKind = "employee" | "external";

export type DebtStatus = "submitted" | "approved" | "rejected" | "cancelled" | "active" | "paid_off";

export type DebtInstallmentMethod = "transfer" | "payroll" | "cash" | "other";

export interface Debt {
  id: string;
  kind: DebtKind;
  employee_id: string | null;
  employee_name: string;
  counterparty_name: string;
  counterparty_contact: string;
  title: string;
  principal_amount: number;
  paid_amount: number;
  outstanding_amount: number;
  planned_installments: number | null;
  installment_count: number;
  last_paid_on: string | null;
  due_date: string | null;
  notes: string;
  status: DebtStatus;
  requested_by: string | null;
  requested_by_name: string;
  reviewed_by: string | null;
  reviewed_by_name: string;
  reviewed_at: string | null;
  review_notes: string;
  disbursed_on: string | null;
  disbursement_notes: string;
  attachments: string[];
  paid_off_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DebtInstallment {
  id: string;
  debt_id: string;
  paid_on: string;
  amount: number;
  method: DebtInstallmentMethod;
  notes: string;
  attachments: string[];
  recorded_by: string | null;
  recorded_by_name: string;
  created_at: string;
}

export interface DebtActions {
  edit: boolean;
  delete: boolean;
  cancel: boolean;
  review: boolean;
  disburse: boolean;
  add_attachments: boolean;
  record_installment: boolean;
  manage_installments: boolean;
}

export interface DebtDetail extends Debt {
  installments: DebtInstallment[];
  actions: DebtActions;
}

export interface DebtSummary {
  self: boolean;
  employee_outstanding: number;
  employee_active: number;
  pending_requests: number;
  approved_unpaid: number;
  external_outstanding: number;
  external_active: number;
}

export interface DebtFilters {
  kind?: DebtKind;
  status?: DebtStatus;
  search?: string;
  page: number;
  perPage: number;
}

export interface DebtFormValues {
  kind: DebtKind;
  employee_id?: string;
  counterparty_name?: string;
  counterparty_contact?: string;
  title: string;
  principal_amount: number;
  planned_installments: number | null;
  due_date: string | null;
  received_on?: string | null;
  notes: string;
}

export interface DebtInstallmentFormValues {
  paid_on: string;
  amount: number;
  method: DebtInstallmentMethod;
  notes: string;
}
