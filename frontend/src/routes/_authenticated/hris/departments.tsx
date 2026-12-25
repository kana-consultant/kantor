import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DepartmentForm } from "@/components/shared/department-form";
import { PermissionGate } from "@/components/shared/permission-gate";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import {
  createDepartment,
  deleteDepartment,
  departmentsKeys,
  listDepartments,
  updateDepartment,
} from "@/services/hris-departments";
import { employeesKeys, listEmployees } from "@/services/hris-employees";
import type { Department, DepartmentFormValues } from "@/types/hris";

export const Route = createFileRoute("/_authenticated/hris/departments")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisDepartmentView);
  },
  component: DepartmentsPage,
});

function DepartmentsPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<Department | null>(null);
  const [departmentToDelete, setDepartmentToDelete] = useState<Department | null>(null);

  const departmentsQuery = useQuery({
    queryKey: departmentsKeys.list(),
    queryFn: listDepartments,
  });

  const employeesQuery = useQuery({
    queryKey: employeesKeys.list({ page: 1, perPage: 100, search: "", department: "", status: "" }),
    queryFn: () => listEmployees({ page: 1, perPage: 100, search: "", department: "", status: "" }),
  });

  const createMutation = useMutation({
    mutationFn: createDepartment,
    onSuccess: async () => {
      setIsCreateOpen(false);
      await queryClient.invalidateQueries({ queryKey: departmentsKeys.all });
      await queryClient.invalidateQueries({ queryKey: employeesKeys.all });
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { departmentId: string; values: DepartmentFormValues }) =>
      updateDepartment(payload.departmentId, payload.values),
    onSuccess: async () => {
      setEditingDepartment(null);
      await queryClient.invalidateQueries({ queryKey: departmentsKeys.all });
      await queryClient.invalidateQueries({ queryKey: employeesKeys.all });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDepartment,
    onSuccess: async () => {
      setDepartmentToDelete(null);
      await queryClient.invalidateQueries({ queryKey: departmentsKeys.all });
      await queryClient.invalidateQueries({ queryKey: employeesKeys.all });
    },
  });

  const columns: Array<DataTableColumn<Department>> = [
    {
      id: "name",
      header: "Department",
      accessor: "name",
      sortable: true,
      mobilePrimary: true,
      cell: (department) => (
        <div>
          <p className="font-medium text-text-primary">{department.name}</p>
          <p className="max-w-[60ch] text-text-secondary">
            {department.description || "Belum ada deskripsi fungsi untuk department ini."}
          </p>
        </div>
      ),
    },
    {
      id: "head_name",
      header: "Department head",
      accessor: "head_name",
      sortable: true,
      cell: (department) =>
        department.head_name ? (
          <span className="text-text-primary">{department.head_name}</span>
        ) : (
          <span className="text-text-tertiary">Belum ada</span>
        ),
    },
    {
      id: "created_at",
      header: "Dibuat",
      accessor: "created_at",
      sortable: true,
      hideOnMobile: true,
      cell: (department) => (
        <span className="text-text-secondary">{new Date(department.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      align: "right",
      cell: (department) => (
        <div className="flex justify-end gap-1">
          <PermissionGate permission={permissions.hrisDepartmentEdit}>
            <Button onClick={() => setEditingDepartment(department)} size="sm" variant="outline">
              Edit
            </Button>
          </PermissionGate>
          {hasPermission(permissions.hrisDepartmentDelete) ? (
            <Button
              disabled={deleteMutation.isPending && deleteMutation.variables === department.id}
              onClick={() => setDepartmentToDelete(department)}
              size="sm"
              variant="ghost"
            >
              Delete
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        description="Atur department, deskripsi fungsi, dan penanggung jawab utama tiap team di HRIS."
        title="Departments"
      >
        <PermissionGate permission={permissions.hrisDepartmentCreate}>
          <Button onClick={() => setIsCreateOpen(true)} variant="hr">
            <Plus className="h-4 w-4" />
            Add department
          </Button>
        </PermissionGate>
      </PageHeader>

      <DepartmentForm
        description="Define the team function, description, and department head in a single compact dialog."
        employees={employeesQuery.data?.items ?? []}
        isOpen={isCreateOpen}
        isSubmitting={createMutation.isPending}
        onCancel={() => setIsCreateOpen(false)}
        onSubmit={(values) => createMutation.mutate(values)}
        submitLabel="Create department"
        title="New department"
      />

      {editingDepartment ? (
        <DepartmentForm
          defaultValues={{
            name: editingDepartment.name,
            description: editingDepartment.description ?? "",
            head_id: editingDepartment.head_id ?? "",
          }}
          description="Update the department profile and head assignment without leaving this directory."
          employees={employeesQuery.data?.items ?? []}
          isOpen={Boolean(editingDepartment)}
          isSubmitting={updateMutation.isPending}
          onCancel={() => setEditingDepartment(null)}
          onSubmit={(values) => updateMutation.mutate({ departmentId: editingDepartment.id, values })}
          submitLabel="Save department"
          title={`Edit ${editingDepartment.name}`}
        />
      ) : null}

      {departmentsQuery.error instanceof Error ? (
        <Card className="p-6 text-sm text-error">{departmentsQuery.error.message}</Card>
      ) : null}

      <DataTable
        columns={columns}
        data={departmentsQuery.data ?? []}
        emptyActionLabel={hasPermission(permissions.hrisDepartmentCreate) ? "Add department" : undefined}
        emptyDescription="Create the first department to map teams and assign department heads in HRIS."
        emptyTitle="No departments yet"
        getRowId={(department) => department.id}
        loading={departmentsQuery.isLoading}
        loadingRows={5}
        onEmptyAction={hasPermission(permissions.hrisDepartmentCreate) ? () => setIsCreateOpen(true) : undefined}
      />

      <ConfirmDialog
        confirmLabel="Hapus department"
        description={
          departmentToDelete
            ? `Department "${departmentToDelete.name}" akan dihapus dari struktur organisasi.`
            : ""
        }
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(departmentToDelete)}
        onClose={() => setDepartmentToDelete(null)}
        onConfirm={() => {
          if (departmentToDelete) {
            deleteMutation.mutate(departmentToDelete.id);
          }
        }}
        title={departmentToDelete ? `Hapus ${departmentToDelete.name}?` : "Hapus department?"}
      />
    </div>
  );
}
