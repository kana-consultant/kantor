import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowLeft, CircleDollarSign, Gift, Plus } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { backLinkClass, DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { EmployeeForm } from "@/components/shared/employee-form";
import { EmptyState } from "@/components/shared/empty-state";
import { ExportButton } from "@/components/shared/export-button";
import { FormModal } from "@/components/shared/form-modal";
import { EmployeeContractsCard } from "@/components/contracts/employee-contracts-card";
import { HRProfileSection } from "@/components/hr-profile/hr-profile-section";
import { PayslipStatusCard } from "@/components/payslips/payslip-status-card";
import { PermissionGate } from "@/components/shared/permission-gate";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { ViewTabs } from "@/components/shared/view-tabs";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useRBAC } from "@/hooks/use-rbac";
import { useAuthStore } from "@/stores/auth-store";
import { formatIDR } from "@/lib/currency";
import { extractDateInputValue, formatCalendarDate } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import {
  approveBonus,
  compensationKeys,
  createBonus,
  createSalary,
  deleteBonus,
  listBonuses,
  updateBonus,
  listSalaries,
  rejectBonus,
} from "@/services/hris-compensation";
import { departmentsKeys, listDepartments } from "@/services/hris-departments";
import { employeesKeys, getEmployee, updateEmployee, uploadEmployeeAvatar } from "@/services/hris-employees";
import { listReimbursements, reimbursementsKeys } from "@/services/hris-reimbursements";
import type {
  BonusFormValues,
  BonusRecord,
  Employee,
  EmployeeFormValues,
  Reimbursement,
  SalaryFormValues,
  SalaryRecord,
} from "@/types/hris";

const salarySchema = z.object({
  base_salary: z.coerce.number().min(1, "Gaji pokok wajib diisi"),
  allowances: z.string(),
  deductions: z.string(),
  effective_date: z.string().min(1, "Tanggal efektif wajib diisi"),
});

const bonusSchema = z.object({
  amount: z.coerce.number().min(1, "Jumlah bonus wajib diisi"),
  reason: z.string().min(3, "Alasan minimal 3 karakter"),
  period_month: z.coerce.number().min(1, "Bulan wajib diisi (1-12)").max(12, "Bulan maksimal 12"),
  period_year: z.coerce.number().min(2000, "Tahun minimal 2000").max(2100, "Tahun maksimal 2100"),
});

export const Route = createFileRoute("/_authenticated/hris/employees/$employeeId")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisEmployeeView);
  },
  component: EmployeeDetailPage,
});

