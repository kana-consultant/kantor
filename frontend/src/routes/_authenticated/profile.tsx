import { useRef, useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { Camera, KeyRound, Pencil, Save, X } from "lucide-react";
import { z } from "zod";

import { DetailList, SectionHeading } from "@/components/shared/detail-list";
import { PageHeader } from "@/components/shared/page-header";
import { TokenManagerCard } from "@/components/personal-access-tokens/token-manager-card";
import { FormModal } from "@/components/shared/form-modal";
import { ProtectedAvatar } from "@/components/shared/protected-avatar";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api-client";
import { formatCalendarDate } from "@/lib/date";
import { changePassword, ensureAuthenticated, logout } from "@/services/auth";
import { changeEmail, getProfile, profileKeys, updateProfile, uploadProfileAvatar } from "@/services/profile";
import { toast } from "@/stores/toast-store";

const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Kata sandi saat ini wajib diisi"),
    new_password: z.string().min(8, "Kata sandi baru minimal 8 karakter"),
    confirm_password: z.string().min(1, "Konfirmasi kata sandi wajib diisi"),
  })
  .refine((values) => values.new_password === values.confirm_password, {
    message: "Konfirmasi kata sandi harus sama dengan kata sandi baru",
    path: ["confirm_password"],
  });

type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;

const changeEmailSchema = z.object({
  email: z.string().email("Email tidak valid").min(1, "Email wajib diisi"),
  password: z.string().min(1, "Kata sandi wajib diisi untuk konfirmasi"),
});

type ChangeEmailFormValues = z.infer<typeof changeEmailSchema>;

export const Route = createFileRoute("/_authenticated/profile")({
  beforeLoad: async () => {
    const session = await ensureAuthenticated();
    if (!session) {
      throw new Error("Belum masuk");
    }
  },
  component: ProfilePage,
});

