import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";

import { ViewTabs } from "@/components/shared/view-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { ExportButton } from "@/components/shared/export-button";
import { PermissionGate } from "@/components/shared/permission-gate";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SalarySafetyOverview } from "@/components/compensation-policy/salary-safety-overview";
import { TeamWorkHours } from "@/components/compensation-policy/team-work-hours";
import { useRBAC } from "@/hooks/use-rbac";
import { formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { departmentsKeys, listDepartments } from "@/services/hris-departments";
import {
  deleteEmployee,
  employeesKeys,
  listEmployees,
} from "@/services/hris-employees";
import type { Employee, EmployeeFilters } from "@/types/hris";

const defaultFilters: EmployeeFilters = {
  page: 1,
  perPage: 10,
  search: "",
  department: "",
  status: "",
};

export const Route = createFileRoute("/_authenticated/hris/employees/")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisEmployeeView);
  },
  component: EmployeesPage,
});

function EmployeesPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const [filters, setFilters] = useState<EmployeeFilters>(defaultFilters);
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [tab, setTab] = useState<"details" | "workhour" | "salaries">("details");

  const departmentsQuery = useQuery({
    queryKey: departmentsKeys.list(),
    queryFn: listDepartments,
  });

  const employeesQuery = useQuery({
    queryKey: employeesKeys.list(filters),
    queryFn: () => listEmployees(filters),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEmployee,
    onSuccess: async () => {
      setEmployeeToDelete(null);
      await queryClient.invalidateQueries({ queryKey: employeesKeys.all });
    },
  });

  const employees = employeesQuery.data?.items ?? [];
  const meta = employeesQuery.data?.meta;
  const columns: Array<DataTableColumn<Employee>> = [
    {
      id: "employee",
      header: "Employee",
      accessor: "full_name",
      sortable: true,
      mobilePrimary: true,
      cell: (employee) => (
        <div className="flex items-center gap-3">
          <ProtectedAvatar
            alt={employee.full_name}
            avatarUrl={employee.avatar_url}
            className="h-8 w-8"
          />
          <div className="min-w-0">
            <p className="font-medium text-text-primary">{employee.full_name}</p>
            <p className="text-sm text-text-secondary">{employee.email}</p>
          </div>
        </div>
      ),
    },
    {
      id: "position",
      header: "Role",
      accessor: "position",
      sortable: true,
      cell: (employee) => (
        <div>
          <p className="text-text-primary">{employee.position}</p>
          <p className="text-sm text-text-secondary">{employee.department || "-"}</p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      accessor: "employment_status",
      sortable: true,
      cell: (employee) => (
        <StatusBadge status={employee.employment_status} variant="employee-status" />
      ),
    },
    {
      id: "date_joined",
      header: "Joined",
      accessor: "date_joined",
      sortable: true,
      hideOnMobile: true,
      cell: (employee) => (
        <span className="text-sm text-text-secondary">
          {formatCalendarDate(employee.date_joined)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      align: "right",
      cell: (employee) => (
        <div className="flex justify-end gap-2">
          <Link
            className={buttonVariants({ size: "sm", variant: "outline" })}
            params={{ employeeId: employee.id }}
            to="/hris/employees/$employeeId"
          >
            Open
          </Link>
          {hasPermission(permissions.hrisEmployeeDelete) ? (
            <Button
              disabled={deleteMutation.isPending && deleteMutation.variables === employee.id}
              onClick={() => setEmployeeToDelete(employee)}
              size="sm"
              type="button"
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
        description="Employee otomatis terdaftar saat mendaftar akun. Kelola profil, departemen, dan status dari sini."
        title="Employees"
      >
        <PermissionGate permission={permissions.hrisEmployeeView}>
          <ExportButton
            endpoint="/hris/employees/export"
            filename="employees-report"
            className="w-full sm:w-auto"
            filters={{
              department: filters.department,
              search: filters.search,
              status: filters.status,
            }}
            formats={["pdf", "xlsx"]}
          />
        </PermissionGate>
      </PageHeader>

      <ViewTabs
        label="Tampilan data karyawan"
        onChange={setTab}
        options={[
          { value: "details", label: "Details" },
          { value: "workhour", label: "Work Hour" },
          { value: "salaries", label: "Salaries" },
        ]}
        value={tab}
      />

      {tab === "details" ? (
        <>
      <div className="filter-bar">
        <Input
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              search: event.target.value,
            }))
          }
          placeholder="Search by employee name"
          value={filters.search}
        />
        <select
          className="field-select"
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              department: event.target.value,
            }))
          }
          value={filters.department}
        >
          <option value="">All departments</option>
          {(departmentsQuery.data ?? []).map((department) => (
            <option key={department.id} value={department.name}>
              {department.name}
            </option>
          ))}
        </select>
        <select
          className="field-select"
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              status: event.target.value,
            }))
          }
          value={filters.status}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="probation">Probation</option>
          <option value="resigned">Resigned</option>
          <option value="terminated">Terminated</option>
        </select>
        <select
          className="field-select"
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              page: 1,
              perPage: Number(event.target.value),
            }))
          }
          value={filters.perPage}
        >
          <option value={10}>10 per page</option>
          <option value={20}>20 per page</option>
          <option value={50}>50 per page</option>
        </select>
      </div>

      {employeesQuery.error instanceof Error ? (
        <Card className="p-6 text-sm text-error">{employeesQuery.error.message}</Card>
      ) : null}

      <DataTable
        columns={columns}
        data={employees}
        emptyDescription="Tidak ada employee yang cocok dengan filter. Coba perluas filter."
        emptyTitle="Tidak ada employee"
        getRowId={(employee) => employee.id}
        loading={employeesQuery.isLoading}
        loadingRows={6}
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
        </>
      ) : null}

      {tab === "workhour" ? (
        hasPermission(permissions.hrisSalarySafetyView) ? (
          <TeamWorkHours />
        ) : (
          <Card className="p-6 text-sm text-text-secondary">Anda tidak punya akses melihat jam kerja karyawan.</Card>
        )
      ) : null}

      {tab === "salaries" ? (
        hasPermission(permissions.hrisSalarySafetyView) ? (
          <SalarySafetyOverview />
        ) : (
          <Card className="p-6 text-sm text-text-secondary">Anda tidak punya akses melihat data keamanan gaji.</Card>
        )
      ) : null}

      <ConfirmDialog
        confirmLabel="Hapus employee"
        description={
          employeeToDelete
            ? `Data employee "${employeeToDelete.full_name}" akan dihapus dari HRIS.`
            : ""
        }
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(employeeToDelete)}
        onClose={() => setEmployeeToDelete(null)}
        onConfirm={() => {
          if (employeeToDelete) {
            deleteMutation.mutate(employeeToDelete.id);
          }
        }}
        title={employeeToDelete ? `Hapus ${employeeToDelete.full_name}?` : "Hapus employee?"}
      />
    </div>
  );
}
