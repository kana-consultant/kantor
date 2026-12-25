import type { LucideIcon } from "lucide-react";
import { ChartNoAxesGantt, Handshake, ReceiptText, SquareKanban, User } from "lucide-react";

import { navSections, todayNavItem, type NavSection } from "@/lib/navigation";

/** The part of the page a step lights up: a CSS selector, a button by the start
 *  of its text, or the card or section under a heading. */
export type Spot = string | { button: string } | { heading: string };

export interface GuideStep {
  spot: Spot;
  title: string;
  body: string;
}

/** A walkthrough of one page. A step whose part is not on screen is skipped, so
 *  a button the person may not use, or a table without rows, is never
 *  explained to them. */
export interface Guide {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The page it opens on; without it, it only runs where it was started. */
  page?: string;
  steps: GuideStep[];
}

const HEADER = '#konten [data-spot="header"]';
const TABS = '#konten [data-spot="tabs"]';
const BOARD = '#konten [data-spot="board"]';
const STATS = "#konten .stat-strip";
const FILTERS = "#konten .filter-bar";
const TABLE = "#konten .table-shell";

const filterStep: GuideStep = {
  spot: FILTERS,
  title: "Cari dan saring",
  body: "Persempit daftar di bawahnya. Kosongkan lagi untuk melihat semuanya.",
};

