/** Indonesian names for the status values the API sends. A value that is not
 *  listed is shown as readable text, so a new status never breaks a page. */
const statusLabels: Record<string, string> = {
  // General
  active: "Aktif",
  inactive: "Nonaktif",
  new: "Baru",
  draft: "Draf",
  on_hold: "Ditunda",
  completed: "Selesai",
  archived: "Arsip",
  cancelled: "Dibatalkan",
  expired: "Kedaluwarsa",
  pending: "Menunggu",
  unknown: "Belum diketahui",

  // Priority
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  critical: "Kritis",

  // Employees
  probation: "Masa percobaan",
  resigned: "Resign",
  terminated: "Diberhentikan",

  // Approvals and payments
  submitted: "Diajukan",
  pending_review: "Menunggu review",
  approved: "Disetujui",
  rejected: "Ditolak",
  paid: "Dibayar",
  "30_days": "30 hari",
  "7_days": "7 hari",
  "1_day": "1 hari",

  // Client revisions
  in_progress: "Dikerjakan",
  done: "Selesai",

  // Client invoices
  issued: "Terbit",
  partial: "Dibayar sebagian",
  overdue: "Lewat jatuh tempo",

  // Leads
  contacted: "Dihubungi",
  follow_up: "Follow Up",
  initial_meeting: "Initial Meeting",
  proposal: "Proposal",
  qualified: "Potensial",
  negotiation: "Negosiasi",
  won: "Menang",
  lost: "Gagal",

  // Servers and domains
  suspended: "Ditangguhkan",
  decommissioned: "Dinonaktifkan",
  transferring: "Proses transfer",
  synced: "Tersinkron",
  degraded: "Terganggu",

  // Assignment, tracker and WhatsApp
  auto: "Otomatis",
  productive: "Produktif",
  unproductive: "Tidak produktif",
  sent: "Terkirim",
  failed: "Gagal",
  queued: "Antrean",
  auto_scheduled: "Otomatis",
  event_triggered: "Event",
  manual_quick_send: "Manual",

  // Audit log actions and modules
  create: "Buat",
  update: "Ubah",
  edit: "Ubah",
  delete: "Hapus",
  view: "Lihat",
  approve: "Setujui",
  reject: "Tolak",
  submit: "Ajukan",
  move: "Pindah",
  send: "Kirim",
  toggle: "Ubah status",
  register: "Daftar",
  operational: "Operasional",
  hris: "HRIS",
};

export function humanizeValue(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function statusLabel(value: string) {
  // Text that is already written for people, not a value from the API.
  if (/[A-Z\s]/.test(value.trim())) {
    return value;
  }
  return statusLabels[value.trim().toLowerCase()] ?? humanizeValue(value);
}
