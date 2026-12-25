export type ContractState = "not_set" | "upcoming" | "active" | "ending_soon" | "overdue" | "finished";
export type RevisionStatus = "new" | "in_progress" | "done" | "rejected";

export interface ProjectRevision {
  id: string;
  revision_no: number;
  title: string;
  description: string;
  requested_by: string;
  requested_on: string;
  status: RevisionStatus;
  extra_fee: number;
  /** Came after the agreed number of revisions was used up. */
  out_of_contract: boolean;
  created_by_name: string | null;
  created_at: string;
}

export interface ProjectContract {
  start_date: string | null;
  end_date: string | null;
  /** null: no limit was agreed. */
  revision_quota: number | null;
  sow: { id: string; title: string; doc_number: string | null; status: string } | null;
  state: ContractState;
  days_left: number | null;
  revisions_used: number;
  revisions_out_of_contract: number;
  extra_fee_total: number;
  revisions: ProjectRevision[];
}

export interface ProjectContractPayload {
  start_date: string | null;
  end_date: string | null;
  revision_quota: number | null;
  /** Left out keeps the linked SOW, "" unlinks it. */
  sow_document_id?: string;
}

export interface ProjectRevisionPayload {
  title: string;
  description: string;
  requested_by: string;
  requested_on: string;
  status: RevisionStatus;
  extra_fee: number;
}

export interface TimelineTask {
  id: string;
  title: string;
  column_id: string;
  column: string;
  priority: string;
  status: "open" | "done" | "overdue";
  assignee_id: string | null;
  assignee_name: string | null;
  start_date: string;
  /** The task has no start date; the day it was made is used instead. */
  start_estimated: boolean;
  due_date: string | null;
}

export interface ProjectTimeline {
  today: string;
  start_date: string | null;
  end_date: string | null;
  tasks: TimelineTask[];
}