/** Steps by menu page. */
const pageSteps: Record<string, GuideStep[]> = {
  "/today": [
    { spot: HEADER, title: "Hari ini", body: "Halaman pertama setelah login. Isinya hanya yang perlu kamu kerjakan." },
    { spot: { heading: "Task saya" }, title: "Task saya", body: "Task yang telat, jatuh tempo hari ini, dan 7 hari ke depan. Klik satu task untuk langsung membukanya." },
    { spot: { heading: "Menunggu keputusanmu" }, title: "Menunggu keputusanmu", body: "Pengajuan yang menunggu kamu setujui atau bayar. Klik untuk melihat detail dan memutuskan." },
    { spot: { heading: "Lead perlu follow-up" }, title: "Lead perlu follow-up", body: "Lead yang sudah beberapa hari tidak ada kabarnya. Hubungi, lalu catat hasilnya di lead itu." },
    { spot: { heading: "Deadline terdekat" }, title: "Deadline terdekat", body: "Yang jatuh temponya sudah dekat atau terlewat." },
  ],

  "/operational/overview": [
    { spot: HEADER, title: "Ringkasan operasional", body: "Gambaran cepat semua project tanpa membuka satu per satu." },
    { spot: STATS, title: "Angka utama", body: "Project aktif, task berjalan, dan yang terlambat saat ini." },
    { spot: { heading: "Task selesai per minggu" }, title: "Task selesai per minggu", body: "Task terhitung selesai saat dipindah ke kolom Done." },
    { spot: { heading: "Update terkini" }, title: "Update terkini", body: "Perubahan terakhir di project yang kamu ikuti. Klik untuk membuka task-nya." },
  ],
  "/operational/projects": [
    { spot: HEADER, title: "Project", body: "Semua project beserta status, deadline, dan jatah revisinya." },
    { spot: { button: "Buat project" }, title: "Buat project", body: "Isi nama, deadline, dan anggotanya. Board task langsung siap dipakai." },
    filterStep,
    { spot: TABLE, title: "Buka satu project", body: "Klik Buka untuk masuk ke board. Di dalamnya ada tab Timeline dan Kontrak, dan tiap tab punya panduannya sendiri." },
  ],
  "/operational/tracker": [
    { spot: HEADER, title: "Activity Tracker", body: "Mencatat jam kerja di browser lewat extension KANTOR." },
    { spot: TABS, title: "Pilih tampilan", body: "Setup Tracker untuk memasang, Aktivitas saya untuk melihat jam kerjamu." },
    { spot: { button: "Download (Chrome)" }, title: "1. Unduh extension", body: "Pilih sesuai browser yang kamu pakai, lalu pasang. Cukup sekali." },
    { spot: { button: "Hubungkan & Aktifkan" }, title: "2. Hubungkan", body: "Setelah terpasang, klik ini supaya extension tersambung ke akunmu dan mulai mencatat." },
  ],
  "/operational/wa-broadcast": [
    { spot: HEADER, title: "WA Broadcast", body: "Kirim pesan WhatsApp satuan atau otomatis dari nomor kantor." },
    { spot: TABS, title: "Bagian-bagiannya", body: "Template untuk isi pesan, Jadwal untuk pengiriman otomatis, dan Log untuk riwayatnya." },
    { spot: { heading: "Koneksi WhatsApp" }, title: "Cek koneksi dulu", body: "Pesan baru bisa terkirim kalau nomor pengirimnya tersambung." },
    { spot: { heading: "Kirim cepat" }, title: "Kirim cepat", body: "Untuk satu pesan langsung ke satu nomor." },
  ],
  "/operational/vps": [
    { spot: HEADER, title: "VPS Monitor", body: "Daftar server beserta kondisi dan masa sewanya." },
    { spot: { button: "Tambah VPS" }, title: "Tambah VPS", body: "Isi data server. Setelah itu buka detailnya untuk menambah pengecekan otomatis." },
    { spot: STATS, title: "Kondisi sekarang", body: "Lihat di sini dulu untuk tahu apakah ada server yang bermasalah." },
    filterStep,
  ],
  "/operational/domains": [
    { spot: HEADER, title: "Domain", body: "Semua domain beserta tanggal perpanjangannya." },
    { spot: { button: "Tambah Domain" }, title: "Tambah domain", body: "Isi nama domainnya, lalu pantau perpanjangan dan DNS-nya dari sini." },
    { spot: STATS, title: "Yang perlu diperhatikan", body: "Domain yang akan atau sudah lewat masa berlakunya terlihat di sini." },
    filterStep,
  ],
  "/operational/invoices": [
    { spot: HEADER, title: "Invoice klien", body: "Urutannya: buat draf, terbitkan, kirim, lalu catat pembayaran sampai lunas." },
    { spot: { button: "Invoice baru" }, title: "Buat draf", body: "Pilih SOW supaya klien, project, dan milestone terisi sendiri. Bisa juga diisi manual." },
    { spot: STATS, title: "Uang yang ditunggu", body: "Total yang belum dibayar, yang lewat jatuh tempo, dan yang masuk bulan ini." },
    filterStep,
    { spot: TABLE, title: "Buka satu invoice", body: "Klik barisnya untuk menerbitkan, mengirim, atau mencatat pembayaran." },
  ],
  "/operational/legal-documents": [
    { spot: HEADER, title: "Dokumen Legal", body: "Buat perjanjian, SOW, SLA, dan BAST dari template perusahaan." },
    { spot: TABS, title: "Dokumen dan pihak", body: "Daftar pihak menyimpan data klien dan mitra, jadi tidak perlu diketik ulang di tiap dokumen." },
    { spot: { button: "Dokumen baru" }, title: "Buat dokumen", body: "Pilih jenisnya dan isi formulirnya. Dari detail dokumen kamu bisa membuat PDF, mengirimnya, lalu menyimpan salinan bertanda tangan." },
    filterStep,
  ],

  "/hris/overview": [
    { spot: HEADER, title: "Ringkasan HRIS", body: "Kondisi karyawan, langganan, dan kas dalam satu layar." },
    { spot: STATS, title: "Angka utama", body: "Jumlah karyawan aktif, langganan berjalan, dan arus kas bulan ini." },
    { spot: { heading: "Perpanjangan 30 hari" }, title: "Perpanjangan terdekat", body: "Langganan yang akan ditagih dalam 30 hari ke depan." },
    { spot: { heading: "Reimbursement terbaru" }, title: "Reimbursement terbaru", body: "Pengajuan terakhir dari tim." },
  ],
  "/hris/employees": [
    { spot: HEADER, title: "Karyawan", body: "Karyawan terdaftar otomatis saat membuat akun. Di sini kamu melengkapi datanya." },
    { spot: TABS, title: "Pilih tampilan", body: "Detail untuk profil, Jam kerja untuk hasil tracker, Gaji untuk angka gajinya." },
    filterStep,
    { spot: TABLE, title: "Buka satu karyawan", body: "Klik Buka untuk melihat atau mengubah profil dan datanya." },
  ],
  "/hris/departments": [
    { spot: HEADER, title: "Departemen", body: "Pembagian tim di kantor." },
    { spot: { button: "Tambah departemen" }, title: "Tambah departemen", body: "Isi nama, fungsi, dan kepala departemennya." },
    { spot: TABLE, title: "Daftar departemen", body: "Ubah atau hapus dari baris masing-masing." },
  ],
  "/hris/finance": [
    { spot: HEADER, title: "Keuangan", body: "Catatan pemasukan dan pengeluaran kantor." },
    { spot: { button: "Transaksi baru" }, title: "Catat transaksi", body: "Isi jenis, kategori, dan jumlahnya. Transaksi baru masih berupa draf." },
    { spot: TABS, title: "Transaksi dan Dashboard", body: "Transaksi untuk mencatat, Dashboard untuk melihat tren setahun." },
    filterStep,
    { spot: TABLE, title: "Ajukan dan setujui", body: "Klik Ajukan di baris transaksi. Setelah disetujui, angkanya ikut dihitung." },
  ],
  "/hris/reimbursements": [
    { spot: HEADER, title: "Reimbursement", body: "Ganti uang yang kamu pakai untuk keperluan kantor." },
    { spot: { button: "Ajukan reimbursement" }, title: "Ajukan klaim", body: "Isi jumlah dan keperluannya, lalu lampirkan foto struk." },
    { spot: STATS, title: "Pantau statusnya", body: "Klaim menunggu review, disetujui, lalu dibayar." },
    filterStep,
    { spot: TABLE, title: "Buka satu klaim", body: "Bukti dan riwayat persetujuannya ada di dalam." },
  ],
  "/hris/kasbon": [
    { spot: HEADER, title: "Kasbon", body: "Pinjaman dari kantor: diajukan, disetujui, dicairkan, lalu dicicil." },
    { spot: { button: "Ajukan kasbon" }, title: "Ajukan kasbon", body: "Isi jumlah, keperluan, dan rencana cicilannya. HR akan meninjau pengajuanmu." },
    { spot: { button: "Kasbon baru" }, title: "Kasbon baru", body: "Catat kasbon untuk karyawan beserta rencana cicilannya." },
    { spot: { button: "Catat utang kantor" }, title: "Utang kantor", body: "Untuk pinjaman kantor ke pihak luar. Cicilannya dipantau dengan cara yang sama." },
    { spot: STATS, title: "Sisa pinjaman", body: "Sisa yang belum lunas dan pengajuan yang masih menunggu." },
    { spot: TABLE, title: "Buka satu kasbon", body: "Di dalamnya ada riwayat cicilan dan bukti pembayarannya." },
  ],
  "/hris/subscriptions": [
    { spot: HEADER, title: "Langganan", body: "Biaya software dan layanan yang dibayar rutin." },
    { spot: { button: "Tambah langganan" }, title: "Tambah langganan", body: "Isi biaya, tanggal perpanjangan, dan penanggung jawabnya." },
    { spot: STATS, title: "Total biaya", body: "Perkiraan biaya per bulan dan yang sebentar lagi diperpanjang." },
    { spot: TABLE, title: "Daftar langganan", body: "Ubah data atau hapus langganan dari barisnya." },
  ],
  "/hris/payslips": [
    { spot: HEADER, title: "Slip Gaji", body: "Urutannya: pilih bulan, buat draf, periksa PDF-nya, lalu kirim ke email karyawan." },
    { spot: STATS, title: "Kondisi bulan ini", body: "Berapa slip yang belum dibuat, masih draf, dan sudah terkirim." },
    { spot: { button: "Generate draf" }, title: "Buat draf", body: "Centang karyawannya, lalu klik ini. Angkanya diambil dari gaji, bonus yang disetujui, dan reimbursement yang sudah dibayar." },
    { spot: { button: "Kirim Terpilih" }, title: "Kirim", body: "Periksa pratinjaunya dulu. Setelah yakin, centang slipnya dan kirim lewat email." },
  ],
  "/hris/contracts": [
    { spot: HEADER, title: "Kontrak Kerja", body: "Buat PKWT beserta NDA dan HKI dari data karyawan." },
    { spot: { button: "Buat Kontrak" }, title: "Buat kontrak", body: "Pilih karyawan dan jenisnya, lengkapi data legal, simpan draf, lalu Generate untuk mendapat nomor dan PDF." },
    { spot: STATS, title: "Yang perlu ditindaklanjuti", body: "Kontrak aktif, yang masih diproses, dan yang mendekati akhir masa berlaku." },
    { spot: TABLE, title: "Buka satu kontrak", body: "Kirim, tandai sudah ditandatangani, atau perpanjang dari dalam detailnya." },
  ],

  "/marketing/overview": [
    { spot: HEADER, title: "Ringkasan marketing", body: "Campaign, belanja iklan, dan lead dalam satu layar." },
    { spot: STATS, title: "Angka bulan ini", body: "Campaign aktif, belanja iklan, dan hasilnya." },
    { spot: { heading: "ROAS 6 bulan terakhir" }, title: "Tren ROAS", body: "Hasil iklan dibanding biayanya. Angkanya diisi di halaman Metrik Iklan." },
    { spot: { heading: "Lead per tahap" }, title: "Lead per tahap", body: "Di tahap mana lead paling banyak berhenti." },
  ],
  "/marketing/campaigns": [
    { spot: HEADER, title: "Campaign", body: "Semua campaign dari rencana sampai selesai." },
    { spot: { button: "Campaign baru" }, title: "Campaign baru", body: "Isi nama, kanal, PIC, dan jadwalnya." },
    { spot: TABS, title: "Kanban atau tabel", body: "Kanban untuk melihat tahapnya, Tabel untuk membandingkan datanya." },
    { spot: BOARD, title: "Geser kartunya", body: "Pindahkan kartu ke tahap berikutnya saat campaign berjalan. Klik kartu untuk melihat brief, lampiran, dan metriknya." },
  ],
  "/marketing/ads-metrics": [
    { spot: HEADER, title: "Metrik Iklan", body: "Catat belanja dan hasil iklan, lalu bandingkan antar campaign." },
    { spot: { button: "Metrik baru" }, title: "Catat satu metrik", body: "Pilih campaign, lalu isi biaya dan hasilnya." },
    { spot: { button: "Input massal" }, title: "Input massal", body: "Isi banyak baris sekaligus, cocok untuk rekap mingguan." },
    { spot: TABS, title: "Input dan Dashboard", body: "Dashboard menampilkan grafik dari angka yang sudah diisi." },
    filterStep,
  ],
  "/marketing/leads": [
    { spot: HEADER, title: "Leads", body: "Calon klien dari kontak pertama sampai menang atau gagal." },
    { spot: { button: "Lead baru" }, title: "Tambah lead", body: "Isi manual, atau pakai Import CSV untuk banyak lead sekaligus." },
    { spot: { button: "Form website" }, title: "Lead dari website", body: "Petunjuk menyambungkan formulir website, supaya lead masuk otomatis ke sini." },
    { spot: TABS, title: "Pipeline atau tabel", body: "Di Pipeline, geser kartu saat statusnya berubah." },
    { spot: { button: "Perlu follow-up" }, title: "Perlu follow-up", body: "Tampilkan hanya lead yang sudah lama didiamkan. Catat follow-up di lead-nya supaya tandanya hilang." },
  ],

  "/admin/audit-logs": [
    { spot: HEADER, title: "Log Audit", body: "Siapa mengubah apa, dan kapan." },
    { spot: STATS, title: "Ringkasan aktivitas", body: "Jumlah perubahan dan modul yang paling ramai." },
    { spot: FILTERS, title: "Cari kejadian", body: "Saring menurut orang, modul, atau tanggal, lalu klik Tampilkan." },
    { spot: TABLE, title: "Lihat detailnya", body: "Buka satu baris untuk melihat data sebelum dan sesudah diubah." },
  ],
  "/admin/roles": [
    { spot: HEADER, title: "Role", body: "Role menentukan menu dan tombol yang bisa dipakai seseorang." },
    { spot: { button: "Buat Role" }, title: "Buat role", body: "Beri nama, lalu centang izin yang dibutuhkan saja." },
    { spot: TABLE, title: "Ubah izin", body: "Buka satu role untuk mengubah izinnya. Berlaku untuk semua orang yang memakai role itu." },
  ],
  "/admin/users": [
    { spot: HEADER, title: "Pengguna", body: "Semua akun beserta role-nya." },
    { spot: TABLE, title: "Atur akses", body: "Ubah role dari baris orangnya. Akses bisa dicabut tanpa menghapus akunnya." },
  ],
  "/admin/settings": [
    { spot: HEADER, title: "Pengaturan", body: "Berlaku untuk seluruh kantor. Tiap bagian disimpan sendiri-sendiri." },
    { spot: { heading: "Role awal pengguna baru" }, title: "Akses pengguna baru", body: "Role yang otomatis didapat orang saat pertama mendaftar." },
    { spot: { heading: "Email Dokumen" }, title: "Email dokumen", body: "Email pengirim untuk slip gaji, kontrak, dokumen legal, dan invoice." },
    { spot: { heading: "Profil Perusahaan" }, title: "Profil perusahaan", body: "Nama, alamat, dan logo yang dicetak di semua dokumen." },
    { spot: { heading: "Pengingat follow-up lead" }, title: "Pengingat lead", body: "Setelah berapa hari lead dianggap didiamkan, dan lewat apa sales diingatkan." },
  ],
  "/admin/registration": [
    { spot: HEADER, title: "Registrasi", body: "Siapa saja yang boleh membuat akun sendiri." },
    { spot: { heading: "Aktivasi" }, title: "Aktivasi", body: "Nyalakan pendaftaran dan batasi ke domain email kantor." },
    { spot: { heading: "Kode Registrasi" }, title: "Kode registrasi", body: "Bagikan kode ini ke orang baru. Ganti kodenya kalau sudah tersebar." },
  ],
  "/profile": [
    { spot: HEADER, title: "Profil saya", body: "Data dan keamanan akunmu." },
    { spot: { button: "Edit Profil" }, title: "Lengkapi data", body: "Pastikan data dan nomormu benar, karena dipakai untuk notifikasi dan dokumen." },
    { spot: { heading: "Keamanan akun" }, title: "Keamanan akun", body: "Ganti kata sandi di sini. Setelah itu kamu diminta login ulang." },
    { spot: { heading: "Access Token" }, title: "Hubungkan ke AI", body: "Buat token supaya Claude bisa membaca dan mengerjakan data KANTOR atas namamu." },
  ],
};

