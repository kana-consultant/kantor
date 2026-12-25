import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { AuthField, AuthNotice, AuthShell, authLinkClass } from "@/components/auth/auth-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { getDefaultAuthorizedPath } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { forgotPassword, getAuthPublicOptions, getValidStoredSession } from "@/services/auth";

const forgotPasswordSchema = z.object({
  email: z.email("Email wajib valid"),
});

type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export const Route = createFileRoute("/forgot-password")({
  beforeLoad: async () => {
    const session = getValidStoredSession();
    if (session?.tokens.access_token) {
      throw redirect({
        to: getDefaultAuthorizedPath(session),
      });
    }
  },
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const authPublicOptionsQuery = useQuery({
    queryKey: ["auth", "public-options"],
    queryFn: getAuthPublicOptions,
    retry: false,
    staleTime: 60_000,
  });
  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: "",
    },
  });

  const forgotPasswordMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: forgotPassword,
  });

  const submitForm = handleSubmit((values) => {
    forgotPasswordMutation.mutate(values);
  });

  const submitted = forgotPasswordMutation.isSuccess;
  const emailValue = watch("email");
  const isForgotPasswordEnabled = authPublicOptionsQuery.data?.forgot_password_enabled ?? false;

  return (
    <AuthShell
      description="Masukkan email akun Anda. Jika email ditemukan pada tenant ini, kami akan mengirim link reset kata sandi."
      footer={
        <>
          Ingat kata sandi Anda?{" "}
          <Link className={authLinkClass} to="/login">
            Masuk
          </Link>
        </>
      }
      title="Lupa kata sandi"
    >
      {authPublicOptionsQuery.isLoading ? (
        <AuthNotice tone="neutral">Memuat konfigurasi tenant...</AuthNotice>
      ) : !isForgotPasswordEnabled ? (
        <div className="space-y-5">
          <AuthNotice tone="warning">Tenant ini belum mengaktifkan reset kata sandi via email.</AuthNotice>
          <Link className={cn(buttonVariants(), "h-10 w-full")} to="/login">
            Kembali ke login
          </Link>
        </div>
      ) : submitted ? (
        <div className="space-y-5">
          <AuthNotice tone="success">
            Link reset telah diproses untuk <span className="font-semibold">{emailValue}</span> jika akun tersebut ada pada tenant ini.
          </AuthNotice>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button className="h-10" onClick={() => forgotPasswordMutation.reset()} type="button" variant="outline">
              Kirim ulang
            </Button>
            <Link className={cn(buttonVariants(), "h-10")} to="/login">
              Kembali ke login
            </Link>
          </div>
        </div>
      ) : (
        <form className="space-y-5" noValidate onSubmit={submitForm}>
          <AuthField
            autoComplete="email"
            error={errors.email?.message}
            id="email"
            label="Email"
            placeholder="nama@company.com"
            type="email"
            {...register("email")}
          />

          {forgotPasswordMutation.error instanceof ApiError ? (
            <AuthNotice tone="error">{forgotPasswordMutation.error.message}</AuthNotice>
          ) : null}

          <Button className="h-10 w-full" disabled={forgotPasswordMutation.isPending} type="submit">
            {forgotPasswordMutation.isPending ? "Memproses..." : "Kirim link reset"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
