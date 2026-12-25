import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DataTable, type DataTableColumn, type SortState } from "@/components/shared/data-table";
import { SectionHeading } from "@/components/shared/detail-list";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatDuration, formatTimeAgo } from "@/lib/date";
import {
  bulkClassifyObservedTrackerDomains,
  createTrackerDomain,
  deleteTrackerDomain,
  listObservedTrackerDomains,
  listTrackerDomains,
  trackerKeys,
  updateTrackerDomain,
} from "@/services/operational-tracker";
import { toast } from "@/stores/toast-store";
import type { DomainCategory, TrackerObservedDomain } from "@/types/tracker";

import { siteCategoryLabel, siteCategoryOptions } from "./site-category";
import { SiteRating } from "./site-rating";

type SiteFilter = "" | "unset" | "productive" | "unproductive";

const FILTERS: { value: SiteFilter; label: string }[] = [
  { value: "", label: "Semua situs" },
  { value: "unset", label: "Belum diatur" },
  { value: "productive", label: "Produktif" },
  { value: "unproductive", label: "Tidak produktif" },
];

/** What the open form is about: a site people visited, or a rule. */
type Editing = { site: TrackerObservedDomain } | { rule: DomainCategory | null };

/** Rows shown at once; the lists come from the server in full. */
function usePages<TRow>(rows: TRow[], perPage: number) {
  const [wanted, setPage] = useState(1);
  const page = Math.min(wanted, Math.max(1, Math.ceil(rows.length / perPage)));
  return {
    rows: rows.slice((page - 1) * perPage, page * perPage),
    pagination: rows.length > perPage ? { page, perPage, total: rows.length, onPageChange: setPage } : undefined,
  };
}

function matchesFilter(site: TrackerObservedDomain, filter: SiteFilter) {
  if (filter === "") {
    return true;
  }
  const isUnset = site.rule_source === "fallback";
  return filter === "unset" ? isUnset : !isUnset && site.is_productive === (filter === "productive");
}

function sortSites(sites: TrackerObservedDomain[], sort: SortState) {
  if (!sort) {
    return sites;
  }
  const direction = sort.direction === "asc" ? 1 : -1;
  return [...sites].sort((left, right) => {
    if (sort.columnId === "duration") {
      return direction * (left.total_duration_seconds - right.total_duration_seconds);
    }
    if (sort.columnId === "last_seen") {
      return direction * (left.last_seen_at ?? "").localeCompare(right.last_seen_at ?? "");
    }
    return direction * left.domain.localeCompare(right.domain);
  });
}

