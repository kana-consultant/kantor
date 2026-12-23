import { useState } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { env } from "@/lib/env";
import { leadsKeys } from "@/services/marketing-leads";
import { toast } from "@/stores/toast-store";

const CONTRACT_DOC_URL = "https://github.com/kana-consultant/kantor/blob/main/docs/public-lead-intake.md";

/** The public intake endpoint of this tenant, on the same host as the API. */
export function websiteFormEndpoint() {
  const apiBase = env.VITE_API_BASE_URL.replace(/\/$/, "");
  const base = apiBase.startsWith("/") ? `${window.location.origin}${apiBase}` : apiBase;
  return `${base}/public/leads/contact-inquiry`;
}

function exampleSnippet(endpoint: string) {
  return `await fetch("${endpoint}", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Nama pengirim",          // wajib
    company: "Nama perusahaan",     // wajib
    problem: "Kebutuhan / masalah", // wajib
    email: "nama@perusahaan.com",   // email atau whatsapp, minimal satu
    whatsapp: "+62 812 3456 7890",
    source: "contact",              // nama form, opsional
    website: "",                    // honeypot: biarkan kosong & sembunyikan
  }),
});
// Berhasil: { "ok": true }
// Kurang isian atau email tidak valid: 422 { "ok": false, "missing": ["email", ...] }`;
}

const requiredFields = [
  ["name", "Nama"],
  ["company", "Perusahaan"],
  ["problem", "Kebutuhan / masalah"],
  ["email / whatsapp", "Minimal salah satu"],
] as const;

const optionalFields = [
  "role",
  "size",
  "industry",
  "wants[]",
  "timing",
  "notes",
  "source",
  "participants",
  "topics[]",
  "level",
  "format",
  "city",
  "targetTime",
  "budget",
];

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} disalin`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Gagal menyalin", "Salin manual dari kotak di atas.");
    }
  }

  return (
    <Button onClick={onCopy} size="sm" type="button" variant="outline">
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {copied ? "Disalin" : "Salin"}
    </Button>
  );
}

interface WebsiteFormGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shows the "send a test lead" action; it creates a real lead. */
  canSendTest: boolean;
}

export function WebsiteFormGuideDialog({ open, onOpenChange, canSendTest }: WebsiteFormGuideDialogProps) {
  const queryClient = useQueryClient();
  const endpoint = websiteFormEndpoint();
  const snippet = exampleSnippet(endpoint);

  const testMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          name: "Contoh Lead Website",
          company: "Uji coba form website",
          problem: "Lead uji dari tombol \"Kirim lead uji\" di Kantor. Aman dihapus.",
          // Not an email: the server rejects domains that cannot receive mail.
          whatsapp: "+620000000000",
          source: "uji-coba",
        }),
      });
      if (response.status === 429) {
        throw new Error("Terlalu banyak kiriman. Coba lagi 10 menit lagi.");
      }
      if (!response.ok) {
        throw new Error(`Server menjawab ${response.status}.`);
      }
    },
    onSuccess: async () => {
      toast.success("Lead uji masuk", "Cari \"Contoh Lead Website\" di daftar lead, lalu hapus kalau sudah dicek.");
      await queryClient.invalidateQueries({ queryKey: leadsKeys.all });
    },
    onError: (error) => {
      toast.error("Lead uji gagal dikirim", error instanceof Error ? error.message : undefined);
    },
  });

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Hubungkan form website</DialogTitle>
          <DialogDescription>
            Isian form di website perusahaan otomatis masuk ke sini sebagai lead baru, tanpa input manual.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-5 text-sm text-text-secondary">
            <section className="space-y-2">
              <p className="font-semibold text-text-primary">Alamat form</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md bg-surface-muted px-3 py-2 font-mono text-[13px] text-text-primary">
                  {endpoint}
                </code>
                <CopyButton label="Alamat form" value={endpoint} />
              </div>
            </section>

            <section className="space-y-2">
              <p className="font-semibold text-text-primary">Cara pakai</p>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li>
                  Kirim alamat di atas ke developer website. Form cukup mengirim data (POST JSON) ke alamat itu. Tidak
                  perlu login atau token.
                </li>
                <li>
                  Isian wajib: <strong className="text-text-primary">nama, perusahaan, kebutuhan</strong>, dan{" "}
                  <strong className="text-text-primary">email atau WhatsApp</strong>.
                </li>
                <li>
                  Setiap kiriman langsung jadi lead berstatus <strong className="text-text-primary">New</strong> dengan
                  sumber <strong className="text-text-primary">Website</strong>. Semua yang punya akses Leads dapat
                  notifikasi. Klik notifikasinya untuk membuka lead.
                </li>
              </ol>
            </section>

            <section className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3">
                <p className="font-semibold text-text-primary">Wajib</p>
                <ul className="mt-2 space-y-1">
                  {requiredFields.map(([field, label]) => (
                    <li className="flex justify-between gap-3" key={field}>
                      <code className="font-mono text-[12px] text-text-primary">{field}</code>
                      <span className="text-right">{label}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-border p-3">
                <p className="font-semibold text-text-primary">Opsional</p>
                <p className="mt-2 font-mono text-[12px] leading-relaxed text-text-primary">{optionalFields.join(", ")}</p>
                <p className="mt-2 text-[12px]">Semua isian opsional ikut tercatat di notes lead.</p>
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-text-primary">Contoh kode untuk developer</p>
                <CopyButton label="Contoh kode" value={snippet} />
              </div>
              <pre className="overflow-x-auto rounded-md bg-surface-muted px-3 py-3 font-mono text-[12px] leading-relaxed text-text-primary">
                {snippet}
              </pre>
              <p className="text-[12px]">
                Detail lengkap (batas panjang isian, semua kode respons):{" "}
                <a className="font-semibold text-mkt underline-offset-2 hover:underline" href={CONTRACT_DOC_URL} rel="noreferrer" target="_blank">
                  dokumentasi API
                </a>
                .
              </p>
            </section>

            <section className="rounded-md border border-border bg-surface-muted/40 p-3">
              <p className="font-semibold text-text-primary">Aman dari spam</p>
              <p className="mt-1">
                Ada kolom jebakan bot (<code className="font-mono">website</code>), batas 5 kiriman per 10 menit per
                pengunjung, dan cek domain email. Email dengan domain yang tidak ada ditolak.
              </p>
            </section>

            {canSendTest ? (
              <section className="flex flex-col gap-3 rounded-md border border-mkt/30 bg-mkt/5 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-text-primary">Cek koneksinya</p>
                  <p className="mt-1">Kirim satu lead contoh lewat alamat ini. Lead-nya muncul di daftar dan boleh dihapus.</p>
                </div>
                <Button
                  className="shrink-0"
                  disabled={testMutation.isPending}
                  onClick={() => testMutation.mutate()}
                  type="button"
                  variant="mkt"
                >
                  <Send className="h-4 w-4" />
                  {testMutation.isPending ? "Mengirim..." : "Kirim lead uji"}
                </Button>
              </section>
            ) : null}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