const profileItem = { to: "/profile", label: "Profil Saya", icon: User };

/** Guides of the pages inside a project or an invoice. */
const detailGuides: { path: RegExp; view?: string; guide: Guide }[] = [
  {
    path: /^\/operational\/projects\/[^/]+$/,
    view: "timeline",
    guide: {
      id: "project-timeline",
      label: "Timeline project",
      icon: ChartNoAxesGantt,
      steps: [
        { spot: TABS, title: "Timeline", body: "Jadwal project, diambil langsung dari task di board." },
        { spot: TABLE, title: "Cara membacanya", body: "Satu baris satu task, dari tanggal mulai sampai deadline. Garis merah pucat berarti deadline lewat dan task belum selesai. Klik task untuk mengubah tanggalnya." },
        { spot: { heading: "Belum dijadwalkan" }, title: "Belum dijadwalkan", body: "Task tanpa deadline belum masuk timeline. Klik untuk mengisi tanggalnya." },
      ],
    },
  },
  {
    path: /^\/operational\/projects\/[^/]+$/,
    view: "contract",
    guide: {
      id: "project-contract",
      label: "Kontrak project",
      icon: Handshake,
      steps: [
        { spot: TABS, title: "Kontrak", body: "Batas waktu dan jatah revisi yang disepakati dengan klien." },
        { spot: { button: "Atur kontrak" }, title: "Isi kontraknya dulu", body: "Pilih SOW supaya tanggalnya terisi, lalu tulis berapa kali revisi yang disepakati." },
        { spot: STATS, title: "Sisa jatah", body: "Sisa waktu, revisi yang terpakai, dan biaya tambahan dari revisi." },
        { spot: { button: "Ubah kontrak" }, title: "Ubah kesepakatan", body: "Kalau klien setuju memperpanjang atau menambah revisi, ubah di sini." },
        { spot: { button: "Catat revisi" }, title: "Catat tiap permintaan", body: "Setiap klien minta revisi, catat di sini. Kalau jatahnya habis, revisi otomatis ditandai di luar kontrak." },
      ],
    },
  },
  {
    path: /^\/operational\/projects\/[^/]+$/,
    view: "board",
    guide: {
      id: "project-board",
      label: "Board project",
      icon: SquareKanban,
      steps: [
        { spot: TABS, title: "Isi project", body: "Board untuk kerja harian, Timeline untuk jadwal, Kontrak untuk jatah revisi, Pengaturan untuk data project dan anggota." },
        { spot: FILTERS, title: "Saring task", body: "Cari judul, atau tampilkan task milik satu orang saja." },
        { spot: BOARD, title: "Geser kartunya", body: "Pindahkan kartu saat statusnya berubah. Klik kartu untuk mengisi PIC, tanggal mulai, dan deadline." },
      ],
    },
  },
  {
    path: /^\/operational\/invoices\/[^/]+$/,
    guide: {
      id: "invoice-detail",
      label: "Isi invoice",
      icon: ReceiptText,
      steps: [
        { spot: HEADER, title: "Satu invoice", body: "Statusnya selalu terlihat di sini. Nomor dibuat saat invoice diterbitkan." },
        { spot: { button: "Terbitkan" }, title: "Terbitkan", body: "Periksa rinciannya dulu. Setelah terbit, invoice mendapat nomor dan bisa dikirim." },
        { spot: { button: "Kirim email" }, title: "Kirim ke klien", body: "PDF-nya ikut terlampir otomatis." },
        { spot: { button: "Catat pembayaran" }, title: "Catat pembayaran", body: "Boleh bertahap. Invoice jadi lunas begitu sisanya nol." },
        { spot: { heading: "PDF" }, title: "Pratinjau", body: "Persis seperti yang diterima klien. Bisa diunduh juga." },
      ],
    },
  },
];

