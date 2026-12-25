export interface TodayTask {
  id: string;
  title: string;
  project_id: string;
  project_name: string;
  column_name: string;
  priority: string;
  start_date: string | null;
  due_date: string | null;
}

export type TodayApprovalKind =
  | "reimbursement_review"
  | "reimbursement_payment"
  | "debt_review"
  | "debt_disburse"
  | "debt_repayment"
  | "finance_review"
  | "bonus_review";

export interface TodayApprovalItem {
  id: string;
  title: string;
  person: string;
  /** Null where the amount is not shown here (bonuses). */
  amount: number | null;
  since: string;
  /** Set for bonuses: they are reviewed on the employee's page. */
  employee_id?: string;
}

/** The items waiting for one kind of decision: the oldest few, and how many. */
export interface TodayApproval {
  kind: TodayApprovalKind;
  count: number;
  items: TodayApprovalItem[];
}

export interface TodayLead {
  id: string;
  name: string;
  company_name: string | null;
  status: string;
  idle_days: number;
}

export interface TodayDeadline {
  kind: "project" | "invoice" | "subscription";
  id: string;
  title: string;
  detail: string;
  date: string;
  days_left: number;
}

/** Everything that waits for the signed-in person. A section they have no
 *  permission for is null. */
export interface Today {
  date: string;
  tasks: {
    overdue: TodayTask[];
    due_today: TodayTask[];
    upcoming: TodayTask[];
    later_count: number;
    no_date_count: number;
  } | null;
  approvals: TodayApproval[];
  can_approve: boolean;
  leads: {
    idle_days: number;
    count: number;
    items: TodayLead[];
    unassigned_count: number;
  } | null;
  deadlines: TodayDeadline[];
}
