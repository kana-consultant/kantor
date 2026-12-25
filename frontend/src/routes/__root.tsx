import type { ReactNode } from "react";

import {
  Outlet,
  createRootRouteWithContext,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import type { RouterContext } from "@/router";

function RootComponent() {
  return <Outlet />;
}

function NotFoundComponent() {
  return (
    <FullPageMessage
      action={
        <Button onClick={() => window.location.assign("/")}>Ke halaman utama</Button>
      }
      description="Alamatnya mungkin salah ketik, atau halamannya sudah dipindah."
      title="Halaman tidak ditemukan"
    />
  );
}

function RootErrorComponent({ error }: ErrorComponentProps) {
  return (
    <FullPageMessage
      action={<Button onClick={() => window.location.reload()}>Muat ulang</Button>}
      description={
        import.meta.env.DEV
          ? error.message || "Terjadi kesalahan yang tidak terduga"
          : "Terjadi kesalahan yang tidak terduga. Coba muat ulang halaman ini."
      }
      title="Terjadi masalah"
    />
  );
}

function FullPageMessage({ title, description, action }: { title: string; description: string; action: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface p-6" data-module="ops">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold text-text-primary">{title}</h1>
        <p className="mt-2 text-pretty text-sm text-text-secondary">{description}</p>
        <div className="mt-6">{action}</div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: RootErrorComponent,
});
