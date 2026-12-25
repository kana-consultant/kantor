import { useEffect, useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, FileText } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { backLinkClass, DetailItem, DetailList, SectionHeading } from "@/components/shared/detail-list";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatIDR } from "@/lib/currency";
import { formatCalendarDate } from "@/lib/date";
import { useRBAC } from "@/hooks/use-rbac";
import { permissions } from "@/lib/permissions";
import { ensureModuleAccess, ensurePermission } from "@/lib/rbac";
import { fetchProtectedFileBlob, getProtectedFileName, openProtectedFile } from "@/services/files";
import {
  getReimbursement,
  markReimbursementPaid,
  reimbursementsKeys,
  reviewReimbursement,
} from "@/services/hris-reimbursements";

export const Route = createFileRoute("/_authenticated/hris/reimbursements/$reimbursementId")({
  beforeLoad: async () => {
    await ensureModuleAccess("hris");
    await ensurePermission(permissions.hrisReimbursementView);
  },
  component: ReimbursementDetailPage,
});

function ReimbursementDetailPage() {
  const { reimbursementId } = Route.useParams();
  const queryClient = useQueryClient();
  const { hasPermission, hasRole } = useRBAC();
  const [notes, setNotes] = useState("");
  const [isRejectDialogOpen, setIsRejectDialogOpen] = useState(false);

  const reimbursementQuery = useQuery({
    queryKey: reimbursementsKeys.detail(reimbursementId),
    queryFn: () => getReimbursement(reimbursementId),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ decision, note }: { decision: "approved" | "rejected"; note?: string }) =>
      reviewReimbursement(reimbursementId, decision, note ?? notes),
    onSuccess: async () => {
      setIsRejectDialogOpen(false);
      setNotes("");
      await queryClient.invalidateQueries({ queryKey: reimbursementsKeys.all });
    },
  });

  const paidMutation = useMutation({
    mutationFn: () => markReimbursementPaid(reimbursementId, notes),
    onSuccess: async () => {
      setNotes("");
      await queryClient.invalidateQueries({ queryKey: reimbursementsKeys.all });
    },
  });

  const item = reimbursementQuery.data;
  if (!item) {
    return (
      <Card className="p-8 text-sm text-muted-foreground">
        {reimbursementQuery.isLoading ? "Memuat reimbursement..." : "Reimbursement tidak ditemukan."}
      </Card>
    );
  }

  const canReview = hasPermission(permissions.hrisReimbursementApprove);
  const canMarkPaid = hasRole("manager", "hris") || hasRole("admin", "hris") || hasRole("super_admin");

  return (
    <div className="space-y-6">
      <PageHeader
        back={
          <Link className={backLinkClass} to="/hris/reimbursements">
            <ArrowLeft className="h-4 w-4" />
            Reimbursements
          </Link>
        }
        description={item.description || undefined}
        meta={<StatusBadge status={item.status} variant="reimbursement-status" />}
        title={item.title}
      >
        <p className="text-2xl font-semibold tracking-[-0.015em] text-text-primary">{formatIDR(item.amount)}</p>
      </PageHeader>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card className="p-5">
            <SectionHeading title="Proof files" />
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {item.attachments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-6 text-sm text-text-secondary md:col-span-2">
                  Belum ada attachment.
                </div>
              ) : (
                item.attachments.map((attachment) => (
                  <AttachmentPreview attachment={attachment} key={attachment} reimbursementId={item.id} />
                ))
              )}
            </div>
          </Card>

          <Card className="p-5">
            <SectionHeading title="Approval timeline" />
            <ol className="mt-4 space-y-4">
              <TimelineRow label="Submitted" value={new Date(item.created_at).toLocaleString("id-ID")} />
              <TimelineRow label="Reviewed" value={item.manager_action_at ? new Date(item.manager_action_at).toLocaleString("id-ID") : "-"} notes={item.manager_notes ?? undefined} />
              <TimelineRow label="Paid" value={item.paid_at ? new Date(item.paid_at).toLocaleString("id-ID") : "-"} />
            </ol>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <SectionHeading title="Actions" />
            <Input className="mt-4" onChange={(event) => setNotes(event.target.value)} placeholder="Notes for this action" value={notes} />
            <div className="mt-3 flex flex-col gap-2">
              {canReview && item.status === "submitted" ? (
                <>
                  <Button
                    disabled={reviewMutation.isPending}
                    onClick={() => reviewMutation.mutate({ decision: "approved" })}
                  >
                    Approve reimbursement
                  </Button>
                  <Button
                    disabled={reviewMutation.isPending}
                    onClick={() => setIsRejectDialogOpen(true)}
                    variant="ghost"
                  >
                    Reject reimbursement
                  </Button>
                </>
              ) : null}
              {canMarkPaid && item.status === "approved" ? (
                <Button disabled={paidMutation.isPending} onClick={() => paidMutation.mutate()}>
                  Mark paid
                </Button>
              ) : null}
              {!canReview && !canMarkPaid ? (
                <div className="rounded-lg bg-surface-muted p-3 text-sm text-text-secondary">
                  Anda hanya punya akses lihat untuk reimbursement ini.
                </div>
              ) : null}
            </div>
          </Card>

          <Card className="p-5">
            <SectionHeading title="Claim details" />
            <DetailList className="mt-4">
              <DetailItem label="Employee" value={item.employee_name} />
              <DetailItem label="Category" value={item.category} />
              <DetailItem label="Transaction date" value={formatCalendarDate(item.transaction_date)} />
              <DetailItem label="Attachments" value={String(item.attachments.length)} />
              <DetailItem label="Last update" value={new Date(item.updated_at).toLocaleString("id-ID")} />
            </DetailList>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        confirmLabel="Reject reimbursement"
        description={`Reimbursement "${item.title}" will be marked as rejected.`}
        isLoading={reviewMutation.isPending}
        isOpen={isRejectDialogOpen}
        noteLabel="Rejection note"
        notePlaceholder="Add the reason for rejection"
        noteRequired
        onClose={() => setIsRejectDialogOpen(false)}
        onConfirm={(note) => {
          reviewMutation.mutate({ decision: "rejected", note });
        }}
        title="Reject reimbursement?"
      />
    </div>
  );
}

