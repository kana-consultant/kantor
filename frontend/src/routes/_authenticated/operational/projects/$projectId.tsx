import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { ArrowLeft, ChartNoAxesGantt, Handshake, Plus, Settings2, SquareKanban, UserMinus, X } from "lucide-react";

import { ProjectContractPanel } from "@/components/projects/project-contract-panel";
import { ProjectTimeline } from "@/components/projects/project-timeline";
import { KanbanBoard } from "@/components/shared/kanban-board";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { backLinkClass, DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { ExportButton } from "@/components/shared/export-button";
import { FormModal } from "@/components/shared/form-modal";
import { PageHeader } from "@/components/shared/page-header";
import { PermissionGate } from "@/components/shared/permission-gate";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { ProjectForm } from "@/components/shared/project-form";
import { StatusBadge as SharedStatusBadge } from "@/components/shared/status-badge";
import { ViewTabs } from "@/components/shared/view-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { extractDateInputValue, formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import {
  deleteProject,
  getProject,
  listAvailableUsers,
  mutateProjectMember,
  projectsKeys,
  updateProject,
} from "@/services/operational-projects";
import type { AutoAssignMode, ProjectFormValues } from "@/types/project";

const searchSchema = z.object({
  view: z.enum(["board", "timeline", "contract", "settings"]).optional().catch("board"),
  /** Task to open on the board. */
  task: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/operational/projects/$projectId")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalProjectView);
  },
  component: ProjectWorkspacePage,
});

