import { MutationCache, QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/lib/api-client";
import { toast } from "@/stores/toast-store";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      /** The page shows this mutation's error itself, so no toast is needed. */
      errorShownInline?: boolean;
    };
  }
}

const messagesByCode: Record<string, string> = {
  INTERNAL_ERROR: "Terjadi kesalahan di server. Coba lagi sebentar lagi.",
  FORBIDDEN: "Kamu tidak punya akses untuk aksi ini.",
  DEPARTMENT_NAME_EXISTS: "Nama departemen ini sudah dipakai.",
  EMPLOYEE_EMAIL_EXISTS: "Email ini sudah dipakai karyawan lain.",
  EMAIL_ALREADY_EXISTS: "Email ini sudah dipakai.",
  FINANCE_CATEGORY_EXISTS: "Kategori dengan nama ini sudah ada.",
  ROLE_SLUG_EXISTS: "Role dengan nama ini sudah ada.",
};

export function describeMutationError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "Terjadi kesalahan. Coba lagi.";
  }
  const message = (error.code && messagesByCode[error.code]) || error.message;
  if (error.code !== "VALIDATION_ERROR" || !error.details || typeof error.details !== "object") {
    return message;
  }
  const fields = Object.entries(error.details as Record<string, unknown>)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .map(([field, problem]) => `${field.replaceAll("_", " ")}: ${problem}`);
  return fields.length > 0 ? `${message} (${fields.join(", ")})` : message;
}

export function createQueryClient() {
  return new QueryClient({
    // A mutation that neither handles nor displays its error would fail without
    // a word, and the user would believe the change was saved.
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.onError || mutation.meta?.errorShownInline) {
          return;
        }
        toast.error("Aksi gagal", describeMutationError(error));
      },
    }),
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: true,
      },
    },
  });
}
