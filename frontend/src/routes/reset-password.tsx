import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { AuthField, AuthNotice, AuthShell, authLinkClass } from "@/components/auth/auth-shell";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { getAuthPublicOptions, resetPassword, validateResetPasswordToken } from "@/services/auth";
import { toast } from "@/stores/toast-store";

const searchSchema = z.object({
  token: z.string().trim().min(1, "Token reset wajib ada"),
});

const resetPasswordSchema = z
  .object({
    new_password: z.string().min(8, "Kata sandi minimal 8 karakter"),
    confirmPassword: z.string().min(8, "Konfirmasi kata sandi wajib diisi"),
  })
  .refine((value) => value.new_password === value.confirmPassword, {
    message: "Konfirmasi kata sandi tidak sama",
    path: ["confirmPassword"],
  });

type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

export const Route = createFileRoute("/reset-password")({
  validateSearch: searchSchema,
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const { token } = Route.useSearch();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      new_password: "",
      confirmPassword: "",
    },
  });

  const tokenValidationQuery = useQuery({
    queryKey: ["auth", "reset-password", "validate", token],
    queryFn: () => validateResetPasswordToken(token),
    retry: false,
  });
  const authPublicOptionsQuery = useQuery({
    queryKey: ["auth", "public-options"],
    queryFn: getAuthPublicOptions,
    retry: false,
    staleTime: 60_000,
  });

  const resetPasswordMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: (values: ResetPasswordFormValues) =>
      resetPassword({
        token,
        new_password: values.new_password,
      }),
    onSuccess: (result) => {
      toast.success("Kata sandi berhasil diatur ulang", result.message);
      void navigate({ to: "/login", replace: true });
    },
  });

  const submitForm = handleSubmit((values) => {
    resetPasswordMutation.mutate(values);
  });

  const invalidTokenError = tokenValidationQuery.error instanceof ApiError
    ? tokenValidationQuery.error.message
    : resetPasswordMutation.error instanceof ApiError
      ? resetPasswordMutation.error.message
      : null;

  return (
    <AuthShell
      description="Gunakan link ini untuk membuat kata sandi baru. Link reset hanya berlaku sekali pakai."
      footer={
        <>
          Kembali ke{" "}
          <Link className={authLinkClass} to="/login">
            halaman login
          </Link>
        </>
      }
      title="Reset kata sandi"
    >
      {tokenValidationQuery.isLoading ? (
        <AuthNotice tone="neutral">Memverifikasi link reset...</AuthNotice>
      ) : invalidTokenError ? (
        <div className="space-y-5">
          <AuthNotice tone="error">{invalidTokenError}</AuthNotice>
          {authPublicOptionsQuery.data?.forgot_password_enabled ? (
            <Link className={cn(buttonVariants(), "h-10 w-full")} to="/forgot-password">
              Minta link baru
            </Link>
          ) : null}
        </div>
      ) : (
        <form className="space-y-5" noValidate onSubmit={submitForm}>
          <AuthField
            autoComplete="new-password"
            error={errors.new_password?.message}
            id="new_password"
            label="Kata sandi baru"
            type="password"
            {...register("new_password")}
          />
          <AuthField
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            id="confirm_password"
            label="Ulangi kata sandi baru"
            type="password"
            {...register("confirmPassword")}
          />

          {resetPasswordMutation.error instanceof ApiError ? (
            <AuthNotice tone="error">{resetPasswordMutation.error.message}</AuthNotice>
          ) : null}

          <Button className="h-10 w-full" disabled={resetPasswordMutation.isPending} type="submit">
            {resetPasswordMutation.isPending ? "Memproses..." : "Simpan kata sandi baru"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