function ProjectWorkspacePage() {
  const { projectId } = Route.useParams();
  const search = Route.useSearch();
  const activeView = search.view ?? "board";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<{ id: string; name: string } | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  const projectQuery = useQuery({
    queryKey: projectsKeys.detail(projectId),
    queryFn: () => getProject(projectId),
  });

  const project = projectQuery.data?.project;
  const members = projectQuery.data?.members ?? [];

  const editDefaults = useMemo<ProjectFormValues | undefined>(() => {
    if (!project) {
      return undefined;
    }

    return {
      name: project.name,
      description: project.description ?? "",
      deadline: project.deadline ? extractDateInputValue(project.deadline) : "",
      status: project.status,
      priority: project.priority,
    };
  }, [project]);

  const updateMutation = useMutation({
    mutationFn: (values: ProjectFormValues) => updateProject(projectId, values),
    onSuccess: async () => {
      setIsEditOpen(false);
      await queryClient.invalidateQueries({ queryKey: projectsKeys.detail(projectId) });
      await queryClient.invalidateQueries({ queryKey: projectsKeys.all });
    },
  });

  const autoAssignMutation = useMutation({
    mutationFn: (mode: AutoAssignMode) =>
      updateProject(projectId, {
        name: project!.name,
        description: project!.description ?? "",
        deadline: project!.deadline ? extractDateInputValue(project!.deadline) : "",
        status: project!.status,
        priority: project!.priority,
        auto_assign_mode: mode,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectsKeys.detail(projectId) });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteProject(projectId),
    onSuccess: async () => {
      setIsDeleteDialogOpen(false);
      await queryClient.invalidateQueries({ queryKey: projectsKeys.all });
      void navigate({ to: "/operational/projects" });
    },
  });

  const memberMutation = useMutation({
    mutationFn: (payload: {
      operation: "assign" | "remove";
      user_id?: string;
      user_email?: string;
      role_in_project?: string;
    }) => mutateProjectMember(projectId, payload),
    onSuccess: async () => {
      setIsMemberModalOpen(false);
      setMemberToRemove(null);
      await queryClient.invalidateQueries({ queryKey: projectsKeys.detail(projectId) });
      await queryClient.invalidateQueries({ queryKey: projectsKeys.all });
    },
  });

  if (projectQuery.isLoading) {
    return (
      <div className="space-y-6">
        <div className="space-y-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-[400px] max-w-full" />
          <Skeleton className="h-4 w-[500px] max-w-full" />
        </div>
        <Skeleton className="h-[420px] w-full rounded-xl" />
      </div>
    );
  }

  if (projectQuery.error instanceof Error || !project) {
    return (
      <Card className="p-8 text-error">
        {projectQuery.error instanceof Error ? projectQuery.error.message : "Project tidak ditemukan"}
      </Card>
    );
  }

  const openView = (view: NonNullable<typeof search.view>, task?: string) =>
    void navigate({ to: "/operational/projects/$projectId", params: { projectId }, search: { view, task } });

  const autoAssignLabels: Record<AutoAssignMode, string> = {
    off: "Nonaktif",
    round_robin: "Round Robin",
    least_busy: "Paling ringan",
  };

  return (
    <div className="space-y-6">
      <PageHeader
        back={
          <Link className={backLinkClass} to="/operational/projects">
            <ArrowLeft className="h-4 w-4" />
            Semua project
          </Link>
        }
        description={project.description || undefined}
        meta={
          <>
            <SharedStatusBadge status={project.status} variant="project-status" />
            <SharedStatusBadge status={project.priority} variant="priority" />
            <span className="text-sm text-text-secondary">
              {project.deadline ? `Deadline ${formatCalendarDate(project.deadline)}` : "Tanpa deadline"}
            </span>
            {typeof project.revision_quota === "number" ? (
              <Link
                className={cn(
                  "rounded-md text-sm hover:underline focus-visible:shadow-focus focus-visible:outline-none",
                  (project.revisions_used ?? 0) > project.revision_quota ? "font-medium text-error-strong" : "text-text-secondary",
                )}
                params={{ projectId }}
                search={{ view: "contract" }}
                to="/operational/projects/$projectId"
              >
                Revisi {project.revisions_used ?? 0}/{project.revision_quota}
              </Link>
            ) : null}
            <Link
              className="flex items-center gap-2 rounded-md text-sm text-text-secondary hover:text-text-primary focus-visible:shadow-focus focus-visible:outline-none"
              params={{ projectId }}
              search={{ view: "settings" }}
              title="Lihat dan kelola anggota"
              to="/operational/projects/$projectId"
            >
              <span aria-hidden="true" className="flex -space-x-1">
                {members.slice(0, 5).map((member) => (
                  <span
                    className="rounded-full ring-2 ring-surface"
                    key={member.user_id}
                    title={`${member.full_name || member.user_email || member.user_id} (${member.role_in_project})`}
                  >
                    <ProtectedAvatar alt={member.full_name || member.user_email || member.user_id} avatarUrl={member.avatar_url} className="h-6 w-6" />
                  </span>
                ))}
              </span>
              {project.member_count} anggota
            </Link>
          </>
        }
        title={project.name}
      >
        <PermissionGate permission={permissions.operationalProjectView}>
          <ExportButton
            endpoint={`/operational/projects/${projectId}/export`}
            filename={`project-${projectId}`}
            formats={["pdf"]}
          />
        </PermissionGate>
      </PageHeader>

      <ViewTabs
        label="Tampilan project"
        onChange={(view) => openView(view)}
        options={[
          { value: "board", label: "Board", icon: SquareKanban },
          { value: "timeline", label: "Timeline", icon: ChartNoAxesGantt },
          { value: "contract", label: "Kontrak", icon: Handshake },
          { value: "settings", label: "Pengaturan", icon: Settings2 },
        ]}
        value={activeView}
      />

      {activeView === "board" ? (
        <PermissionGate
          fallback={<p className="text-sm text-text-secondary">Anda tidak punya akses untuk melihat board ini.</p>}
          permission={permissions.operationalTaskView}
        >
          <KanbanBoard
            initialTaskId={search.task}
            key={search.task ?? "board"}
            members={members}
            onInitialTaskClosed={search.task ? () => openView("board") : undefined}
            projectId={projectId}
          />
        </PermissionGate>
      ) : null}

      {activeView === "timeline" ? (
        <PermissionGate
          fallback={<p className="text-sm text-text-secondary">Anda tidak punya akses untuk melihat task project ini.</p>}
          permission={permissions.operationalTaskView}
        >
          <ProjectTimeline onOpenTask={(task) => openView("board", task)} projectId={projectId} />
        </PermissionGate>
      ) : null}

      {activeView === "contract" ? <ProjectContractPanel projectId={projectId} /> : null}

      {activeView === "settings" ? (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <div className="space-y-6">
            <Card className="p-5">
              <SectionHeading description="Perbarui brief, deadline, dan prioritas project." title="Detail project">
                <PermissionGate permission={permissions.operationalProjectEdit}>
                  <Button onClick={() => setIsEditOpen(true)} size="sm" variant="outline">
                    Edit project
                  </Button>
                </PermissionGate>
              </SectionHeading>

              <DetailList className="mt-4">
                <DetailItem label="Status" value={<SharedStatusBadge status={project.status} variant="project-status" />} />
                <DetailItem label="Prioritas" value={<SharedStatusBadge status={project.priority} variant="priority" />} />
                <DetailItem label="Deadline" value={project.deadline ? formatCalendarDate(project.deadline) : "-"} />
                <DetailItem label="Deskripsi" stacked value={project.description || "-"} />
              </DetailList>
            </Card>

            <PermissionGate permission={permissions.operationalProjectEdit}>
              <Card className="p-5">
                <SectionHeading
                  description="Task baru tanpa PIC otomatis ditugaskan ke anggota project."
                  title="Penugasan otomatis"
                />
                <ViewTabs
                  className={cn("mt-4", autoAssignMutation.isPending && "pointer-events-none opacity-60")}
                  label="Mode penugasan otomatis"
                  onChange={(mode) => autoAssignMutation.mutate(mode)}
                  options={(["off", "round_robin", "least_busy"] as const).map((mode) => ({
                    value: mode,
                    label: autoAssignLabels[mode],
                  }))}
                  value={project.auto_assign_mode}
                />
                <p className="mt-3 text-sm text-text-secondary">
                  {project.auto_assign_mode === "off"
                    ? "Penugasan otomatis tidak aktif. PIC dipilih manual."
                    : project.auto_assign_mode === "round_robin"
                      ? "Task ditugaskan bergantian ke anggota project."
                      : "Task ditugaskan ke anggota dengan task aktif paling sedikit."}
                </p>
              </Card>
            </PermissionGate>
          </div>

          <div className="space-y-6">
            <Card className="p-5">
              <SectionHeading description="Atur siapa saja yang bekerja di project ini dan perannya." title="Anggota project">
                <PermissionGate permission={permissions.operationalProjectEdit}>
                  <Button onClick={() => setIsMemberModalOpen(true)} size="sm" variant="ops">
                    <Plus className="h-4 w-4" />
                    Tambah anggota
                  </Button>
                </PermissionGate>
              </SectionHeading>

              <div className="mt-4 divide-y divide-border">
                {members.map((member) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
                    key={member.user_id}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProtectedAvatar
                        alt={member.full_name || member.user_email || member.user_id}
                        avatarUrl={member.avatar_url}
                        className="h-9 w-9"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">{member.full_name || member.user_id}</p>
                        <p className="truncate text-xs text-text-secondary">
                          {member.user_email || member.user_id}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                      <PermissionGate fallback={<Badge value={member.role_in_project} />} permission={permissions.operationalProjectManageMembers}>
                        <Select
                          className="min-w-[150px]"
                          disabled={memberMutation.isPending}
                          onValueChange={(nextRole) =>
                            memberMutation.mutate({
                              operation: "assign",
                              user_id: member.user_id,
                              role_in_project: nextRole,
                            })
                          }
                          options={[
                            { value: "lead", label: "Lead" },
                            { value: "developer", label: "Developer" },
                            { value: "designer", label: "Designer" },
                            { value: "qa", label: "QA" },
                            { value: "member", label: "Anggota" },
                          ]}
                          value={member.role_in_project}
                        />
                      </PermissionGate>
                      <PermissionGate permission={permissions.operationalProjectManageMembers}>
                        <Button
                          onClick={() =>
                            setMemberToRemove({
                              id: member.user_id,
                              name: member.full_name || member.user_email || member.user_id,
                            })
                          }
                          size="sm"
                          type="button"
                          variant="dangerSoft"
                        >
                          <UserMinus className="h-4 w-4" />
                          Keluarkan
                        </Button>
                      </PermissionGate>
                    </div>
                  </div>
                ))}

                {members.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Belum ada anggota yang ditambahkan.</p>
                ) : null}
              </div>
            </Card>

            <PermissionGate permission={permissions.operationalProjectDelete}>
              <Card className="p-5">
                <SectionHeading
                  description="Board dan semua data task di dalamnya ikut terhapus."
                  title="Hapus project"
                >
                  <Button className="text-error hover:text-error" onClick={() => setIsDeleteDialogOpen(true)} size="sm" variant="outline">
                    Hapus project
                  </Button>
                </SectionHeading>
              </Card>
            </PermissionGate>
          </div>
        </div>
      ) : null}

      {editDefaults ? (
        <ProjectForm
          defaultValues={editDefaults}
          description="Edit informasi utama project tanpa kehilangan konteks board."
          isOpen={isEditOpen}
          isSubmitting={updateMutation.isPending}
          onCancel={() => setIsEditOpen(false)}
          onSubmit={(values) => updateMutation.mutate(values)}
          submitLabel="Simpan project"
          title="Pengaturan project"
        />
      ) : null}

      <AddMemberModal
        existingMemberIds={members.map((m) => m.user_id)}
        isOpen={isMemberModalOpen}
        isPending={memberMutation.isPending}
        onAdd={(email, role) => {
          memberMutation.mutate({
            operation: "assign",
            user_email: email,
            role_in_project: role,
          });
        }}
        onClose={() => {
          setIsMemberModalOpen(false);
        }}
      />

      <ConfirmDialog
        confirmLabel="Hapus project"
        description={`Semua task dan data terkait untuk "${project.name}" akan ikut terhapus.`}
        isLoading={deleteMutation.isPending}
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title={`Hapus ${project.name}?`}
      />

      <ConfirmDialog
        confirmLabel="Keluarkan anggota"
        description={
          memberToRemove
            ? `${memberToRemove.name} akan dihapus dari project ini.`
            : ""
        }
        isLoading={memberMutation.isPending}
        isOpen={Boolean(memberToRemove)}
        onClose={() => setMemberToRemove(null)}
        onConfirm={() => {
          if (memberToRemove) {
            memberMutation.mutate({ operation: "remove", user_id: memberToRemove.id });
          }
        }}
        title={memberToRemove ? `Keluarkan ${memberToRemove.name}?` : "Keluarkan anggota?"}
      />
    </div>
  );
}