function EmployeeDetailPage() {
  const { employeeId } = Route.useParams();
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const { hasPermission } = useRBAC();
  const [tab, setTab] = useState<"profile" | "salary" | "bonus" | "reimbursements" | "contracts">("profile");
  const [isEditing, setIsEditing] = useState(false);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [isBonusModalOpen, setIsBonusModalOpen] = useState(false);
  const [editingBonus, setEditingBonus] = useState<BonusRecord | null>(null);
  const [bonusToDelete, setBonusToDelete] = useState<BonusRecord | null>(null);
  const [bonusToReject, setBonusToReject] = useState<BonusRecord | null>(null);

  const salaryForm = useForm<SalaryFormValues>({
    resolver: zodResolver(salarySchema) as never,
    defaultValues: {
      base_salary: 0,
      allowances: "",
      deductions: "",
      effective_date: "",
    },
  });

  const bonusForm = useForm<BonusFormValues>({
    resolver: zodResolver(bonusSchema) as never,
    defaultValues: {
      amount: 0,
      reason: "",
      period_month: new Date().getMonth() + 1,
      period_year: new Date().getFullYear(),
    },
  });

  const employeeQuery = useQuery({
    queryKey: employeesKeys.detail(employeeId),
    queryFn: () => getEmployee(employeeId),
  });

  const departmentsQuery = useQuery({
    queryKey: departmentsKeys.list(),
    queryFn: listDepartments,
  });

  const salaryHistoryQuery = useQuery({
    enabled: tab === "salary",
    queryKey: compensationKeys.salaries(employeeId),
    queryFn: () => listSalaries(employeeId),
  });

  const bonusesQuery = useQuery({
    enabled: tab === "bonus",
    queryKey: compensationKeys.bonuses(employeeId),
    queryFn: () => listBonuses(employeeId),
  });

  const reimbursementsQuery = useQuery({
    enabled: tab === "reimbursements",
    queryKey: reimbursementsKeys.list({
      page: 1,
      perPage: 20,
      status: "",
      employee: employeeId,
      month: "",
      year: "",
      sortBy: "",
      sortOrder: "",
    }),
    queryFn: () =>
      listReimbursements({
        page: 1,
        perPage: 20,
        status: "",
        employee: employeeId,
        month: "",
        year: "",
        sortBy: "",
        sortOrder: "",
      }),
  });

  const updateEmployeeMutation = useMutation({
    mutationFn: async ({ values, avatarFile }: { values: EmployeeFormValues; avatarFile: File | null }) => {
      const updatedEmployee = await updateEmployee(employeeId, values);
      if (!avatarFile) {
        return updatedEmployee;
      }

      return uploadEmployeeAvatar(employeeId, avatarFile);
    },
    onSuccess: async () => {
      setPendingAvatarFile(null);
      setIsEditing(false);
      await queryClient.invalidateQueries({ queryKey: employeesKeys.detail(employeeId) });
      await queryClient.invalidateQueries({ queryKey: employeesKeys.all });
    },
  });

  const createSalaryMutation = useMutation({
    mutationFn: (values: SalaryFormValues) => createSalary(employeeId, values),
    onSuccess: async () => {
      salaryForm.reset({
        base_salary: 0,
        allowances: "",
        deductions: "",
        effective_date: "",
      });
      setIsSalaryModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: compensationKeys.currentSalary(employeeId) });
      await queryClient.invalidateQueries({ queryKey: compensationKeys.salaries(employeeId) });
    },
  });

  const createBonusMutation = useMutation({
    mutationFn: (values: BonusFormValues) => createBonus(employeeId, values),
    onSuccess: async () => {
      resetBonusForm(bonusForm);
      setIsBonusModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: compensationKeys.bonuses(employeeId) });
    },
  });

  const updateBonusMutation = useMutation({
    mutationFn: ({ bonusId, values }: { bonusId: string; values: BonusFormValues }) => updateBonus(bonusId, values),
    onSuccess: async () => {
      setEditingBonus(null);
      resetBonusForm(bonusForm);
      setIsBonusModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: compensationKeys.bonuses(employeeId) });
    },
  });

  const deleteBonusMutation = useMutation({
    mutationFn: deleteBonus,
    onSuccess: async (_, bonusId) => {
      if (editingBonus?.id === bonusId) {
        setEditingBonus(null);
        resetBonusForm(bonusForm);
      }
      setBonusToDelete(null);
      await queryClient.invalidateQueries({ queryKey: compensationKeys.bonuses(employeeId) });
    },
  });

  const approveBonusMutation = useMutation({
    mutationFn: approveBonus,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: compensationKeys.bonuses(employeeId) });
    },
  });

  const rejectBonusMutation = useMutation({
    mutationFn: rejectBonus,
    onSuccess: async () => {
      setBonusToReject(null);
      await queryClient.invalidateQueries({ queryKey: compensationKeys.bonuses(employeeId) });
    },
  });

  const employee = employeeQuery.data;
  const isOwnProfile = employee?.user_id != null && employee.user_id === session?.user.id;

  if (employeeQuery.isLoading) {
    return (
      <Card className="space-y-4 p-8">
        <Skeleton className="h-8 w-56 rounded-lg" />
        <Skeleton className="h-5 w-80 rounded-lg" />
        <Skeleton className="h-32 rounded-lg" />
      </Card>
    );
  }

  if (employeeQuery.error instanceof Error || !employee) {
    return <Card className="p-8 text-error">{employeeQuery.error instanceof Error ? employeeQuery.error.message : "Karyawan tidak ditemukan"}</Card>;
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3">
        <Link className={`col-span-2 justify-self-start ${backLinkClass}`} to="/hris/employees">
          <ArrowLeft className="h-4 w-4" />
          Karyawan
        </Link>
        <ProtectedAvatar
          alt={employee.full_name}
          avatarUrl={employee.avatar_url}
          className="h-14 w-14"
        />
        <PageHeader
          description={[employee.position, employee.department || "Tanpa departemen", employee.email].filter(Boolean).join(" · ")}
          title={employee.full_name}
        >
          <PermissionGate permission={permissions.hrisSalaryView}>
            <ExportButton
              endpoint={`/hris/employees/${employeeId}/export`}
              filename={`employee-${employeeId}`}
              formats={["pdf"]}
            />
          </PermissionGate>
          <PermissionGate permission={permissions.hrisEmployeeEdit}>
            <Button onClick={() => setIsEditing(true)}>Edit profil</Button>
          </PermissionGate>
        </PageHeader>
      </div>

      <EmployeeForm
        avatarFile={pendingAvatarFile}
        defaultValues={toEmployeeFormValues(employee)}
        departments={departmentsQuery.data ?? []}
        description="Perbarui data profil karyawan tanpa meninggalkan halaman detail."
        emailLocked={Boolean(employee.user_id)}
        existingAvatarPath={employee.avatar_url}
        isOpen={isEditing}
        isSubmitting={updateEmployeeMutation.isPending}
        onAvatarFileChange={setPendingAvatarFile}
        onCancel={() => {
          setPendingAvatarFile(null);
          setIsEditing(false);
        }}
        onSubmit={(values) => updateEmployeeMutation.mutate({ values, avatarFile: pendingAvatarFile })}
        submitLabel="Simpan perubahan"
        title="Edit karyawan"
      />

      <ViewTabs
        label="Data karyawan"
        onChange={setTab}
        options={[
          { value: "profile", label: "Profil" },
          { value: "salary", label: "Gaji" },
          { value: "bonus", label: "Bonus" },
          { value: "reimbursements", label: "Reimbursement" },
          ...(hasPermission(permissions.hrisContractView) ? [{ value: "contracts" as const, label: "Kontrak" }] : []),
        ]}
        value={tab}
      />

      {tab === "profile" ? <ProfileTab employee={employee} /> : null}

      {tab === "salary" ? (
        hasPermission(permissions.hrisSalaryView) || isOwnProfile ? (
          <SalaryTab
            createMutation={createSalaryMutation}
            currentSalary={salaryHistoryQuery.data?.[0]}
            currentSalaryError={salaryHistoryQuery.error}
            form={salaryForm}
            history={salaryHistoryQuery.data ?? []}
            isLoading={salaryHistoryQuery.isLoading}
            isModalOpen={isSalaryModalOpen}
            onModalOpenChange={setIsSalaryModalOpen}
            payslipEmployeeId={
              hasPermission(permissions.hrisPayslipView) && hasPermission(permissions.hrisSalaryView)
                ? employeeId
                : null
            }
          />
        ) : (
          <Card className="p-6 text-sm text-muted-foreground">Anda tidak punya akses melihat data salary.</Card>
        )
      ) : null}

      {tab === "bonus" ? (
        hasPermission(permissions.hrisBonusView) || isOwnProfile ? (
          <BonusTab
            approveMutation={approveBonusMutation}
            bonuses={bonusesQuery.data ?? []}
            bonusForm={bonusForm}
            createMutation={createBonusMutation}
            deleteMutation={deleteBonusMutation}
            editingBonus={editingBonus}
            isModalOpen={isBonusModalOpen}
            rejectMutation={rejectBonusMutation}
            bonusToDelete={bonusToDelete}
            bonusToReject={bonusToReject}
            setEditingBonus={setEditingBonus}
            setBonusToDelete={setBonusToDelete}
            setBonusToReject={setBonusToReject}
            setIsModalOpen={setIsBonusModalOpen}
            updateMutation={updateBonusMutation}
          />
        ) : (
          <Card className="p-6 text-sm text-muted-foreground">Anda tidak punya akses melihat data bonus.</Card>
        )
      ) : null}

      {tab === "contracts" && hasPermission(permissions.hrisContractView) ? (
        <EmployeeContractsCard employeeId={employeeId} />
      ) : null}

      {tab === "reimbursements" ? (
        <ReimbursementsTab
          employeeName={employee.full_name}
          error={reimbursementsQuery.error}
          items={reimbursementsQuery.data?.items ?? []}
          loading={reimbursementsQuery.isLoading}
        />
      ) : null}
    </div>
  );
}

