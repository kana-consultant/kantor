import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, Plus } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { formHintClassName, formLabelClassName, RequiredMark } from "@/components/shared/form-field";
import { FormModal } from "@/components/shared/form-modal";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useRBAC } from "@/hooks/use-rbac";
import { formatIDR } from "@/lib/currency";
import { formatCalendarDate, formatDateInputValue } from "@/lib/date";
import { permissions } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { getLegalDocument, legalKeys, listLegalDocuments } from "@/services/legal-documents";
import { projectsKeys } from "@/services/operational-projects";
import {
  deleteProjectRevision,
  getProjectContract,
  projectContractKeys,
  saveProjectRevision,
  updateProjectContract,
} from "@/services/project-contracts";
import { toast } from "@/stores/toast-store";
import type {
  ProjectContract,
  ProjectContractPayload,
  ProjectRevision,
  ProjectRevisionPayload,
  RevisionStatus,
} from "@/types/project-contract";

function termSummary(contract: ProjectContract): { value: string; helper: string; tone?: string } {
  const days = contract.days_left ?? 0;
  const end = contract.end_date ? `Selesai ${formatCalendarDate(contract.end_date)}` : "";
  switch (contract.state) {
    case "not_set":
      return { value: "Belum diatur", helper: "Isi tanggal selesai kontrak" };
    case "upcoming":
      return { value: "Belum mulai", helper: `Mulai ${formatCalendarDate(contract.start_date ?? "")}` };
    case "overdue":
      return { value: `Lewat ${-days} hari`, helper: end, tone: "text-error-strong" };
    case "ending_soon":
      return { value: days === 0 ? "Hari ini" : `${days} hari lagi`, helper: end, tone: "text-warning" };
    case "finished":
      return { value: "Selesai", helper: end || "Project sudah ditutup" };
    default:
      return { value: `${days} hari lagi`, helper: end };
  }
}