function ProfilePage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user, roleLabels, roleSummary } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const profileQuery = useQuery({
    queryKey: profileKeys.me,
    queryFn: getProfile,
  });

  const [form, setForm] = useState({
    full_name: "",
    phone: "",
    address: "",
    emergency_contact: "",
    avatar_url: "",
    bank_account_number: "",
    bank_name: "",
    linkedin_profile: "",
    ssh_keys: "",
  });

  const mutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: (values: typeof form) =>
      updateProfile({
        full_name: values.full_name,
        phone: values.phone || null,
        address: values.address || null,
        emergency_contact: values.emergency_contact || null,
        avatar_url: values.avatar_url || null,
        bank_account_number: values.bank_account_number || null,
        bank_name: values.bank_name || null,
        linkedin_profile: values.linkedin_profile || null,
        ssh_keys: values.ssh_keys || null,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: profileKeys.me });
      setIsEditing(false);
    },
  });

  const {
    register: registerPasswordField,
    handleSubmit: submitPasswordForm,
    reset: resetPasswordForm,
    formState: { errors: passwordErrors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      current_password: "",
      new_password: "",
      confirm_password: "",
    },
  });

  const changePasswordMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: (values: ChangePasswordFormValues) =>
      changePassword({
        current_password: values.current_password,
        new_password: values.new_password,
      }),
    onSuccess: async () => {
      setIsPasswordModalOpen(false);
      resetPasswordForm();
      toast.success(
        "Kata sandi berhasil diubah",
        "Silakan login ulang. Semua sesi aktif sudah dicabut.",
      );
      await logout();
      await navigate({ to: "/login" });
    },
  });

  const {
    register: registerEmailField,
    handleSubmit: submitEmailForm,
    reset: resetEmailForm,
    formState: { errors: emailErrors },
  } = useForm<ChangeEmailFormValues>({
    resolver: zodResolver(changeEmailSchema),
    defaultValues: { email: "", password: "" },
  });

  const changeEmailMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: (values: ChangeEmailFormValues) => changeEmail(values),
    onSuccess: async () => {
      setIsEmailModalOpen(false);
      resetEmailForm();
      toast.success("Email berhasil diubah");
      await queryClient.invalidateQueries({ queryKey: profileKeys.me });
      await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
    },
  });

  const avatarMutation = useMutation({
    mutationFn: (file: File) => uploadProfileAvatar(file),
    onSuccess: async () => {
      toast.success("Foto profil berhasil diubah");
      await queryClient.invalidateQueries({ queryKey: profileKeys.me });
      await queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Gagal mengupload foto");
    },
  });

  function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      avatarMutation.mutate(file);
    }
    e.target.value = "";
  }

  function closeEmailModal() {
    if (changeEmailMutation.isPending) return;
    setIsEmailModalOpen(false);
    changeEmailMutation.reset();
    resetEmailForm();
  }

  const employee = profileQuery.data;

  function startEditing() {
    if (!employee) return;
    setForm({
      full_name: employee.full_name,
      phone: employee.phone ?? "",
      address: employee.address ?? "",
      emergency_contact: employee.emergency_contact ?? "",
      avatar_url: employee.avatar_url ?? "",
      bank_account_number: employee.bank_account_number ?? "",
      bank_name: employee.bank_name ?? "",
      linkedin_profile: employee.linkedin_profile ?? "",
      ssh_keys: employee.ssh_keys ?? "",
    });
    setIsEditing(true);
  }

  function closePasswordModal() {
    if (changePasswordMutation.isPending) {
      return;
    }

    setIsPasswordModalOpen(false);
    changePasswordMutation.reset();
    resetPasswordForm();
  }

  if (profileQuery.isLoading) {
    return (
      <div className="flex items-center justify-center p-20">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        description="Kelola informasi pribadi Anda"
        title="Profil Saya"
      >
        {!isEditing ? (
          <div className="flex w-full md:w-auto">
            <Button className="w-full md:w-auto" variant="outline" size="sm" onClick={startEditing}>
              <Pencil className="h-4 w-4" />
              Edit Profil
            </Button>
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
            <Button className="w-full sm:w-auto" variant="outline" size="sm" onClick={() => setIsEditing(false)}>
              <X className="h-4 w-4" />
              Batal
            </Button>
            <Button className="w-full sm:w-auto" size="sm" onClick={() => mutation.mutate(form)} disabled={mutation.isPending}>
              <Save className="h-4 w-4" />
              Simpan
            </Button>
          </div>
        )}
      </PageHeader>

      {mutation.isError && (
        <div className="rounded-lg bg-error-light p-3 text-sm text-error" role="alert">
          Gagal menyimpan perubahan. Silakan coba lagi.
        </div>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-4">
          <button
            aria-label="Ganti foto profil"
            className="group relative shrink-0 rounded-full focus-visible:shadow-focus focus-visible:outline-none"
            disabled={avatarMutation.isPending}
            onClick={() => avatarInputRef.current?.click()}
            type="button"
          >
            <ProtectedAvatar
              alt={employee?.full_name ?? user?.full_name ?? ""}
              avatarUrl={employee?.avatar_url ?? user?.avatar_url}
              className="h-16 w-16"
            />
            <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-text-secondary transition-colors duration-150 group-hover:text-text-primary">
              <Camera aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
          </button>
          <input accept="image/*" className="hidden" onChange={handleAvatarChange} ref={avatarInputRef} type="file" />
          <div className="min-w-0 flex-1 basis-48">
            {isEditing ? (
              <Input
                aria-label="Nama lengkap"
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                placeholder="Nama lengkap"
                value={form.full_name}
              />
            ) : (
              <h2 className="break-words text-lg font-semibold text-text-primary">{employee?.full_name ?? user?.full_name}</h2>
            )}
            <p className="mt-0.5 text-sm text-text-secondary">{employee?.position ?? "Belum Ditentukan"}</p>
          </div>
          {employee ? <StatusBadge status={employee.employment_status} variant="employee-status" /> : null}
        </div>

        <DetailList className="mt-5 border-t border-border pt-4">
          <ProfileRow label="Email">
            <span className="break-all">{user?.email ?? "-"}</span>
            <button
              className="ml-3 rounded font-medium text-module hover:underline focus-visible:shadow-focus focus-visible:outline-none"
              onClick={() => setIsEmailModalOpen(true)}
              type="button"
            >
              Ganti
            </button>
          </ProfileRow>
          <ProfileRow label="Role">{roleLabels.join(", ") || roleSummary || "-"}</ProfileRow>
          <ProfileRow label="Departemen">{employee?.department ?? "-"}</ProfileRow>
          <ProfileRow label="Tanggal Bergabung">
            {employee?.date_joined ? formatCalendarDate(employee.date_joined) : "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.phone}
            isEditing={isEditing}
            label="Telepon"
            onEdit={(v) => setForm((f) => ({ ...f, phone: v }))}
            placeholder="+62..."
          >
            {employee?.phone ? formatPhone(employee.phone) : "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.bank_name}
            isEditing={isEditing}
            label="Bank / E-Wallet"
            onEdit={(v) => setForm((f) => ({ ...f, bank_name: v }))}
            placeholder="BCA, BRI, OVO, GoPay, DANA"
          >
            {employee?.bank_name || "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.bank_account_number}
            isEditing={isEditing}
            label="Nomor Rekening"
            onEdit={(v) => setForm((f) => ({ ...f, bank_account_number: v }))}
            placeholder="Nomor rekening atau akun e-wallet"
          >
            {employee?.bank_account_number || "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.emergency_contact}
            isEditing={isEditing}
            label="Kontak darurat"
            onEdit={(v) => setForm((f) => ({ ...f, emergency_contact: v }))}
            placeholder="Nama - Nomor telepon"
          >
            {employee?.emergency_contact || "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.linkedin_profile}
            isEditing={isEditing}
            label="Profil LinkedIn"
            onEdit={(v) => setForm((f) => ({ ...f, linkedin_profile: v }))}
            placeholder="https://linkedin.com/in/username"
          >
            <span className="break-all">{employee?.linkedin_profile || "-"}</span>
          </ProfileRow>
          <ProfileRow
            editValue={form.address}
            isEditing={isEditing}
            label="Alamat"
            onEdit={(v) => setForm((f) => ({ ...f, address: v }))}
            placeholder="Alamat tempat tinggal"
            rows={3}
          >
            {employee?.address || "-"}
          </ProfileRow>
          <ProfileRow
            editValue={form.ssh_keys}
            isEditing={isEditing}
            label="Kunci SSH"
            mono
            onEdit={(v) => setForm((f) => ({ ...f, ssh_keys: v }))}
            placeholder="Tempel public key SSH. Jika lebih dari satu, pisahkan per baris."
            rows={6}
          >
            {employee?.ssh_keys ? (
              <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-muted p-3 font-mono text-xs font-normal">{employee.ssh_keys}</pre>
            ) : (
              "-"
            )}
          </ProfileRow>
        </DetailList>
      </Card>

      <Card className="p-5">
        <SectionHeading description="Setelah kata sandi diganti, Anda akan diminta login ulang." title="Keamanan akun">
          <Button onClick={() => setIsPasswordModalOpen(true)} size="sm" type="button" variant="outline">
            <KeyRound className="h-4 w-4" />
            Ganti kata sandi
          </Button>
        </SectionHeading>
      </Card>

      <TokenManagerCard />

      <FormModal
        error={changePasswordMutation.error instanceof ApiError ? changePasswordMutation.error.message : null}
        isLoading={changePasswordMutation.isPending}
        isOpen={isPasswordModalOpen}
        onClose={closePasswordModal}
        onSubmit={submitPasswordForm((values) => changePasswordMutation.mutate(values))}
        size="md"
        submitLabel="Simpan kata sandi baru"
        subtitle="Gunakan kata sandi baru yang kuat. Sistem akan mencabut semua sesi aktif setelah perubahan berhasil."
        title="Ganti kata sandi"
      >
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-text-primary" htmlFor="current_password">
            Kata sandi saat ini<span className="ml-0.5 text-priority-high">*</span>
          </label>
          <Input
            id="current_password"
            autoComplete="current-password"
            placeholder="Masukkan kata sandi saat ini"
            type="password"
            {...registerPasswordField("current_password")}
          />
          {passwordErrors.current_password ? (
            <p className="text-xs text-error">{passwordErrors.current_password.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-text-primary" htmlFor="new_password">
            Kata sandi baru<span className="ml-0.5 text-priority-high">*</span>
          </label>
          <Input
            id="new_password"
            autoComplete="new-password"
            placeholder="Minimal 8 karakter"
            type="password"
            {...registerPasswordField("new_password")}
          />
          {passwordErrors.new_password ? (
            <p className="text-xs text-error">{passwordErrors.new_password.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-text-primary" htmlFor="confirm_password">
            Konfirmasi kata sandi baru<span className="ml-0.5 text-priority-high">*</span>
          </label>
          <Input
            id="confirm_password"
            autoComplete="new-password"
            placeholder="Ulangi kata sandi baru"
            type="password"
            {...registerPasswordField("confirm_password")}
          />
          {passwordErrors.confirm_password ? (
            <p className="text-xs text-error">{passwordErrors.confirm_password.message}</p>
          ) : null}
        </div>
      </FormModal>

      <FormModal
        error={changeEmailMutation.error instanceof ApiError ? changeEmailMutation.error.message : null}
        isLoading={changeEmailMutation.isPending}
        isOpen={isEmailModalOpen}
        onClose={closeEmailModal}
        onSubmit={submitEmailForm((values) => changeEmailMutation.mutate(values))}
        size="md"
        submitLabel="Simpan Email Baru"
        subtitle="Masukkan email baru dan konfirmasi dengan kata sandi Anda."
        title="Ganti Email"
      >
        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-text-primary" htmlFor="change_email">
            Email Baru<span className="ml-0.5 text-priority-high">*</span>
          </label>
          <Input
            id="change_email"
            autoComplete="email"
            placeholder="email@contoh.com"
            type="email"
            {...registerEmailField("email")}
          />
          {emailErrors.email ? (
            <p className="text-xs text-error">{emailErrors.email.message}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-semibold text-text-primary" htmlFor="email_confirm_password">
            Kata sandi<span className="ml-0.5 text-priority-high">*</span>
          </label>
          <Input
            id="email_confirm_password"
            autoComplete="current-password"
            placeholder="Masukkan kata sandi untuk konfirmasi"
            type="password"
            {...registerEmailField("password")}
          />
          {emailErrors.password ? (
            <p className="text-xs text-error">{emailErrors.password.message}</p>
          ) : null}
        </div>
      </FormModal>
    </div>
  );
}

function formatPhone(phone: string) {
  return /^[+0]/.test(phone) ? phone : `+${phone}`;
}

function ProfileRow({
  children,
  editValue,
  isEditing = false,
  label,
  mono = false,
  onEdit,
  placeholder,
  rows,
}: {
  label: string;
  children: ReactNode;
  isEditing?: boolean;
  editValue?: string;
  onEdit?: (value: string) => void;
  placeholder?: string;
  /** Long text is edited in a text area. */
  rows?: number;
  mono?: boolean;
}) {
  const editable = isEditing && onEdit;
  return (
    <div className="grid gap-x-6 gap-y-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-baseline">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-sm font-medium text-text-primary">
        {!editable ? (
          children
        ) : rows ? (
          <Textarea
            aria-label={label}
            className={mono ? "font-mono text-xs" : undefined}
            onChange={(e) => onEdit(e.target.value)}
            placeholder={placeholder}
            rows={rows}
            value={editValue ?? ""}
          />
        ) : (
          <Input aria-label={label} onChange={(e) => onEdit(e.target.value)} placeholder={placeholder} value={editValue ?? ""} />
        )}
      </dd>
    </div>
  );
}