function pageGuide(item: { to: string; label: string; icon: LucideIcon }): Guide | null {
  const steps = pageSteps[item.to];
  return steps ? { id: item.to, label: item.label, icon: item.icon, page: item.to, steps } : null;
}

/** The guide of the page a person is on. */
export function guideForLocation(pathname: string, view: string | undefined): Guide | null {
  const path = pathname.replace(/\/$/, "");
  const detail = detailGuides.find(
    (entry) => entry.path.test(path) && (entry.view === undefined || entry.view === (view ?? "board")),
  );
  if (detail) {
    return detail.guide;
  }
  const items = [todayNavItem, profileItem, ...navSections.flatMap((section) => section.items)];
  const item = items.find((entry) => entry.to === path);
  return item ? pageGuide(item) : null;
}

export interface GuideGroup {
  label: string;
  guides: Guide[];
}

/** Every guide a person can use. `sections` is the menu as they see it. */
export function guideGroups(sections: NavSection[]): GuideGroup[] {
  const isGuide = (guide: Guide | null): guide is Guide => guide !== null;
  const general = [...(sections.length > 0 ? [todayNavItem] : []), profileItem].map(pageGuide).filter(isGuide);

  return [
    { label: "Umum", guides: general },
    ...sections.map((section) => ({ label: section.label, guides: section.items.map(pageGuide).filter(isGuide) })),
  ].filter((group) => group.guides.length > 0);
}
