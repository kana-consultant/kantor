import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, redirect } from "@tanstack/react-router";

import { AuthField, AuthNotice, AuthShell, authLinkClass } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { getDefaultAuthorizedPath } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { getAuthPublicOptions, getValidStoredSession, login } from "@/services/auth";
import { useAuthStore } from "@/stores/auth-store";

const loginSchema = z.object({
  email: z.email("Email wajib valid"),
  password: z.string().min(8, "Kata sandi minimal 8 karakter"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect:
      typeof search.redirect === "string" && search.redirect.startsWith("/")
        ? search.redirect
        : undefined,
  }),
  beforeLoad: async () => {
    const session = getValidStoredSession();
    if (session?.tokens.access_token) {
      throw redirect({
        to: getDefaultAuthorizedPath(session),
      });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const search = Route.useSearch();
  const setSession = useAuthStore((state) => state.setSession);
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
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const loginMutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: login,
    onSuccess: (session) => {
      setSession(session);
      window.location.replace(
        search.redirect ?? getDefaultAuthorizedPath(session),
      );
    },
  });

  const submitForm = handleSubmit((values) => {
    loginMutation.mutate(values);
  });

  return (
    <AuthShell
      footer={
        authPublicOptionsQuery.data?.registration_enabled ? (
          <>
            Belum punya akun?{" "}
            <Link className={authLinkClass} to="/register">
              Daftar
            </Link>
          </>
        ) : null
      }
      title="Masuk ke KANTOR"
    >
      <form className="space-y-5" noValidate onSubmit={submitForm}>
        <AuthField
          autoComplete="email"
          autoFocus
          error={errors.email?.message}
          id="email"
          label="Email"
          placeholder="nama@company.com"
          type="email"
          {...register("email")}
        />
        <AuthField
          aside={
            authPublicOptionsQuery.data?.forgot_password_enabled ? (
              <Link className={cn(authLinkClass, "text-sm")} to="/forgot-password">
                Lupa kata sandi?
              </Link>
            ) : null
          }
          autoComplete="current-password"
          error={errors.password?.message}
          id="password"
          label="Kata sandi"
          type="password"
          {...register("password")}
        />

        {loginMutation.error instanceof ApiError ? (
          <AuthNotice tone="error">{loginMutation.error.message}</AuthNotice>
        ) : null}

        <Button className="h-10 w-full" disabled={loginMutation.isPending} type="submit">
          {loginMutation.isPending ? "Memproses..." : "Masuk"}
        </Button>
      </form>
    </AuthShell>
  );
}