export function ProjectContractPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const { hasPermission } = useRBAC();
  const canEdit = hasPermission(permissions.operationalProjectEdit);
  const canViewLegal = hasPermission(permissions.operationalLegalView);
  const [contractOpen, setContractOpen] = useState(false);
  const [revisionForm, setRevisionForm] = useState<{ revision: ProjectRevision | null } | null>(null);
  const [deleting, setDeleting] = useState<ProjectRevision | null>(null);

  const contractQuery = useQuery({
    queryKey: projectContractKeys.contract(projectId),
    queryFn: () => getProjectContract(projectId),
  });
  const contract = contractQuery.data;

  const applyContract = (next: ProjectContract) => {
    queryClient.setQueryData(projectContractKeys.contract(projectId), next);
    // The deadline and the revision count are also on the project and its list.
    void queryClient.invalidateQueries({ queryKey: projectsKeys.all });
  };

  const deleteMutation = useMutation({
    mutationFn: (revision: ProjectRevision) => deleteProjectRevision(projectId, revision.id),
    onSuccess: (next, revision) => {
      setDeleting(null);
      applyContract(next);
      toast.success("Revisi dihapus", revision.title);
    },
    onError: () => setDeleting(null),
  });

  if (contractQuery.error instanceof Error) {
    return <Card className="p-6 text-sm text-error-strong">{contractQuery.error.message}</Card>;
  }
  if (!contract) {
    return <Skeleton className="h-[320px] w-full rounded-2xl" />;
  }

  const term = termSummary(contract);
  const over = contract.revisions_out_of_contract;
  const quotaUsedUp = contract.revision_quota !== null && contract.revisions_used >= contract.revision_quota;

  const columns: Array<DataTableColumn<ProjectRevision>> = [
    { id: "no", header: "No.", accessor: "revision_no", numeric: true, align: "left", hideOnMobile: true },
    {
      id: "title",
      header: "Revisi",
      accessor: "title",
      mobilePrimary: true,
      cell: (revision) => (
        <div className="min-w-[200px] space-y-0.5">
          <p className="font-semibold text-text-primary">{revision.title}</p>
          {revision.description ? <p className="line-clamp-2 text-xs text-text-secondary">{revision.description}</p> : null}
        </div>
      ),
    },
    {
      id: "requested",
      header: "Diminta",
      cell: (revision) => (
        <div className="whitespace-nowrap">
          <p>{formatCalendarDate(revision.requested_on)}</p>
          {revision.requested_by ? <p className="text-xs text-text-secondary">{revision.requested_by}</p> : null}
        </div>
      ),
    },
    { id: "status", header: "Status", cell: (revision) => <StatusBadge status={revision.status} variant="revision-status" /> },
    {
      id: "scope",
      header: "Kontrak",
      cell: (revision) =>
        revision.status === "rejected" ? (
          <span className="text-sm text-text-secondary">Tidak dihitung</span>
        ) : revision.out_of_contract ? (
          <span className="whitespace-nowrap text-sm font-medium text-error-strong">Di luar kontrak</span>
        ) : (
          <span className="whitespace-nowrap text-sm text-text-secondary">Dalam kontrak</span>
        ),
    },
    {
      id: "fee",
      header: "Biaya tambahan",
      numeric: true,
      align: "right",
      cell: (revision) => (revision.extra_fee > 0 ? formatIDR(revision.extra_fee) : "-"),
    },
    ...(canEdit
      ? [
          {
            id: "actions",
            header: "",
            align: "right" as const,
            cell: (revision: ProjectRevision) => (
              <div className="flex justify-end gap-1.5">
                <Button onClick={() => setRevisionForm({ revision })} size="sm" type="button" variant="ghost">
                  Edit
                </Button>
                <Button onClick={() => setDeleting(revision)} size="sm" type="button" variant="dangerSoft">
                  Hapus
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <dl className="stat-strip">
        <Figure helper={term.helper} label="Sisa waktu kontrak" tone={term.tone} value={term.value} />
        <Figure
          helper={contract.revision_quota === null ? "Jatah revisi belum diatur" : `dari ${contract.revision_quota} yang disepakati`}
          label="Revisi terpakai"
          tone={over > 0 ? "text-error-strong" : quotaUsedUp ? "text-warning" : undefined}
          value={contract.revision_quota === null ? String(contract.revisions_used) : `${contract.revisions_used} / ${contract.revision_quota}`}
        />
        <Figure
          helper={over > 0 ? "Bicarakan biayanya dengan klien" : "Semua revisi masih dalam jatah"}
          label="Di luar kontrak"
          tone={over > 0 ? "text-error-strong" : undefined}
          value={String(over)}
        />
        <Figure helper="Dari semua revisi yang dihitung" label="Biaya tambahan" value={formatIDR(contract.extra_fee_total)} />
      </dl>

      <Card className="p-5">
        <SectionHeading description="Jangka waktu dan jatah revisi yang disepakati dengan klien." title="Isi kontrak">
          {canEdit ? (
            <Button onClick={() => setContractOpen(true)} size="sm" type="button" variant="outline">
              <Pencil className="h-4 w-4" />
              Ubah kontrak
            </Button>
          ) : null}
        </SectionHeading>
        <DetailList className="mt-4 max-w-2xl">
          <DetailItem label="Mulai" value={contract.start_date ? formatCalendarDate(contract.start_date) : "-"} />
          <DetailItem label="Selesai" value={contract.end_date ? formatCalendarDate(contract.end_date) : "-"} />
          <DetailItem label="Jatah revisi" value={contract.revision_quota === null ? "Belum diatur" : `${contract.revision_quota}x`} />
          <DetailItem
            label="SOW"
            value={
              contract.sow ? (
                canViewLegal ? (
                  <Link className="text-ops hover:underline" params={{ documentId: contract.sow.id }} to="/operational/legal-documents/$documentId">
                    {contract.sow.doc_number ?? contract.sow.title}
                  </Link>
                ) : (
                  (contract.sow.doc_number ?? contract.sow.title)
                )
              ) : (
                "Belum ditautkan"
              )
            }
          />
        </DetailList>
      </Card>

      <section className="space-y-3">
        <SectionHeading
          description="Catat setiap permintaan revisi. Yang datang setelah jatah habis otomatis ditandai di luar kontrak."
          title="Revisi dari klien"
        >
          {canEdit ? (
            <Button onClick={() => setRevisionForm({ revision: null })} type="button" variant="ops">
              <Plus className="h-4 w-4" />
              Catat revisi
            </Button>
          ) : null}
        </SectionHeading>
        <DataTable
          columns={columns}
          data={contract.revisions}
          emptyDescription="Kalau klien minta perubahan, catat di sini supaya jatah revisinya terhitung."
          emptyTitle="Belum ada revisi"
          getRowId={(revision) => revision.id}
        />
      </section>

      {canEdit ? (
        <>
          <ContractDialog
            canViewLegal={canViewLegal}
            contract={contract}
            isOpen={contractOpen}
            onClose={() => setContractOpen(false)}
            onSaved={applyContract}
            projectId={projectId}
          />
          <RevisionDialog
            isOpen={revisionForm !== null}
            onClose={() => setRevisionForm(null)}
            onSaved={applyContract}
            projectId={projectId}
            quotaUsedUp={quotaUsedUp}
            revision={revisionForm?.revision ?? null}
          />
          <ConfirmDialog
            confirmLabel="Hapus revisi"
            description={`"${deleting?.title ?? ""}" dihapus dan tidak lagi dihitung. Kalau revisinya ditolak, lebih baik ubah statusnya jadi Ditolak supaya riwayatnya tetap ada.`}
            isLoading={deleteMutation.isPending}
            isOpen={deleting !== null}
            onClose={() => setDeleting(null)}
            onConfirm={() => deleting && deleteMutation.mutate(deleting)}
            title="Hapus revisi?"
          />
        </>
      ) : null}
    </div>
  );
}

function Figure({ label, value, helper, tone }: { label: string; value: string; helper: string; tone?: string }) {
  return (
    <div className="p-4">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className={cn("mt-1 text-xl font-semibold tabular-nums text-text-primary", tone)}>{value}</dd>
      <dd className="mt-0.5 text-xs text-text-secondary">{helper}</dd>
    </div>
  );
}

function ContractDialog({
  projectId,
  contract,
  canViewLegal,
  isOpen,
  onClose,
  onSaved,
}: {
  projectId: string;
  contract: ProjectContract;
  canViewLegal: boolean;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (contract: ProjectContract) => void;
}) {
  const [values, setValues] = useState({ start: "", end: "", quota: "", sowId: "" });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValues({
        start: contract.start_date ?? "",
        end: contract.end_date ?? "",
        quota: contract.revision_quota === null ? "" : String(contract.revision_quota),
        sowId: contract.sow?.id ?? "",
      });
      setError(null);
    }
  }, [contract, isOpen]);

  const sowsQuery = useQuery({
    queryKey: legalKeys.documents({ type: "sow" }),
    queryFn: () => listLegalDocuments({ type: "sow" }),
    enabled: isOpen && canViewLegal,
  });
  const sows = (sowsQuery.data ?? []).filter((item) => item.status !== "cancelled" || item.id === contract.sow?.id);

  const sowDatesMutation = useMutation({
    mutationFn: (documentId: string) => getLegalDocument(documentId),
    onSuccess: (sow) => {
      const start = sow.fields.tanggal_mulai;
      const end = sow.fields.tanggal_berakhir;
      setValues((current) => ({
        ...current,
        start: typeof start === "string" && start ? start : current.start,
        end: typeof end === "string" && end ? end : current.end,
      }));
    },
  });

  const mutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: () => {
      const payload: ProjectContractPayload = {
        start_date: values.start || null,
        end_date: values.end || null,
        revision_quota: values.quota.trim() === "" ? null : Number(values.quota),
        ...(canViewLegal ? { sow_document_id: values.sowId } : {}),
      };
      return updateProjectContract(projectId, payload);
    },
    onSuccess: (next) => {
      onSaved(next);
      toast.success("Kontrak disimpan");
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan kontrak"),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (values.start && values.end && values.end < values.start) {
      setError("Tanggal selesai tidak boleh sebelum tanggal mulai");
      return;
    }
    setError(null);
    mutation.mutate();
  };

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Simpan kontrak"
      subtitle="Tanggal selesai juga menjadi deadline project."
      title="Kontrak project"
    >
      {canViewLegal ? (
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="contract-sow">
            SOW
          </label>
          <Select
            id="contract-sow"
            onValueChange={(sowId) => {
              setValues((current) => ({ ...current, sowId }));
              if (sowId) {
                sowDatesMutation.mutate(sowId);
              }
            }}
            options={[
              { value: "", label: "Tanpa SOW" },
              ...sows.map((item) => ({ value: item.id, label: `${item.doc_number ?? "Draf"} · ${item.title} (${item.party_name})` })),
            ]}
            value={values.sowId}
          />
          <p className={formHintClassName}>Memilih SOW mengisi tanggal mulai dan selesai dari dokumennya. Tetap bisa diubah.</p>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="contract-start">
            Mulai
          </label>
          <Input
            id="contract-start"
            onChange={(event) => setValues((current) => ({ ...current, start: event.target.value }))}
            type="date"
            value={values.start}
          />
        </div>
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="contract-end">
            Selesai
          </label>
          <Input
            id="contract-end"
            onChange={(event) => setValues((current) => ({ ...current, end: event.target.value }))}
            type="date"
            value={values.end}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="contract-quota">
          Jatah revisi
        </label>
        <Input
          className="max-w-[9rem]"
          id="contract-quota"
          max={100}
          min={0}
          onChange={(event) => setValues((current) => ({ ...current, quota: event.target.value }))}
          placeholder="Contoh: 3"
          step={1}
          type="number"
          value={values.quota}
        />
        <p className={formHintClassName}>Berapa kali revisi yang disepakati. Kosongkan kalau tidak dibatasi.</p>
      </div>
    </FormModal>
  );
}

