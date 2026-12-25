import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Lock } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { getDefaultAuthorizedPath } from "@/lib/rbac";
import { useAuthStore } from "@/stores/auth-store";

export const Route = createFileRoute("/_authenticated/forbidden")({
  component: ForbiddenPage,
});

function ForbiddenPage() {
  const navigate = useNavigate();
  const session = useAuthStore((state) => state.session);
  const home = session ? getDefaultAuthorizedPath(session) : "/profile";

  return (
    <EmptyState
      actionLabel="Kembali ke halaman utama"
      description="Akun kamu belum punya izin untuk halaman ini. Kalau memang butuh, minta admin menambahkan aksesnya."
      icon={Lock}
      onAction={() => void navigate({ to: home === "/forbidden" ? "/profile" : home })}
      title="Kamu belum punya akses ke halaman ini"
    />
  );
}