/** Which sites count as productive. */
export function SiteCategories() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SiteFilter>("");
  const [sort, setSort] = useState<SortState>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<DomainCategory | null>(null);

  const sitesQuery = useQuery({ queryKey: trackerKeys.observedDomains(), queryFn: listObservedTrackerDomains });
  const rulesQuery = useQuery({ queryKey: trackerKeys.domains(), queryFn: listTrackerDomains });
  // A rule changes the reports as well, not only these two lists.
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["operational", "tracker"] });

  const keyword = search.trim().toLowerCase();
  const sites = sitesQuery.data ?? [];
  const visibleSites = sortSites(
    sites.filter((site) => (!keyword || site.domain.includes(keyword)) && matchesFilter(site, filter)),
    sort,
  );
  const sitePages = usePages(visibleSites, 15);
  const rulePages = usePages(rulesQuery.data ?? [], 10);
  const unsetCount = sites.filter((site) => site.rule_source === "fallback").length;

  const rate = useMutation({
    mutationFn: (isProductive: boolean) =>
      bulkClassifyObservedTrackerDomains({ domains: [...selected], is_productive: isProductive }),
    onSuccess: async (result, isProductive) => {
      toast.success(`${result.updated_count} situs dinilai ${isProductive ? "produktif" : "tidak produktif"}`);
      setSelected(new Set());
      await refresh();
    },
    onError: () => toast.error("Penilaian gagal disimpan. Coba lagi."),
  });
  const remove = useMutation({
    mutationFn: (rule: DomainCategory) => deleteTrackerDomain(rule.id),
    onSuccess: async () => {
      toast.success("Aturan dihapus");
      setDeleting(null);
      await refresh();
    },
    onError: () => toast.error("Aturan gagal dihapus. Coba lagi."),
  });

  const toggle = (domain: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(domain)) {
        next.add(domain);
      }
      return next;
    });

  const siteColumns: DataTableColumn<TrackerObservedDomain>[] = [
    {
      id: "domain",
      header: "Situs",
      accessor: "domain",
      sortable: true,
      cell: (row) => (
        <label className="flex min-w-0 cursor-pointer items-center gap-3">
          <input
            aria-label={`Pilih ${row.domain}`}
            checked={selected.has(row.domain)}
            className="h-4 w-4 shrink-0"
            onChange={() => toggle(row.domain)}
            type="checkbox"
          />
          <span className="break-all font-medium">{row.domain}</span>
        </label>
      ),
    },
    { id: "category", header: "Kategori", cell: (row) => siteCategoryLabel(row.category) },
    {
      id: "rating",
      header: "Penilaian",
      cell: (row) => <SiteRating isProductive={row.is_productive} isRated={row.rule_source !== "fallback"} />,
    },
    {
      id: "duration",
      header: "Total dibuka",
      sortable: true,
      numeric: true,
      align: "right",
      cell: (row) => formatDuration(row.total_duration_seconds),
    },
    {
      id: "last_seen",
      header: "Terakhir dibuka",
      sortable: true,
      hideOnMobile: true,
      cell: (row) => <span className="text-text-secondary">{formatTimeAgo(row.last_seen_at)}</span>,
    },
    {
      id: "actions",
      header: "",
      align: "right",
      cell: (row) => (
        <Button onClick={() => setEditing({ site: row })} type="button" variant="outline">
          Atur
        </Button>
      ),
    },
  ];

  const ruleColumns: DataTableColumn<DomainCategory>[] = [
    {
      id: "domain_pattern",
      header: "Alamat",
      accessor: "domain_pattern",
      cell: (row) => <span className="break-all font-medium">{row.domain_pattern}</span>,
    },
    { id: "category", header: "Kategori", cell: (row) => siteCategoryLabel(row.category) },
    { id: "rating", header: "Penilaian", cell: (row) => <SiteRating isProductive={row.is_productive} /> },
    {
      id: "actions",
      header: "",
      align: "right",
      cell: (row) => (
        <div className="flex justify-end gap-1">
          <Button
            aria-label={`Ubah aturan ${row.domain_pattern}`}
            onClick={() => setEditing({ rule: row })}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            aria-label={`Hapus aturan ${row.domain_pattern}`}
            className="text-error hover:text-error"
            onClick={() => setDeleting(row)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <SectionHeading
          description={
            unsetCount > 0
              ? `${unsetCount} situs belum diatur, jadi waktunya belum dihitung produktif.`
              : "Situs yang pernah dibuka tim, dan penilaiannya di laporan."
          }
          title="Situs yang dibuka tim"
        />
        <div className="filter-bar">
          <Input
            aria-label="Cari situs"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari situs"
            type="search"
            value={search}
          />
          <Select
            aria-label="Penilaian"
            onValueChange={(value) => setFilter(value as SiteFilter)}
            options={FILTERS}
            value={filter}
          />
        </div>
        <DataTable
          columns={siteColumns}
          data={sitePages.rows}
          emptyDescription={
            sites.length > 0
              ? "Ubah pencarian atau penilaian di atas."
              : "Situs muncul di sini setelah ada yang menyalakan tracker."
          }
          emptyTitle={sites.length > 0 ? "Tidak ada yang cocok" : "Belum ada situs"}
          getRowId={(row) => row.domain}
          loading={sitesQuery.isLoading}
          manualSorting
          onSortChange={setSort}
          pagination={sitePages.pagination}
          sortState={sort}
        />
        {selected.size > 0 ? (
          <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-2 rounded-lg bg-module-light px-3 py-2 shadow-md">
            <p className="mr-auto text-sm font-medium text-text-primary" role="status">
              {selected.size} situs dipilih
            </p>
            <Button onClick={() => setSelected(new Set())} size="sm" type="button" variant="ghost">
              Batal
            </Button>
            <Button disabled={rate.isPending} onClick={() => rate.mutate(false)} size="sm" type="button" variant="outline">
              Tidak produktif
            </Button>
            <Button disabled={rate.isPending} onClick={() => rate.mutate(true)} size="sm" type="button" variant="outline">
              Produktif
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-4">
        <SectionHeading
          description="Berlaku juga untuk alamat di bawahnya: google.com mencakup docs.google.com."
          title="Aturan"
        >
          <Button onClick={() => setEditing({ rule: null })} type="button">
            <Plus className="h-4 w-4" />
            Tambah aturan
          </Button>
        </SectionHeading>
        <DataTable
          columns={ruleColumns}
          data={rulePages.rows}
          emptyDescription="Tambah aturan, atau atur situs dari daftar di atas."
          emptyTitle="Belum ada aturan"
          getRowId={(row) => row.id}
          loading={rulesQuery.isLoading}
          pagination={rulePages.pagination}
        />
      </section>

      <SiteDialog
        editing={editing}
        key={editing ? ("site" in editing ? editing.site.domain : (editing.rule?.id ?? "new")) : "closed"}
        onClose={() => setEditing(null)}
        onSaved={refresh}
        rules={rulesQuery.data ?? []}
      />
      <ConfirmDialog
        confirmLabel="Hapus aturan"
        description="Situsnya kembali memakai aturan lain yang cocok, atau jadi belum diatur. Laporan ikut berubah."
        isLoading={remove.isPending}
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => (deleting ? remove.mutate(deleting) : undefined)}
        title={`Hapus aturan ${deleting?.domain_pattern ?? ""}?`}
      />
    </div>
  );
}

/** "https://www.figma.com/files" is what people paste; the rule is figma.com. */
function siteAddress(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#:].*$/, "");
}

function SiteDialog({
  editing,
  onClose,
  onSaved,
  rules,
}: {
  editing: Editing | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  rules: DomainCategory[];
}) {
  const id = useId();
  const site = editing && "site" in editing ? editing.site : null;
  const rule = editing && "rule" in editing ? editing.rule : null;
  const current = site ?? rule;
  const [address, setAddress] = useState(site?.domain ?? rule?.domain_pattern ?? "");
  const isNew = !current || site?.rule_source === "fallback";
  const [category, setCategory] = useState(isNew ? "other" : current.category);
  const [isProductive, setIsProductive] = useState(isNew ? true : current.is_productive);

  const domain = siteAddress(address);
  const isTaken = !site && rules.some((other) => other.id !== rule?.id && other.domain_pattern === domain);

  const save = useMutation({
    mutationFn: async () => {
      if (site) {
        await bulkClassifyObservedTrackerDomains({ domains: [site.domain], is_productive: isProductive, category });
        return;
      }
      const payload = { domain_pattern: domain, category, is_productive: isProductive };
      await (rule ? updateTrackerDomain(rule.id, payload) : createTrackerDomain(payload));
    },
    onSuccess: async () => {
      toast.success("Tersimpan", "Laporan ikut berubah, termasuk hari-hari sebelumnya.");
      onClose();
      await onSaved();
    },
    onError: () => toast.error("Gagal menyimpan. Coba lagi."),
  });

  return (
    <Dialog onOpenChange={(open) => (!open ? onClose() : undefined)} open={editing !== null}>
      <DialogContent size="sm">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (domain && !isTaken) {
              save.mutate();
            }
          }}
        >
          <DialogHeader className="flex items-start justify-between gap-4">
            <div>
              <DialogTitle>{site ? `Atur ${site.domain}` : rule ? "Ubah aturan" : "Tambah aturan"}</DialogTitle>
              <DialogDescription>Menentukan apakah waktunya dihitung produktif di laporan.</DialogDescription>
            </div>
            <DialogClose />
          </DialogHeader>
          <DialogBody className="space-y-4">
            {site ? null : (
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-text-primary" htmlFor={`${id}-address`}>
                  Alamat situs
                </label>
                <Input
                  autoCapitalize="none"
                  autoComplete="off"
                  id={`${id}-address`}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="figma.com"
                  value={address}
                />
                {isTaken ? (
                  <p className="text-sm text-error" role="alert">
                    {domain} sudah punya aturan. Ubah yang itu saja.
                  </p>
                ) : null}
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-text-primary" htmlFor={`${id}-category`}>
                Kategori
              </label>
              <Select id={`${id}-category`} onValueChange={setCategory} options={siteCategoryOptions} value={category} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-text-primary" htmlFor={`${id}-rating`}>
                Penilaian
              </label>
              <Select
                id={`${id}-rating`}
                onValueChange={(value) => setIsProductive(value === "productive")}
                options={[
                  { value: "productive", label: "Produktif" },
                  { value: "unproductive", label: "Tidak produktif" },
                ]}
                value={isProductive ? "productive" : "unproductive"}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button onClick={onClose} type="button" variant="ghost">
              Batal
            </Button>
            <Button disabled={save.isPending || !domain || isTaken} type="submit">
              {save.isPending ? "Menyimpan..." : "Simpan"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
