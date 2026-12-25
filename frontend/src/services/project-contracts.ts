import { authGetJSON, authPostJSON, authRequestJSON } from "@/lib/api-client";
import { projectsKeys } from "@/services/operational-projects";
import type {
  ProjectContract,
  ProjectContractPayload,
  ProjectRevisionPayload,
  ProjectTimeline,
} from "@/types/project-contract";

export const projectContractKeys = {
  contract: (projectId: string) => [...projectsKeys.detail(projectId), "contract"] as const,
  // Below the board's key, so every change on the board refreshes the timeline.
  timeline: (projectId: string) => [...projectsKeys.detail(projectId), "kanban", "timeline"] as const,
};

export function getProjectContract(projectId: string) {
  return authGetJSON<ProjectContract>(`/operational/projects/${projectId}/contract`);
}

export function updateProjectContract(projectId: string, payload: ProjectContractPayload) {
  return putJSON<ProjectContract>(`/operational/projects/${projectId}/contract`, payload);
}

export function saveProjectRevision(projectId: string, revisionId: string | null, payload: ProjectRevisionPayload) {
  const path = `/operational/projects/${projectId}/revisions`;
  return revisionId
    ? putJSON<ProjectContract>(`${path}/${revisionId}`, payload)
    : authPostJSON<ProjectContract, ProjectRevisionPayload>(path, payload);
}

export function deleteProjectRevision(projectId: string, revisionId: string) {
  return authRequestJSON<ProjectContract>(`/operational/projects/${projectId}/revisions/${revisionId}`, { method: "DELETE" });
}

export function getProjectTimeline(projectId: string) {
  return authGetJSON<ProjectTimeline>(`/operational/projects/${projectId}/timeline`);
}

function putJSON<T>(path: string, payload: unknown) {
  return authRequestJSON<T>(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