const revisionStatusOptions: Array<{ value: RevisionStatus; label: string }> = [
  { value: "new", label: "Baru" },
  { value: "in_progress", label: "Dikerjakan" },
  { value: "done", label: "Selesai" },
  { value: "rejected", label: "Ditolak" },
];

function RevisionDialog({
  projectId,
  revision,
  quotaUsedUp,
  isOpen,
  onClose,
  onSaved,
}: {
  projectId: string;
  revision: ProjectRevision | null;
  quotaUsedUp: boolean;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (contract: ProjectContract) => void;
}) {
  const [values, setValues] = useState<ProjectRevisionPayload>(emptyRevision);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValues(revision ? pickRevision(revision) : emptyRevision());
      setError(null);
    }
  }, [isOpen, revision]);

  const set = <TKey extends keyof ProjectRevisionPayload>(key: TKey, value: ProjectRevisionPayload[TKey]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const mutation = useMutation({
    meta: { errorShownInline: true },
    mutationFn: () => saveProjectRevision(projectId, revision?.id ?? null, { ...values, title: values.title.trim() }),
    onSuccess: (next) => {
      onSaved(next);
      toast.success(revision ? "Revisi disimpan" : "Revisi dicatat", values.title.trim());
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gagal menyimpan revisi"),
  });

  return (
    <FormModal
      error={error}
      isLoading={mutation.isPending}
      isOpen={isOpen}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (values.title.trim().length < 2) {
          setError("Isi apa yang diminta klien");
          return;
        }
        setError(null);
        mutation.mutate();
      }}
      submitLabel="Simpan revisi"
      title={revision ? `Revisi ${revision.revision_no}` : "Catat revisi"}
    >
      {!revision && quotaUsedUp ? (
        <p className="rounded-lg bg-warning-light px-3 py-2 text-sm text-text-primary" role="status">
          Jatah revisi sudah habis. Revisi ini akan ditandai di luar kontrak.
        </p>
      ) : null}
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="revision-title">
          Yang diminta
          <RequiredMark />
        </label>
        <Input id="revision-title" maxLength={200} onChange={(event) => set("title", event.target.value)} placeholder="Contoh: Ganti warna dan urutan menu" value={values.title} />
      </div>
      <div className="space-y-1.5">
        <label className={formLabelClassName} htmlFor="revision-description">
          Detail
        </label>
        <Textarea id="revision-description" maxLength={4000} onChange={(event) => set("description", event.target.value)} rows={3} value={values.description} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="revision-by">
            Diminta oleh
          </label>
          <Input id="revision-by" maxLength={200} onChange={(event) => set("requested_by", event.target.value)} placeholder="Nama di pihak klien" value={values.requested_by} />
        </div>
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="revision-on">
            Tanggal diminta
            <RequiredMark />
          </label>
          <Input id="revision-on" onChange={(event) => set("requested_on", event.target.value)} required type="date" value={values.requested_on} />
        </div>
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="revision-status">
            Status
          </label>
          <Select id="revision-status" onValueChange={(status) => set("status", status as RevisionStatus)} options={revisionStatusOptions} value={values.status} />
        </div>
        <div className="space-y-1.5">
          <label className={formLabelClassName} htmlFor="revision-fee">
            Biaya tambahan
          </label>
          <CurrencyInput id="revision-fee" onValueChange={(value) => set("extra_fee", value)} value={values.extra_fee} variant="field" />
        </div>
      </div>
      <p className={formHintClassName}>Revisi yang ditolak tidak mengurangi jatah.</p>
    </FormModal>
  );
}

function emptyRevision(): ProjectRevisionPayload {
  return { title: "", description: "", requested_by: "", requested_on: formatDateInputValue(), status: "new", extra_fee: 0 };
}

function pickRevision(revision: ProjectRevision): ProjectRevisionPayload {
  const { title, description, requested_by, requested_on, status, extra_fee } = revision;
  return { title, description, requested_by, requested_on, status, extra_fee };
}
