import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus, Users } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { PermissionGate } from "@/components/shared/permission-gate";
import { ProjectForm } from "@/components/shared/project-form";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useRBAC } from "@/hooks/use-rbac";
import { formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import {
  createProject,
  deleteProject,
  listProjects,
  projectsKeys,
} from "@/services/operational-projects";
import type { Project, ProjectFilters } from "@/types/project";

const defaultFilters: ProjectFilters = {
  page: 1,
  perPage: 10,
  search: "",
  status: "",
  priority: "",
};

export const Route = createFileRoute("/_authenticated/operational/projects/")({
  beforeLoad: async () => {
    await ensureModuleAccess("operational");
    await ensurePermission(permissions.operationalProjectView);
  },
  component: ProjectsListPage,
});

function ProjectsListPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const [filters, setFilters] = useState<ProjectFilters>(defaultFilters);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const projectsQuery = useQuery({
    queryKey: projectsKeys.list(filters),
    queryFn: () => listProjects(filters),
  });

  const createMutation = useMutation({
    mutationFn: createProject,
    onSuccess: async () => {
      setIsCreateOpen(false);
      await queryClient.invalidateQueries({ queryKey: projectsKeys.all });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteProject,
    onSuccess: async () => {
      setProjectToDelete(null);
      await queryClient.invalidateQueries({ queryKey: projectsKeys.all });
    },
  });

  const projects = projectsQuery.data?.items ?? [];
  const meta = projectsQuery.data?.meta;
  const columns: Array<DataTableColumn<Project>> = [
    {
      id: "name",
      header: "Project",
      accessor: "name",
      mobilePrimary: true,
      sortable: true,
      cell: (project) => (
        <div className="space-y-1">
          <p className="font-semibold text-text-primary">{project.name}</p>
          <p className="line-clamp-1 text-sm text-text-secondary">
            {project.description || "Board project siap dipakai untuk eksekusi."}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessor: "status",
      sortable: true,
      cell: (project) => <StatusBadge status={project.status} variant="project-status" />,
    },
    {
      id: "priority",
      header: "Prioritas",
      accessor: "priority",
      sortable: true,
      cell: (project) => <StatusBadge status={project.priority} variant="priority" />,
    },
    {
      id: "deadline",
      header: "Deadline",
      accessor: "deadline",
      sortable: true,
      cell: (project) => (
        <span className="whitespace-nowrap text-sm text-text-secondary">
          {project.deadline ? formatCalendarDate(project.deadline) : "-"}
        </span>
      ),
    },
    {
      id: "revisions",
      header: "Revisi",
      hideOnMobile: true,
      cell: (project) => {
        const used = project.revisions_used ?? 0;
        const quota = project.revision_quota;
        if (typeof quota !== "number") {
          return <span className="text-sm text-text-secondary">{used > 0 ? used : "-"}</span>;
        }
        return (
          <span
            className={cn("whitespace-nowrap text-sm tabular-nums", used > quota ? "font-medium text-error-strong" : "text-text-secondary")}
            title={used > quota ? `${used - quota} revisi di luar kontrak` : undefined}
          >
            {used}/{quota}
          </span>
        );
      },
    },
    {
      id: "members",
      header: "Anggota",
      accessor: "member_count",
      align: "right",
      numeric: true,
      sortable: true,
      cell: (project) => (
        <div className="inline-flex items-center justify-end gap-2 tabular-nums">
          <Users className="h-4 w-4 text-text-tertiary" />
          <span>{project.member_count}</span>
        </div>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (project) => (
        <div className="flex justify-end gap-1">
          <Link
            className={buttonVariants({ size: "sm", variant: "outline" })}
            params={{ projectId: project.id }}
            search={{ view: "board" }}
            to="/operational/projects/$projectId"
          >
            Buka
          </Link>
          <Link
            className={buttonVariants({ size: "sm", variant: "ghost" })}
            params={{ projectId: project.id }}
            search={{ view: "settings" }}
            to="/operational/projects/$projectId"
          >
            Pengaturan
          </Link>
          {hasPermission(permissions.operationalProjectDelete) ? (
            <Button
              disabled={deleteMutation.isPending && deleteMutation.variables === projectToDelete?.id}
              onClick={() => setProjectToDelete(project)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Hapus
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description="Pantau project aktif, buka board langsung, atau atur konfigurasi project dari satu tempat."
        title="Project"
      >
        <PermissionGate permission={permissions.operationalProjectView}>
          <ExportButton
            endpoint="/operational/projects/export"
            filename="projects-report"
            filters={{
              priority: filters.priority,
              search: filters.search,
              status: filters.status,
            }}
            formats={["pdf", "xlsx"]}
          />
        </PermissionGate>
        <PermissionGate permission={permissions.operationalProjectCreate}>
          <Button onClick={() => setIsCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Buat project
          </Button>
        </PermissionGate>
      </PageHeader>

      <ProjectForm
        description="Isi ringkasan project, timeline, prioritas, lalu pilih anggota tim beserta perannya sebelum board aktif."
        isOpen={isCreateOpen}
        isSubmitting={createMutation.isPending}
        onCancel={() => setIsCreateOpen(false)}
        onSubmit={(values) => createMutation.mutate(values)}
        showMemberPicker
        submitLabel="Buat project"
        title="Project baru"
      />

      <div className="filter-bar">
        <Input
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              search: event.target.value,
            }))
          }
          placeholder="Cari nama project"
          value={filters.search}
        />
        <Select
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              status: value,
            }))
          }
          options={[
            { value: "", label: "Semua status" },
            { value: "draft", label: "Draf" },
            { value: "active", label: "Aktif" },
            { value: "on_hold", label: "Ditunda" },
            { value: "completed", label: "Selesai" },
            { value: "archived", label: "Arsip" },
          ]}
          value={filters.status}
        />
        <Select
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              priority: value,
            }))
          }
          options={[
            { value: "", label: "Semua prioritas" },
            { value: "low", label: "Rendah" },
            { value: "medium", label: "Sedang" },
            { value: "high", label: "Tinggi" },
            { value: "critical", label: "Kritis" },
          ]}
          value={filters.priority}
        />
        <Select
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              perPage: Number(value),
            }))
          }
          options={[
            { value: "10", label: "10 per halaman" },
            { value: "20", label: "20 per halaman" },
            { value: "50", label: "50 per halaman" },
          ]}
          value={String(filters.perPage)}
        />
      </div>

      {projectsQuery.error instanceof Error ? (
        <Card className="p-6 text-sm text-error">{projectsQuery.error.message}</Card>
      ) : null}

      <DataTable
        columns={columns}
        data={projects}
        emptyActionLabel={hasPermission(permissions.operationalProjectCreate) ? "Buat project" : undefined}
        emptyDescription="Belum ada project yang cocok dengan filter saat ini. Coba longgarkan filter atau buat project baru."
        emptyTitle="Project belum ditemukan"
        getRowId={(project) => project.id}
        loading={projectsQuery.isLoading}
        loadingRows={6}
        onEmptyAction={hasPermission(permissions.operationalProjectCreate) ? () => setIsCreateOpen(true) : undefined}
        pagination={
          meta
            ? {
                page: meta.page,
                perPage: meta.per_page,
                total: meta.total,
                onPageChange: (page) => setFilters((current) => ({ ...current, page })),
              }
            : undefined
        }
      />

      <ConfirmDialog
        confirmLabel="Hapus project"
        description={
          projectToDelete
            ? `Semua task dan data board untuk "${projectToDelete.name}" akan ikut terhapus.`
            : ""
        }
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(projectToDelete)}
        onClose={() => setProjectToDelete(null)}
        onConfirm={() => {
          if (projectToDelete) {
            deleteMutation.mutate(projectToDelete.id);
          }
        }}
        title={projectToDelete ? `Hapus ${projectToDelete.name}?` : "Hapus project?"}
      />
    </div>
  );
}