function ProfileTab({ employee }: { employee: Employee }) {
  const items = [
    { label: "Tipe kepegawaian", value: employee.position || "-" },
    { label: "Telepon", value: employee.phone || "-" },
    { label: "Departemen", value: employee.department || "-" },
    { label: "Status", value: employee.employment_status },
    { label: "Tanggal bergabung", value: formatCalendarDate(employee.date_joined) },
    { label: "Kontak darurat", value: employee.emergency_contact || "-" },
    { label: "Nomor rekening", value: employee.bank_account_number || "-" },
    { label: "Nama bank / E-Wallet", value: employee.bank_name || "-" },
    { label: "Profil LinkedIn", value: employee.linkedin_profile || "-" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Card className="p-5">
          <SectionHeading title="Data umum" />
          <DetailList className="mt-4">
            {items.map((item) => (
              <DetailItem
                key={item.label}
                label={item.label}
                value={item.label === "Status" ? <StatusBadge status={item.value} variant="employee-status" /> : item.value}
              />
            ))}
          </DetailList>
        </Card>

        <Card className="p-5">
          <SectionHeading title="Alamat dan akses" />
          <DetailList className="mt-4">
            <DetailItem label="Alamat" stacked value={employee.address || "Belum ada alamat yang tercatat."} />
            <DetailItem
              label="Kunci SSH"
              stacked
              value={
                employee.ssh_keys ? (
                  <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-muted p-3 font-mono text-xs font-normal text-text-primary">
                    {employee.ssh_keys}
                  </pre>
                ) : (
                  "Belum ada SSH key yang tercatat."
                )
              }
            />
          </DetailList>
        </Card>
      </div>

      <HRProfileSection employeeId={employee.id} />
    </div>
  );
}

function SalaryTab({
  currentSalary,
  currentSalaryError,
  history,
  isLoading,
  form,
  createMutation,
  isModalOpen,
  onModalOpenChange,
  payslipEmployeeId,
}: {
  currentSalary?: SalaryRecord;
  currentSalaryError: unknown;
  history: SalaryRecord[];
  isLoading: boolean;
  form: ReturnType<typeof useForm<SalaryFormValues>>;
  createMutation: ReturnType<typeof useMutation<SalaryRecord, Error, SalaryFormValues>>;
  isModalOpen: boolean;
  onModalOpenChange: (value: boolean) => void;
  /** Set when the viewer may see payslips (hris:payslip:view + hris:salary:view). */
  payslipEmployeeId: string | null;
}) {
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = form;

  const noCurrentSalary = !isLoading && !currentSalary && !currentSalaryError;

  return (
    <div className="space-y-6">
      <div className="stat-strip">
        <SalaryMetric
          label="Gaji saat ini (bersih)"
          value={currentSalary ? formatIDR(currentSalary.net_salary) : noCurrentSalary ? "Belum ada data salary" : "Memuat..."}
        />
        {currentSalary ? (
          <>
            <SalaryMetric label="Gaji pokok" value={formatIDR(currentSalary.base_salary)} />
            <SalaryMetric label="Tunjangan" value={formatIDR(sumAmountMap(currentSalary.allowances))} />
            <SalaryMetric label="Potongan" value={formatIDR(sumAmountMap(currentSalary.deductions))} />
          </>
        ) : null}
      </div>

      {payslipEmployeeId ? <PayslipStatusCard employeeId={payslipEmployeeId} /> : null}

      <Card className="p-5">
        <SectionHeading title="Riwayat gaji">
          <PermissionGate permission={permissions.hrisSalaryCreate}>
            <Button onClick={() => onModalOpenChange(true)} size="sm" type="button">
              <Plus className="h-4 w-4" />
              Tambah gaji
            </Button>
          </PermissionGate>
        </SectionHeading>
        <div className="mt-4 divide-y divide-border">
          {history.length === 0 ? (
            <EmptyState
              className="border-border/70"
              description="Riwayat gaji muncul di sini setelah data gaji pertama disimpan."
              icon={CircleDollarSign}
              title="Belum ada riwayat gaji"
            />
          ) : (
            history.map((item) => (
              <div className="py-3 first:pt-0 last:pb-0" key={item.id}>
                <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-sm font-semibold">{formatIDR(item.net_salary)}</p>
                    <p className="text-xs text-muted-foreground">Berlaku mulai {formatCalendarDate(item.effective_date)}</p>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    Pokok {formatIDR(item.base_salary)} · Allowances {formatIDR(sumAmountMap(item.allowances))} · Deductions {formatIDR(sumAmountMap(item.deductions))}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <FormModal
        isLoading={createMutation.isPending}
        isOpen={isModalOpen}
        onClose={() => onModalOpenChange(false)}
        onSubmit={handleSubmit((values) => createMutation.mutate(values))}
        size="md"
        submitLabel="Tambah gaji"
        title="Tambah data gaji"
        subtitle="Simpan komponen gaji terbaru dan tanggal berlakunya."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field error={errors.base_salary?.message} label="Gaji pokok" required>
            <Controller
              control={control}
              name="base_salary"
              render={({ field }) => (
                <CurrencyInput
                  onBlur={field.onBlur}
                  onValueChange={field.onChange}
                  ref={field.ref}
                  value={field.value}
                />
              )}
            />
          </Field>
          <Field error={errors.effective_date?.message} label="Tanggal efektif" required>
            <Input {...register("effective_date")} type="date" />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            error={errors.allowances?.message}
            hint="Format per baris: Transport: Rp 500.000"
            label="Tunjangan"
          >
            <textarea
              className="min-h-28 w-full rounded-lg border border-border-strong bg-input px-3 py-2 text-sm outline-none transition-all duration-150 placeholder:text-text-tertiary focus:border-module focus:shadow-field"
              {...register("allowances")}
            />
          </Field>
          <Field
            error={errors.deductions?.message}
            hint="Format per baris: BPJS: Rp 250.000"
            label="Potongan"
          >
            <textarea
              className="min-h-28 w-full rounded-lg border border-border-strong bg-input px-3 py-2 text-sm outline-none transition-all duration-150 placeholder:text-text-tertiary focus:border-module focus:shadow-field"
              {...register("deductions")}
            />
          </Field>
        </div>
      </FormModal>
    </div>
  );
}

function BonusTab({
  bonuses,
  bonusForm,
  createMutation,
  updateMutation,
  deleteMutation,
  approveMutation,
  rejectMutation,
  editingBonus,
  isModalOpen,
  bonusToDelete,
  bonusToReject,
  setEditingBonus,
  setBonusToDelete,
  setBonusToReject,
  setIsModalOpen,
}: {
  bonuses: BonusRecord[];
  bonusForm: ReturnType<typeof useForm<BonusFormValues>>;
  createMutation: ReturnType<typeof useMutation<BonusRecord, Error, BonusFormValues>>;
  updateMutation: ReturnType<typeof useMutation<BonusRecord, Error, { bonusId: string; values: BonusFormValues }>>;
  deleteMutation: ReturnType<typeof useMutation<{ message: string }, Error, string>>;
  approveMutation: ReturnType<typeof useMutation<BonusRecord, Error, string>>;
  rejectMutation: ReturnType<typeof useMutation<BonusRecord, Error, string>>;
  editingBonus: BonusRecord | null;
  setEditingBonus: (bonus: BonusRecord | null) => void;
  isModalOpen: boolean;
  bonusToDelete: BonusRecord | null;
  bonusToReject: BonusRecord | null;
  setBonusToDelete: (bonus: BonusRecord | null) => void;
  setBonusToReject: (bonus: BonusRecord | null) => void;
  setIsModalOpen: (value: boolean) => void;
}) {
  const { hasPermission } = useRBAC();
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = bonusForm;

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionHeading title="Riwayat bonus">
          {hasPermission(permissions.hrisBonusCreate) || (Boolean(editingBonus) && hasPermission(permissions.hrisBonusEdit)) ? (
            <Button
              onClick={() => {
                setEditingBonus(null);
                resetBonusForm(bonusForm);
                setIsModalOpen(true);
              }}
              size="sm"
              type="button"
            >
              <Plus className="h-4 w-4" />
              Tambah bonus
            </Button>
          ) : null}
        </SectionHeading>
        <div className="mt-4 divide-y divide-border">
          {bonuses.length === 0 ? (
            <EmptyState
              className="border-border/70"
              description="Riwayat bonus muncul di sini setelah bonus pertama ditambahkan."
              icon={Gift}
              title="Belum ada riwayat bonus"
            />
          ) : (
            bonuses.map((bonus) => (
              <div className="py-3 first:pt-0 last:pb-0" key={bonus.id}>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold">{formatIDR(bonus.amount)}</p>
                      <StatusBadge status={bonus.approval_status} />
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">{bonus.reason}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Periode {bonus.period_month}/{bonus.period_year}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    <PermissionGate permission={permissions.hrisBonusEdit}>
                      {bonus.approval_status === "pending" ? (
                        <>
                          <Button
                            onClick={() => {
                              setEditingBonus(bonus);
                              bonusForm.reset({
                                amount: bonus.amount,
                                reason: bonus.reason,
                                period_month: bonus.period_month,
                                period_year: bonus.period_year,
                              });
                              setIsModalOpen(true);
                            }}
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            Edit
                          </Button>
                          <Button
                            disabled={deleteMutation.isPending}
                            onClick={() => setBonusToDelete(bonus)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            Hapus
                          </Button>
                        </>
                      ) : null}
                    </PermissionGate>

                    <PermissionGate permission={permissions.hrisBonusApprove}>
                      {bonus.approval_status === "pending" ? (
                      <div className="flex gap-3">
                        <Button
                          disabled={approveMutation.isPending}
                          onClick={() => approveMutation.mutate(bonus.id)}
                          size="sm"
                          variant="outline"
                        >
                          Setujui
                        </Button>
                        <Button
                          disabled={rejectMutation.isPending}
                          onClick={() => setBonusToReject(bonus)}
                          size="sm"
                          variant="ghost"
                        >
                          Tolak
                        </Button>
                      </div>
                      ) : null}
                    </PermissionGate>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      <FormModal
        isLoading={createMutation.isPending || updateMutation.isPending}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingBonus(null);
          resetBonusForm(bonusForm);
        }}
        onSubmit={handleSubmit((values) => {
          if (editingBonus) {
            updateMutation.mutate({ bonusId: editingBonus.id, values });
            return;
          }
          createMutation.mutate(values);
        })}
        size="md"
        submitLabel={editingBonus ? "Simpan bonus" : "Tambah bonus"}
        title={editingBonus ? "Edit bonus" : "Tambah bonus"}
        subtitle="Isi nominal, alasan, dan periode pembayaran sebelum disetujui."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field error={errors.amount?.message} label="Jumlah" required>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <CurrencyInput
                  onBlur={field.onBlur}
                  onValueChange={field.onChange}
                  ref={field.ref}
                  value={field.value}
                />
              )}
            />
          </Field>
          <Field error={errors.reason?.message} label="Alasan" required>
            <Input {...register("reason")} placeholder="Performa peluncuran project" />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field error={errors.period_month?.message} label="Bulan periode">
            <Input {...register("period_month", { valueAsNumber: true })} max={12} min={1} type="number" />
          </Field>
          <Field error={errors.period_year?.message} label="Tahun periode">
            <Input {...register("period_year", { valueAsNumber: true })} max={2100} min={2000} type="number" />
          </Field>
        </div>
      </FormModal>

      <ConfirmDialog
        confirmLabel="Hapus bonus"
        description={bonusToDelete ? `Bonus "${bonusToDelete.reason}" yang masih menunggu akan dihapus.` : ""}
        isLoading={deleteMutation.isPending}
        isOpen={Boolean(bonusToDelete)}
        onClose={() => setBonusToDelete(null)}
        onConfirm={() => {
          if (bonusToDelete) {
            deleteMutation.mutate(bonusToDelete.id);
          }
        }}
        title={bonusToDelete ? `Hapus bonus ${bonusToDelete.reason}?` : "Hapus bonus?"}
      />

      <ConfirmDialog
        confirmLabel="Tolak bonus"
        description={bonusToReject ? `Bonus "${bonusToReject.reason}" akan ditandai ditolak.` : ""}
        isLoading={rejectMutation.isPending}
        isOpen={Boolean(bonusToReject)}
        onClose={() => setBonusToReject(null)}
        onConfirm={() => {
          if (bonusToReject) {
            rejectMutation.mutate(bonusToReject.id);
          }
        }}
        title={bonusToReject ? `Tolak bonus ${bonusToReject.reason}?` : "Tolak bonus?"}
      />
    </div>
  );
}

function ReimbursementsTab({
  employeeName,
  error,
  items,
  loading,
}: {
  employeeName: string;
  error: Error | null;
  items: Reimbursement[];
  loading: boolean;
}) {
  const columns: Array<DataTableColumn<Reimbursement>> = [
    {
      id: "title",
      header: "Judul",
      accessor: "title",
      sortable: true,
      cell: (item) => (
        <div className="space-y-1">
          <p className="font-semibold text-text-primary">{item.title}</p>
          <p className="text-sm text-text-secondary">{item.category}</p>
        </div>
      ),
    },
    {
      id: "amount",
      header: "Nominal",
      accessor: "amount",
      numeric: true,
      align: "right",
      sortable: true,
      cell: (item) => <span className="tabular-nums">{formatIDR(item.amount)}</span>,
    },
    {
      id: "date",
      header: "Tanggal transaksi",
      accessor: "transaction_date",
      sortable: true,
      cell: (item) => formatCalendarDate(item.transaction_date),
    },
    {
      id: "status",
      header: "Status",
      accessor: "status",
      sortable: true,
      cell: (item) => <StatusBadge status={item.status} variant="reimbursement-status" />,
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (item) => (
        <Link
          className={buttonVariants({ size: "sm", variant: "outline" })}
          params={{ reimbursementId: item.id }}
          to="/hris/reimbursements/$reimbursementId"
        >
          Buka
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <SectionHeading description={`Semua pengajuan reimbursement ${employeeName}.`} title="Riwayat reimbursement" />

      {error ? (
        <p className="text-sm text-text-secondary">Anda tidak memiliki akses untuk melihat reimbursement karyawan lain.</p>
      ) : (
        <DataTable
          columns={columns}
          data={items}
          emptyDescription="Karyawan ini belum pernah mengajukan reimbursement."
          emptyTitle="Reimbursement tidak ditemukan"
          getRowId={(item) => item.id}
          loading={loading}
        />
      )}
    </div>
  );
}

function SalaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4">
      <p className="text-sm text-text-secondary">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-[-0.01em] text-text-primary">{value}</p>
    </div>
  );
}

function Field({
  label,
  error,
  hint,
  required,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">
        {label}
        {required ? <span className="ml-0.5 text-priority-high">*</span> : null}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="text-sm text-error">{error}</p> : null}
    </div>
  );
}

function toEmployeeFormValues(employee: Employee): EmployeeFormValues {
  return {
    full_name: employee.full_name,
    email: employee.email,
    phone: employee.phone ?? "",
    position: employee.position,
    department: employee.department ?? "",
    date_joined: extractDateInputValue(employee.date_joined),
    employment_status: employee.employment_status,
    address: employee.address ?? "",
    emergency_contact: employee.emergency_contact ?? "",
    avatar_url: employee.avatar_url ?? "",
    bank_account_number: employee.bank_account_number ?? "",
    bank_name: employee.bank_name ?? "",
    linkedin_profile: employee.linkedin_profile ?? "",
    ssh_keys: employee.ssh_keys ?? "",
  };
}

function sumAmountMap(values: Record<string, number>) {
  return Object.values(values).reduce((total, amount) => total + amount, 0);
}

function resetBonusForm(form: Pick<ReturnType<typeof useForm<BonusFormValues>>, "reset">) {
  form.reset({
    amount: 0,
    reason: "",
    period_month: new Date().getMonth() + 1,
    period_year: new Date().getFullYear(),
  });
}