function AttachmentPreview({
  attachment,
  reimbursementId,
}: {
  attachment: string;
  reimbursementId: string;
}) {
  const isPDF = attachment.toLowerCase().endsWith(".pdf");
  const fileName = getProtectedFileName(attachment);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (isPDF) {
      return undefined;
    }

    let active = true;
    let objectURL: string | null = null;

    void fetchProtectedFileBlob("reimbursements", reimbursementId, fileName)
      .then((blob) => {
        if (!active) {
          return;
        }
        objectURL = URL.createObjectURL(blob);
        setPreviewUrl(objectURL);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setPreviewError("Preview attachment tidak tersedia.");
      });

    return () => {
      active = false;
      if (objectURL) {
        URL.revokeObjectURL(objectURL);
      }
    };
  }, [fileName, isPDF, reimbursementId]);

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-medium text-text-primary" title={fileName}>{fileName}</p>
        <button
          className="shrink-0 rounded text-sm font-medium text-module hover:underline"
          onClick={() => void openProtectedFile("reimbursements", reimbursementId, fileName)}
          type="button"
        >
          Open
        </button>
      </div>
      {isPDF ? (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-lg bg-surface-muted px-6 text-center">
          <FileText aria-hidden="true" className="h-8 w-8 text-text-tertiary" strokeWidth={1.5} />
          <p className="mt-3 text-sm font-semibold">Preview PDF dibuka di tab baru</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Browser sering tidak merender PDF inline dengan konsisten. Gunakan tombol open untuk melihat dokumen penuh.
          </p>
        </div>
      ) : previewError ? (
        <div className="flex min-h-[220px] items-center justify-center rounded-lg bg-surface-muted px-6 text-center text-sm text-text-secondary">
          {previewError}
        </div>
      ) : previewUrl ? (
        <div className="overflow-hidden rounded-lg">
          <img alt={attachment} className="h-[260px] w-full object-contain bg-surface-muted" src={previewUrl} />
        </div>
      ) : (
        <div className="h-[220px] animate-pulse rounded-lg bg-surface-muted" />
      )}
    </div>
  );
}

function TimelineRow({ label, value, notes }: { label: string; value: string; notes?: string }) {
  const done = value !== "-";
  return (
    <li className="flex gap-3">
      <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${done ? "bg-module" : "bg-border-strong"}`} />
      <div className="min-w-0">
        <p className={done ? "text-sm font-medium text-text-primary" : "text-sm font-medium text-text-secondary"}>{label}</p>
        <p className="text-sm text-text-secondary">{done ? value : "Belum"}</p>
        {notes ? <p className="mt-1 text-sm text-text-secondary">“{notes}”</p> : null}
      </div>
    </li>
  );
}



