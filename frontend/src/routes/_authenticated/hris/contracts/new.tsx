import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";

import { PageHeader } from "@/components/shared/page-header";
import { ContractForm } from "@/components/contracts/contract-form";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";

const searchSchema = z.object({
  employee: z.string().max(64).optional().catch(undefined),
});

export const Route = createFileRoute("/_authenticated/hris/contracts/new")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisContractManage);
  },
  component: NewContractPage,
});

function NewContractPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <div className="space-y-6">
      <div>
        <Link
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary"
          search={search.employee ? { employee: search.employee } : {}}
          to="/hris/contracts"
        >
          <ArrowLeft className="h-4 w-4" />
          Kontrak Kerja
        </Link>
        <PageHeader
          description={
            <>
              Pilih karyawan dan jenis kontrak. Untuk PKWT, lengkapi Data Legal dan isian kontrak, simpan sebagai draf, lalu
              Generate untuk menerbitkan nomor dan PDF PKWT serta NDA &amp; HKI. PKWTT dan magang hanya dicatat.
            </>
          }
          title="Buat Kontrak"
        />
      </div>

      <ContractForm
        initialEmployeeId={search.employee ?? ""}
        mode="create"
        onCancel={() =>
          void navigate({ to: "/hris/contracts", search: search.employee ? { employee: search.employee } : {} })
        }
        onSaved={(saved) => void navigate({ to: "/hris/contracts/$contractId", params: { contractId: saved.id } })}
      />
    </div>
  );
}
