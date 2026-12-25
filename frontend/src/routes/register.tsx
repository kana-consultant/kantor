import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { AuthField, AuthNotice, AuthShell, authLinkClass } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { getDefaultAuthorizedPath } from "@/lib/rbac";
import { getAuthPublicOptions, getValidStoredSession, register } from "@/services/auth";
import { toast } from "@/stores/toast-store";

const registerSchema = z
  .object({
    full_name: z.string().min(3, "Nama lengkap minimal 3 karakter"),
    email: z.email("Email wajib valid"),
    password: z.string().min(8, "Kata sandi minimal 8 karakter"),
    confirmPassword: z.string().min(8, "Konfirmasi kata sandi wajib diisi"),
    registration_code: z.string().min(8, "Kode registrasi wajib diisi"),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Konfirmasi kata sandi tidak sama",
    path: ["confirmPassword"],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export const Route = createFileRoute("/register")({
  beforeLoad: async () => {
    const session = getValidStoredSession();
    if (session?.tokens.access_token) {
      throw redirect({
        to: getDefaultAuthorizedPath(session),
      });
    }

    try {
      const options = await getAuthPublicOptions();
      if (!options.registration_enabled) {
        throw redirect({ to: "/login" });
      }
    } catch (error) {
      if (error instanceof ApiError) {
        throw redirect({ to: "/login" });
      }
      throw error;
    }
  },
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const {
    register: registerField,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: "",
      email: "",
      password: "",
      confirmPassword: "",
      registration_code: "",
    },
  });

  const registerMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: async (values: RegisterFormValues) =>
      register({
        email: values.email,
        password: values.password,
        full_name: values.full_name,
        registration_code: values.registration_code,
      }),
    onSuccess: () => {
      toast.success("Akun berhasil dibuat", "Silakan masuk dengan akun yang baru Anda daftarkan.");
      void navigate({ to: "/login", replace: true });
    },
  });

  const submitForm = handleSubmit((values) => {
    registerMutation.mutate(values);
  });

  return (
    <AuthShell
      description="Minta kode registrasi ke admin kantor kamu."
      footer={
        <>
          Sudah punya akun?{" "}
          <Link className={authLinkClass} to="/login">
            Masuk
          </Link>
        </>
      }
      title="Buat akun"
    >
      <form className="space-y-5" noValidate onSubmit={submitForm}>
        <AuthField
          autoComplete="name"
          error={errors.full_name?.message}
          label="Nama lengkap"
          {...registerField("full_name")}
        />
        <AuthField
          autoComplete="email"
          error={errors.email?.message}
          label="Email"
          placeholder="nama@company.com"
          type="email"
          {...registerField("email")}
        />
        <AuthField
          autoComplete="new-password"
          error={errors.password?.message}
          label="Kata sandi"
          type="password"
          {...registerField("password")}
        />
        <AuthField
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          label="Ulangi kata sandi"
          type="password"
          {...registerField("confirmPassword")}
        />
        <AuthField
          autoComplete="off"
          error={errors.registration_code?.message}
          label="Kode registrasi"
          {...registerField("registration_code")}
        />

        {registerMutation.error instanceof ApiError ? (
          <AuthNotice tone="error">{registerMutation.error.message}</AuthNotice>
        ) : null}

        <Button className="h-10 w-full" disabled={registerMutation.isPending} type="submit">
          {registerMutation.isPending ? "Memproses..." : "Buat akun"}
        </Button>
      </form>
    </AuthShell>
  );
}
