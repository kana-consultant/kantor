import { authRequestJSON } from "@/lib/api-client";
import { toUTCDateOnlyISOString } from "@/lib/date";
import type {
  KanbanColumn,
  KanbanTask,
  KanbanTaskListItem,
  TaskFormValues,
} from "@/types/kanban";

export interface KanbanTaskQuery {
  search?: string;
  columnId?: string;
  assigneeId?: string;
  priority?: string;
  label?: string;
  dueDate?: string;
  limit?: number;
  offset?: number;
}

export interface KanbanTaskPage {
  items: KanbanTaskListItem[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export const kanbanPageSize = 20;

export const kanbanKeys = {
  all: (projectId: string) => ["operational", "projects", projectId, "kanban"] as const,
  columns: (projectId: string) => [...kanbanKeys.all(projectId), "columns"] as const,
  tasks: (projectId: string) => [...kanbanKeys.all(projectId), "tasks"] as const,
  task: (projectId: string, taskId: string) =>
    [...kanbanKeys.tasks(projectId), "detail", taskId] as const,
  columnTasks: (projectId: string, columnId: string, query: KanbanTaskQuery) =>
    [
      ...kanbanKeys.tasks(projectId),
      "column",
      columnId,
      query.search ?? "",
      query.assigneeId ?? "",
      query.priority ?? "",
      query.label ?? "",
      query.dueDate ?? "",
    ] as const,
};

export async function listKanbanColumns(projectId: string) {
  return authRequestJSON<KanbanColumn[]>(
    `/operational/projects/${projectId}/columns`,
    { method: "GET" },
  );
}

export async function createKanbanColumn(projectId: string, input: { name: string; color?: string }) {
  return authRequestJSON<KanbanColumn>(
    `/operational/projects/${projectId}/columns`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  );
}

export async function updateKanbanColumn(projectId: string, columnId: string, input: { name: string; color?: string }) {
  return authRequestJSON<KanbanColumn>(
    `/operational/projects/${projectId}/columns/${columnId}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  );
}

export async function deleteKanbanColumn(projectId: string, columnId: string) {
  await authRequestJSON<{ message: string }>(
    `/operational/projects/${projectId}/columns/${columnId}`,
    {
      method: "DELETE",
    },
  );
}

export async function reorderKanbanColumns(projectId: string, columnIds: string[]) {
  await authRequestJSON<{ message: string }>(
    `/operational/projects/${projectId}/columns/reorder`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ column_ids: columnIds }),
    },
  );
}

export async function listKanbanTasks(projectId: string, query: KanbanTaskQuery = {}) {
  const params = new URLSearchParams();
  const search = query.search?.trim();
  if (search) {
    params.set("q", search);
  }
  if (query.columnId) {
    params.set("column_id", query.columnId);
  }
  if (query.assigneeId) {
    params.set("assignee_id", query.assigneeId);
  }
  if (query.priority) {
    params.set("priority", query.priority);
  }
  if (query.label?.trim()) {
    params.set("label", query.label.trim());
  }
  if (query.dueDate) {
    params.set("due_date", query.dueDate);
  }
  params.set("limit", String(query.limit ?? kanbanPageSize));
  params.set("offset", String(query.offset ?? 0));

  return authRequestJSON<KanbanTaskPage>(
    `/operational/projects/${projectId}/tasks?${params.toString()}`,
    { method: "GET" },
  );
}


export async function getKanbanTask(projectId: string, taskId: string) {
  return authRequestJSON<KanbanTask>(
    `/operational/projects/${projectId}/tasks/${taskId}`,
    { method: "GET" },
  );
}

export async function createKanbanTask(projectId: string, input: { column_id: string } & TaskFormValues) {
  return authRequestJSON<KanbanTask>(
    `/operational/projects/${projectId}/tasks`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(serializeTaskForm(input)),
    },
  );
}

export async function updateKanbanTask(projectId: string, taskId: string, input: TaskFormValues) {
  return authRequestJSON<KanbanTask>(
    `/operational/projects/${projectId}/tasks/${taskId}`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(serializeTaskForm(input)),
    },
  );
}

export async function deleteKanbanTask(projectId: string, taskId: string) {
  await authRequestJSON<{ message: string }>(
    `/operational/projects/${projectId}/tasks/${taskId}`,
    {
      method: "DELETE",
    },
  );
}

export async function moveKanbanTask(projectId: string, taskId: string, columnId: string, position: number) {
  await authRequestJSON<{ message: string }>(
    `/operational/projects/${projectId}/tasks/${taskId}/move`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        column_id: columnId,
        position,
      }),
    },
  );
}

function serializeTaskForm(input: Partial<{ column_id: string }> & TaskFormValues) {
  return {
    ...(input.column_id ? { column_id: input.column_id } : {}),
    title: input.title.trim(),
    description: input.description.trim() || null,
    assignee_id: input.assignee_id.trim() || null,
    // "" clears the stored date; leaving it out would keep it.
    start_date: input.start_date,
    due_date: input.due_date ? toUTCDateOnlyISOString(input.due_date) : null,
    priority: input.priority,
    label: input.label.trim() || null,
    fields: serializeTaskFields(input.fields),
  };
}

function serializeTaskFields(fields: TaskFormValues["fields"] | undefined) {
  if (!fields?.length) {
    return [];
  }

  return fields
    .map((field) => ({ name: field.name.trim(), value: field.value.trim() }))
    .filter((field) => field.name.length > 0 && field.value.length > 0);
}