function AddMemberModal({
  existingMemberIds,
  isOpen,
  isPending,
  onAdd,
  onClose,
}: {
  existingMemberIds: string[];
  isOpen: boolean;
  isPending: boolean;
  onAdd: (email: string, role: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [selectedEmail, setSelectedEmail] = useState("");
  const [role, setRole] = useState("member");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const usersQuery = useQuery({
    queryKey: [...projectsKeys.all, "available-users"],
    queryFn: listAvailableUsers,
    enabled: isOpen,
  });

  const availableUsers = (usersQuery.data ?? []).filter(
    (u) => !existingMemberIds.includes(u.id),
  );

  const filtered = availableUsers.filter(
    (u) =>
      u.email !== selectedEmail &&
      (search === "" ||
        u.full_name.toLowerCase().includes(search.toLowerCase()) ||
        u.email.toLowerCase().includes(search.toLowerCase())),
  );

  const selectedUser = availableUsers.find((u) => u.email === selectedEmail);

  useEffect(() => {
    if (!isOpen) {
      setSearch("");
      setSelectedEmail("");
      setRole("member");
      setDropdownOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClick);
      return () => document.removeEventListener("mousedown", handleClick);
    }

    return undefined;
  }, [dropdownOpen]);

  return (
    <FormModal
      isLoading={isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (selectedEmail) {
          onAdd(selectedEmail, role);
        }
      }}
      size="md"
      submitLabel="Tambah anggota"
      title="Tambah anggota project"
      subtitle="Pilih pengguna yang akan ditambahkan ke project ini."
    >
      <div className="grid gap-4">
        <div className="space-y-2">
          <label className="text-sm font-semibold text-text-primary">
            Pilih pengguna <span className="text-priority-high">*</span>
          </label>

          {selectedUser ? (
            <div className="flex items-center justify-between rounded-lg border border-ops/30 bg-ops/5 px-3 py-2.5">
              <div className="flex items-center gap-3">
                <ProtectedAvatar
                  alt={selectedUser.full_name}
                  avatarUrl={selectedUser.avatar_url}
                  className="h-8 w-8 shrink-0 border border-border/70"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-text-primary">{selectedUser.full_name}</p>
                  <p className="truncate text-xs text-text-tertiary">{selectedUser.email}</p>
                </div>
              </div>
              <button
                className="rounded-full p-1 hover:bg-ops/10"
                onClick={() => {
                  setSelectedEmail("");
                  setSearch("");
                }}
                type="button"
              >
                <X className="h-4 w-4 text-text-secondary" />
              </button>
            </div>
          ) : (
            <div className="relative" ref={dropdownRef}>
              <input
                className="flex h-10 w-full rounded-lg border border-border-strong bg-input px-3 text-sm text-text-primary outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-text-tertiary focus-visible:border-module focus-visible:shadow-field disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-tertiary"
                onChange={(e) => {
                  setSearch(e.target.value);
                  setDropdownOpen(true);
                }}
                onFocus={() => setDropdownOpen(true)}
                placeholder="Cari nama atau email..."
                value={search}
              />
              {dropdownOpen && filtered.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-[130] mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-surface shadow-lg">
                  {filtered.slice(0, 10).map((user) => (
                    <button
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-muted"
                      key={user.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSelectedEmail(user.email);
                        setSearch("");
                        setDropdownOpen(false);
                      }}
                      type="button"
                    >
                      <ProtectedAvatar
                        alt={user.full_name}
                        avatarUrl={user.avatar_url}
                        className="h-7 w-7 shrink-0 border border-border/70"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-text-primary">{user.full_name}</p>
                        <p className="truncate text-xs text-text-tertiary">{user.email}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {dropdownOpen && filtered.length === 0 && (
                <div className="absolute left-0 right-0 top-full z-[130] mt-1 rounded-lg border border-border bg-surface px-3 py-3 text-center text-sm text-text-tertiary shadow-lg">
                  {availableUsers.length === 0 ? "Semua pengguna sudah menjadi anggota" : "Tidak ada hasil"}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <label className="text-sm font-semibold text-text-primary">Peran di project</label>
          <select
            className="flex h-10 w-full rounded-lg border border-border-strong bg-input px-3 text-sm text-text-primary outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-text-tertiary focus-visible:border-module focus-visible:shadow-field disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-text-tertiary"
            onChange={(e) => setRole(e.target.value)}
            value={role}
          >
            <option value="lead">Lead</option>
            <option value="developer">Developer</option>
            <option value="designer">Designer</option>
            <option value="qa">QA</option>
            <option value="member">Anggota</option>
          </select>
        </div>
      </div>
    </FormModal>
  );
}

function Badge({ value }: { value: string }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full border border-border bg-surface-muted px-2 py-0.5 text-xs font-medium text-text-primary">
      <span className="truncate">{value}</span>
    </span>
  );
}

