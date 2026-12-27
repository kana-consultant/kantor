import type { LucideIcon } from "lucide-react";
import { ChartNoAxesGantt, Handshake, ReceiptText, SquareKanban, User } from "lucide-react";

import { navSections, todayNavItem, type NavSection } from "@/lib/navigation";

/** The part of the page a step lights up: a CSS selector, a button by the start
 *  of its text, the card or section under a heading, or a field of the open
 *  form by the start of its label. */
export type Spot = string | { button: string } | { heading: string } | { field: string };

export interface GuideStep {
  spot: Spot;
  title: string;
  /** One or two short sentences: people do not read more. */
  body: string;
  /** What to do, in order. */
  order?: string[];
  /** What the words on screen mean. */
  points?: [term: string, meaning: string][];
  example?: string;
  /** The button or card that opens the form this step is about. The guide opens
   *  it and closes it again, without filling in or saving anything. */
  opens?: Spot;
}

/** The last step: the person does it themselves, in the real form. */
export interface GuidePractice {
  opens: Spot;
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
  practice?: GuidePractice;
}

interface PageGuide {
  steps: GuideStep[];
  practice?: GuidePractice;
}

const HEADER = '#konten [data-spot="header"]';
const TABS = '#konten [data-spot="tabs"]';
const BOARD = '#konten [data-spot="board"]';
const FIRST_CARD = `${BOARD} [data-card]`;
const FIRST_CAMPAIGN = `${BOARD} [id^="campaign-card-"]`;
const STATS = "#konten .stat-strip";
const FILTERS = "#konten :is(.filter-bar, .filter-panel)";
const TABLE = "#konten .table-shell";
const INVOICE_ITEMS = '[data-modal-root="open"] section[aria-label="Item invoice"]';

const newProject: Spot = { button: "Buat project" };
const newVps: Spot = { button: "Tambah VPS" };
const newDomain: Spot = { button: "Tambah Domain" };
const newInvoice: Spot = { button: "Invoice baru" };
const newLegalDocument: Spot = { button: "Dokumen baru" };
const newDepartment: Spot = { button: "Tambah departemen" };
const newTransaction: Spot = { button: "Transaksi baru" };
const newClaim: Spot = { button: "Ajukan reimbursement" };
const askLoan: Spot = { button: "Ajukan kasbon" };
const recordLoan: Spot = { button: "Kasbon baru" };
const newSubscription: Spot = { button: "Tambah langganan" };
const newCampaign: Spot = { button: "Campaign baru" };
const newMetric: Spot = { button: "Metrik baru" };
const newLead: Spot = { button: "Lead baru" };
const websiteForm: Spot = { button: "Form website" };
const setContract: Spot = { button: "Atur kontrak" };
const newRevision: Spot = { button: "Catat revisi" };
const recordPayment: Spot = { button: "Catat pembayaran" };

/** Guides by menu page. */
const pageGuides: Record<string, PageGuide> = {
  "/today": {
    steps: [
      { spot: HEADER, title: "Mulai dari sini, tiap pagi", body: "Semua yang nunggu kamu sudah dikumpulin. Nggak perlu keliling menu." },
      { spot: { heading: "Task saya" }, title: "Kerjaanmu", body: "Yang telat paling atas, beresin itu dulu. Klik buat langsung buka task-nya." },
      { spot: { heading: "Menunggu keputusanmu" }, title: "Ada yang nungguin kamu", body: "Pengajuan teman-teman berhenti di sini sampai kamu putuskan. Jangan lama-lama, ya." },
      { spot: { heading: "Lead perlu follow-up" }, title: "Jangan di-ghosting", body: "Calon klien ini sudah beberapa hari tanpa kabar. Hubungi, lalu catat hasilnya." },
      { spot: { heading: "Deadline terdekat" }, title: "Sebentar lagi jatuh tempo", body: "Project, invoice, dan langganan yang tanggalnya sudah dekat." },
    ],
  },

  "/operational/overview": {
    steps: [
      { spot: STATS, title: "Sehat nggak project kita?", body: "Lihat angka terlambat dulu. Naik terus? Ada tim yang butuh bantuan." },
      { spot: { heading: "Task selesai per minggu" }, title: "Seberapa ngebut tim ini", body: "Task baru dihitung kalau kartunya sudah di kolom Done. Jadi, rajin geser ya." },
      { spot: { heading: "Update terkini" }, title: "Siapa habis ngapain", body: "Perubahan terakhir di project kamu. Klik buat buka task-nya." },
    ],
  },
  "/operational/projects": {
    steps: [
      { spot: HEADER, title: "Satu kerjaan, satu project", body: "Task, jadwal, sampai jatah revisi klien, semuanya ngumpul di dalamnya." },
      { opens: newProject, spot: { field: "Nama project" }, title: "Kasih nama yang jelas", body: "Biar gampang dicari nanti.", example: "“Aplikasi Kopi Senja”, bukan “Project baru”." },
      { opens: newProject, spot: { field: "Deadline" }, title: "Kapan harus kelar?", body: "Kalau sudah dekat, project ini nongol sendiri di Hari ini." },
      { opens: newProject, spot: { field: "Anggota project" }, title: "Ajak timnya", body: "Cuma anggota yang bisa dikasih task. Nambah orang nanti juga bisa." },
      { spot: TABLE, title: "Masuk ke board", body: "Klik Buka. Di dalam, klik Panduan lagi kalau bingung." },
    ],
    practice: { opens: newProject, body: "Bikin satu project. Board-nya langsung jadi, tinggal isi task." },
  },
  "/operational/tracker": {
    steps: [
      { spot: HEADER, title: "Jam kerja, dicatat otomatis", body: "Yang dicatat cuma alamat dan judul halaman. Ketikan dan kata sandimu aman." },
      {
        spot: { button: "Unduh ekstensi" },
        title: "Pasang dulu, sekali aja",
        body: "Cuma tiga langkah:",
        order: ["Unduh, lalu buka ZIP-nya.", "Buka chrome://extensions, nyalakan Developer mode.", "Klik Load unpacked, pilih foldernya."],
      },
      { spot: { button: "Sudah kupasang" }, title: "Sudah dipasang?", body: "Klik ini. Habis itu tinggal klik Hubungkan & Aktifkan, beres." },
      { spot: { button: "Hubungkan & Aktifkan" }, title: "Nyalakan", body: "Satu klik, langsung jalan. Bisa kamu matikan kapan aja." },
      { spot: { button: "Kelola tracker" }, title: "Mau berhenti dulu?", body: "Matikan dari sini. Data nggak masuk? Sambungkan lagi juga di sini." },
      { spot: FILTERS, title: "Pilih harinya", body: "Hari ini, seminggu terakhir, atau tanggal yang kamu mau." },
      { spot: TABS, title: "Punya tim?", body: "Lihat jam kerja mereka di Aktivitas tim. Situs mana yang produktif diatur di Kategori situs." },
    ],
  },
  "/operational/wa-broadcast": {
    steps: [
      { spot: { heading: "Koneksi WhatsApp" }, title: "Nyambung dulu, baru kirim", body: "Belum tersambung? Minta admin nyalakan lewat tab Pengaturan." },
      { spot: { heading: "Kirim cepat" }, title: "Kirim satu pesan", body: "Isi nomor, tulis pesan, kirim. Beres." },
      { spot: TABS, title: "Biar jalan sendiri", body: "Tulis pesannya di Template, atur waktunya di Jadwal, cek hasilnya di Log." },
    ],
  },
  "/operational/vps": {
    steps: [
      { spot: HEADER, title: "Server dijagain di sini", body: "Biar kita tahu server mati sebelum klien yang ngasih tahu." },
      { opens: newVps, spot: { field: "Label" }, title: "Kasih nama yang jelas", body: "Nama ini yang muncul di notifikasi.", example: "“Produksi Kopi Senja”, bukan “server-3”." },
      { opens: newVps, spot: { field: "Tanggal perpanjangan" }, title: "Ini jangan sampai kosong", body: "Diingatkan 7 hari sebelumnya, jadi nggak ada server mati gara-gara lupa bayar." },
      { spot: STATS, title: "Situs nggak bisa dibuka?", body: "Cek sini dulu. Down berarti server-nya memang nggak jawab." },
    ],
    practice: { opens: newVps, body: "Tambahkan satu server, lalu buka detailnya buat pasang pengecekan otomatis." },
  },
  "/operational/domains": {
    steps: [
      { spot: HEADER, title: "Domain lewat = situs hilang", body: "Catat semua di sini, nanti diingatkan mulai 30 hari sebelumnya." },
      { opens: newDomain, spot: { field: "Nama domain" }, title: "Tulis domainnya aja", body: "Tanpa https:// dan tanpa www.", example: "namaperusahaan.com" },
      { opens: newDomain, spot: { field: "Sinkron WHOIS" }, title: "Malas cari tanggalnya?", body: "Nyalakan ini, tanggal berakhirnya diisi otomatis." },
      { spot: STATS, title: "Yang merah duluan", body: "Domain yang hampir habis atau DNS-nya bermasalah kelihatan di sini." },
    ],
    practice: { opens: newDomain, body: "Tambahkan satu domain, nyalakan sinkron WHOIS, lalu lupakan." },
  },
  "/operational/invoices": {
    steps: [
      { spot: HEADER, title: "Dari nagih sampai cair", body: "Buat draf, terbitkan, kirim, catat uangnya. Gitu aja." },
      { opens: newInvoice, spot: { field: "Ambil dari SOW" }, title: "Jalan pintas", body: "Punya SOW? Pilih di sini, klien dan milestone-nya langsung keisi." },
      { opens: newInvoice, spot: { field: "Klien" }, title: "Nggak punya SOW? Santai", body: "Pilih kliennya di sini. Belum ada? Klik Klien baru." },
      { opens: newInvoice, spot: { field: "Jatuh tempo" }, title: "Kapan harus dibayar?", body: "Kita diingatkan sehari sebelumnya, lalu tiap minggu sampai lunas." },
      { opens: newInvoice, spot: INVOICE_ITEMS, title: "Isi rinciannya", body: "Satu baris satu kerjaan. Pajak dan total dihitungkan." },
      { spot: STATS, title: "Uang yang belum masuk", body: "Mulai dari yang lewat jatuh tempo. Itu yang perlu ditagih hari ini." },
    ],
    practice: { opens: newInvoice, body: "Bikin satu draf. Aman kok, draf nggak terkirim ke siapa-siapa dan bisa dihapus." },
  },
  "/operational/legal-documents": {
    steps: [
      { spot: HEADER, title: "Perjanjian tanpa ngetik ulang", body: "Isi form, dokumennya jadi. Tinggal generate, kirim, tanda tangan." },
      {
        opens: newLegalDocument,
        spot: { field: "Jenis dokumen" },
        title: "Yang mana, ya?",
        body: "Paling sering dipakai:",
        points: [
          ["SOW", "lingkup kerja dan harga."],
          ["Freelance", "kontrak talent lepas."],
          ["BAST", "bukti serah terima."],
        ],
      },
      { spot: TABS, title: "Isi data klien sekali aja", body: "Simpan di Daftar pihak, lalu pakai terus di dokumen dan invoice." },
    ],
    practice: { opens: newLegalDocument, body: "Bikin satu draf. Nomornya baru kepakai saat di-generate, jadi bebas coba-coba." },
  },

  "/hris/overview": {
    steps: [
      { spot: STATS, title: "Kabar kantor bulan ini", body: "Orang, langganan, dan uang keluar-masuk dalam satu lirikan." },
      { spot: { heading: "Perpanjangan 30 hari" }, title: "Sebentar lagi ketagih", body: "Ada yang sudah nggak dipakai? Stop sebelum kepotong." },
      { spot: { heading: "Reimbursement terbaru" }, title: "Klaim terbaru", body: "Klik buat lihat bukti dan statusnya." },
    ],
  },
  "/hris/employees": {
    steps: [
      { spot: HEADER, title: "Karyawan daftar sendiri", body: "Begitu bikin akun, namanya langsung muncul. Kamu tinggal lengkapi datanya." },
      { spot: TABS, title: "Tiga kacamata", body: "Detail buat profil, Jam kerja buat hasil tracker, Gaji ya buat gaji." },
      { spot: TABLE, title: "Buka satu orang", body: "Pastikan nama dan rekeningnya benar, soalnya dipakai di slip gaji.", example: "Ada yang resign? Ubah statusnya, jangan dihapus." },
    ],
  },
  "/hris/departments": {
    steps: [
      { spot: HEADER, title: "Siapa masuk tim mana", body: "Departemen muncul di profil dan kontrak kerja." },
      { opens: newDepartment, spot: { field: "Kepala departemen" }, title: "Siapa kaptennya?", body: "Belum ada? Kosongkan dulu, isi nanti." },
      { spot: TABLE, title: "Mau hapus?", body: "Pindahkan dulu orang-orangnya ke tim lain." },
    ],
    practice: { opens: newDepartment, body: "Tambahkan tim yang belum ada di daftar." },
  },
  "/hris/finance": {
    steps: [
      { spot: HEADER, title: "Uang masuk, uang keluar", body: "Catat, ajukan, disetujui, baru masuk hitungan." },
      { opens: newTransaction, spot: { field: "Tipe" }, title: "Masuk atau keluar?", body: "Pilih ini dulu, kategorinya ngikut." },
      { opens: newTransaction, spot: { field: "Tanggal" }, title: "Tanggal uangnya pindah", body: "Bukan tanggal kamu nyatat, biar laporan bulanannya pas." },
      { opens: newTransaction, spot: { field: "Deskripsi" }, title: "Bikin orang lain paham", body: "Yang memeriksa cuma baca tulisan ini.", example: "“Sewa kantor Desember 2026”." },
      { spot: TABLE, title: "Jangan lupa Ajukan", body: "Tombolnya di tiap baris. Selama masih draf, angkanya belum dihitung." },
      { spot: TABS, title: "Suka grafik?", body: "Buka Dashboard buat lihat tren 12 bulan." },
    ],
    practice: { opens: newTransaction, body: "Catat satu transaksi. Masih draf, jadi salah pun bisa diubah." },
  },
  "/hris/reimbursements": {
    steps: [
      { spot: HEADER, title: "Nombok? Kantor ganti", body: "Ajukan, disetujui, dibayar. Kamu dikabari sampai uangnya cair." },
      { opens: newClaim, spot: { field: "Judul" }, title: "Buat apa?", body: "Ini yang pertama dibaca atasanmu.", example: "“Ojek ke kantor Kopi Senja”." },
      { opens: newClaim, spot: { field: "Jumlah" }, title: "Samakan dengan struk", body: "Angka dan tanggalnya harus cocok, biar nggak bolak-balik." },
      { opens: newClaim, spot: { field: "Lampiran reimbursement" }, title: "No struk, no cuan", body: "Foto struknya sampai terbaca jelas. Maksimal 5 file." },
      { spot: STATS, title: "Sudah sampai mana?", body: "Diajukan, Disetujui, Dibayar. Kalau ditolak, buka klaimnya buat baca alasannya." },
    ],
    practice: { opens: newClaim, body: "Siapkan fotonya, lalu ajukan klaim pertamamu." },
  },
  "/hris/kasbon": {
    steps: [
      { spot: HEADER, title: "Pinjam, cicil, lunas", body: "Semua tercatat, jadi nggak ada drama siapa utang berapa." },
      { opens: askLoan, spot: { field: "Keperluan" }, title: "Buat apa?", body: "Singkat dan jujur aja, HR yang baca.", example: "“Servis motor”." },
      { opens: askLoan, spot: { field: "Nominal pinjaman" }, title: "Pinjam berapa?", body: "Pilih cicilan yang sanggup kamu bayar.", example: "Rp 2.400.000 dicicil 4 kali = Rp 600.000 sebulan." },
      { opens: recordLoan, spot: { field: "Karyawan" }, title: "Catat buat karyawan", body: "Buat yang minta lewat kamu. Tetap perlu disetujui dulu." },
      { opens: recordLoan, spot: { field: "Nominal pinjaman" }, title: "Berapa dan berapa kali?", body: "Rencana cicilan boleh kosong kalau belum sepakat.", example: "Rp 6.000.000 dicicil 6 kali = Rp 1.000.000 sebulan." },
      { spot: { button: "Catat utang kantor" }, title: "Kalau kantor yang ngutang", body: "Pinjaman ke bank atau pihak luar dicatat lewat sini." },
      { spot: TABLE, title: "Bayar cicilan", body: "Buka kasbonnya, kirim bukti transfer. Sisanya berkurang setelah dicek HR." },
    ],
    practice: { opens: askLoan, body: "Isi pengajuanmu. HR langsung dikabari, jadi kirim kalau memang butuh, ya." },
  },
  "/hris/subscriptions": {
    steps: [
      { spot: HEADER, title: "Langganan yang suka kelupaan", body: "Catat semua, biar nggak bayar software yang nggak dipakai." },
      { opens: newSubscription, spot: { field: "Biaya" }, title: "Sekali tagih berapa?", body: "Yang tahunan otomatis dirata-rata per bulan." },
      { opens: newSubscription, spot: { field: "Tanggal perpanjangan" }, title: "Kapan ditagih lagi?", body: "Diingatkan 30, 7, dan 1 hari sebelumnya." },
      { opens: newSubscription, spot: { field: "Kredensial login" }, title: "Akun bersama? Taruh sini", body: "Terenkripsi. Jauh lebih aman daripada di chat." },
      { spot: STATS, title: "Total per bulan", body: "Lirik sebulan sekali, cari yang bisa distop." },
    ],
    practice: { opens: newSubscription, body: "Tambahkan satu layanan yang masih dibayar kantor." },
  },
  "/hris/payslips": {
    steps: [
      { spot: HEADER, title: "Slip gaji, sebulan sekali", body: "Pilih bulan, buat draf, cek, kirim." },
      { spot: { button: "Generate draf" }, title: "Biar sistem yang ngitung", body: "Gaji, bonus, dan reimbursement digabung otomatis. Belum terkirim kok." },
      { spot: TABLE, title: "Cek dulu, serius", body: "Buka PDF-nya satu per satu. Salah angka? Betulkan datanya, generate lagi." },
      { spot: { button: "Kirim Terpilih" }, title: "Kirim ke email", body: "Cuma yang dicentang yang dikirim, dan kamu lihat daftarnya dulu." },
    ],
  },
  "/hris/contracts": {
    steps: [
      { spot: HEADER, title: "Kontrak kerja, tinggal isi", body: "PKWT, NDA, dan HKI jadi sekaligus. Generate, kirim, tanda tangan." },
      { spot: { button: "Buat Kontrak" }, title: "Siapkan KTP-nya", body: "NIK, alamat, dan tanggal lahir wajib ada. Gajinya diambil dari data gaji." },
      { spot: STATS, title: "Siapa yang mau habis?", body: "Putuskan perpanjang atau tidak sebelum masanya lewat." },
    ],
  },

  "/marketing/overview": {
    steps: [
      { spot: STATS, title: "Iklannya jalan nggak?", body: "Belanja naik tapi lead segitu-gitu aja? Ada campaign yang perlu dicek." },
      { spot: { heading: "ROAS 6 bulan terakhir" }, title: "ROAS itu apa?", body: "Pendapatan dibagi belanja iklan. Di bawah 1x artinya rugi.", example: "belanja 5 juta, hasil 15 juta = 3x." },
      { spot: { heading: "Lead per tahap" }, title: "Macetnya di mana?", body: "Numpuk di Baru? Berarti belum pada dihubungi." },
    ],
  },
  "/marketing/campaigns": {
    steps: [
      { spot: HEADER, title: "Satu campaign, satu kartu", body: "Brief, file, metrik, dan lead-nya ngumpul di situ." },
      { opens: newCampaign, spot: { field: "Kanal" }, title: "Tayang di mana?", body: "Pilih kanalnya, lalu tahapnya. Tahap menentukan kolom kartunya." },
      { opens: newCampaign, spot: { field: "Teks brief" }, title: "Brief yang nggak bikin nanya lagi", body: "Buat siapa, pesannya apa, gayanya gimana.", example: "“Buat pemilik UMKM, santai, tombol ke WhatsApp.”" },
      { spot: BOARD, title: "Geser, geser, geser", body: "Tarik kartu ke tahap berikutnya. Di HP, tahan dulu sebentar." },
      { opens: FIRST_CAMPAIGN, spot: { button: "Ringkasan" }, title: "Klik kartunya", body: "File di Lampiran, hasil iklan di Metrik iklan, calon klien di Leads." },
    ],
    practice: { opens: newCampaign, body: "Bikin satu campaign, lalu coba geser kartunya." },
  },
  "/marketing/ads-metrics": {
    steps: [
      { spot: HEADER, title: "Kalkulatornya sudah di sini", body: "Salin angka dari Meta atau Google Ads, sisanya dihitungkan." },
      { opens: newMetric, spot: { field: "Tanggal mulai" }, title: "Periode yang mana?", body: "Samakan dengan laporan di platform iklannya.", example: "1 sampai 7 Desember." },
      { opens: newMetric, spot: { field: "Belanja" }, title: "Keluar berapa, dapat berapa", body: "Dari dua angka ini ketahuan ROAS-nya.", example: "3 juta jadi 9 juta = 3x." },
      { spot: { button: "Input massal" }, title: "Rekap banyak sekaligus", body: "Beberapa campaign, satu form." },
      { spot: TABS, title: "Cari juaranya", body: "Buka Dashboard buat lihat campaign mana yang layak ditambah budget." },
    ],
    practice: { opens: newMetric, body: "Isi angka minggu lalu, lalu intip ROAS-nya di Dashboard." },
  },
  "/marketing/leads": {
    steps: [
      { spot: HEADER, title: "Rumahnya calon klien", body: "Semua yang tanya-tanya jasa kita dicatat di sini, biar nggak ada yang hilang." },
      { opens: newLead, spot: { field: "Sumber kanal" }, title: "Tahu kita dari mana?", body: "Penting, biar ketahuan promosi mana yang manjur." },
      { opens: websiteForm, spot: { field: "Alamat form" }, title: "Lead masuk sendiri", body: "Kasih alamat ini ke developer website. Isian form langsung mendarat di sini." },
      { spot: BOARD, title: "Geser sampai Menang", body: "Statusnya berubah? Pindahkan kartunya. Di HP, tahan dulu sebentar." },
      { opens: FIRST_CARD, spot: { button: "Tambah follow-up" }, title: "Habis ngobrol, catat", body: "Biar yang lanjutin nggak nanya dari awal.", example: "“Minta contoh kerjaan, kirim Senin.”" },
      { spot: { button: "Perlu follow-up" }, title: "Yang kelamaan dicuekin", body: "Klik buat lihat siapa yang perlu dihubungi hari ini." },
    ],
    practice: { opens: newLead, body: "Catat satu orang yang terakhir tanya-tanya ke kantor." },
  },

  "/admin/audit-logs": {
    steps: [
      { spot: HEADER, title: "CCTV-nya KANTOR", body: "Data berubah tapi nggak ada yang ngaku? Jawabannya di sini." },
      { spot: FILTERS, title: "Persempit dulu", body: "Pilih orang, modul, atau tanggal, lalu klik Tampilkan." },
      { spot: TABLE, title: "Sebelum vs sesudah", body: "Buka satu baris buat lihat bedanya. Angka gaji tetap disamarkan." },
    ],
  },
  "/admin/roles": {
    steps: [
      { spot: HEADER, title: "Siapa boleh ngapain", body: "Menu dan tombol tiap orang ngikut role-nya." },
      { spot: { button: "Buat Role" }, title: "Secukupnya aja", body: "Kasih izin sesedikit mungkin. Kurang? Tambah nanti." },
      { spot: TABLE, title: "Hati-hati di sini", body: "Ubah satu role, semua yang memakainya ikut berubah. Cek jumlah penggunanya dulu." },
    ],
  },
  "/admin/users": {
    steps: [
      { spot: HEADER, title: "Semua akun ada di sini", body: "Yang baru daftar langsung muncul." },
      { spot: TABLE, title: "Atur aksesnya", body: "Cukup pilih satu role. Mau cabut semua akses? Kosongkan role-nya." },
    ],
  },
  "/admin/settings": {
    steps: [
      { spot: HEADER, title: "Berlaku buat satu kantor", body: "Tiap bagian punya tombol simpan sendiri. Jangan lupa diklik." },
      { spot: { heading: "Role awal pengguna baru" }, title: "Akses anak baru", body: "Pilih yang paling terbatas dulu, naikkan belakangan." },
      { spot: { heading: "Email Dokumen" }, title: "Wajib, biar bisa kirim", body: "Slip gaji, kontrak, dan invoice berangkat dari sini. Pakai App Password Gmail, bukan kata sandi biasa." },
      { spot: { heading: "Profil Perusahaan" }, title: "Kop surat kita", body: "Nama, alamat, dan logo ini tercetak di semua dokumen. Cek typo, ya." },
      { spot: { heading: "Pengingat follow-up lead" }, title: "Batas sabar nunggu lead", body: "Berapa hari didiamkan sebelum sales diingatkan." },
    ],
  },
  "/admin/registration": {
    steps: [
      { spot: { heading: "Aktivasi" }, title: "Buka pintunya", body: "Batasi ke email kantor, biar orang luar nggak ikut masuk." },
      { spot: { heading: "Kode Registrasi" }, title: "Kode rahasia", body: "Bagikan ke yang mau daftar aja. Bocor? Ganti di sini." },
    ],
  },
  "/profile": {
    steps: [
      { spot: { button: "Edit Profil" }, title: "Ini kamu", body: "Cek telepon dan rekeningmu, HR pakai data ini." },
      { spot: { heading: "Keamanan akun" }, title: "Ganti kata sandi", body: "Jangan samakan dengan akun lain. Habis ini login ulang." },
      { spot: { heading: "Access Token" }, title: "Suruh AI kerja", body: "Buat token, tempel di Claude, lalu tanya.", example: "“Task apa yang harus kelar minggu ini?”" },
    ],
  },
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
        { spot: TABS, title: "Jadwal yang jadi sendiri", body: "Diambil dari tanggal task di board. Nggak perlu bikin dua kali." },
        { spot: TABLE, title: "Baca garisnya", body: "Satu garis satu task. Merah pucat? Lewat deadline. Klik buat ganti tanggalnya." },
        { spot: { heading: "Belum dijadwalkan" }, title: "Yang belum punya tanggal", body: "Klik, isi deadline-nya, langsung masuk timeline." },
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
        { spot: TABS, title: "Anti revisi tanpa ujung", body: "Catat jatahnya, catat tiap permintaan. Lewat jatah? Kamu punya bukti." },
        { opens: setContract, spot: { field: "Jatah revisi" }, title: "Sepakat berapa kali?", body: "Isi sesuai perjanjian. Kosongkan kalau nggak dibatasi." },
        { spot: STATS, title: "Lirik ini sebelum bilang iya", body: "Sisa waktu, revisi yang terpakai, dan biaya tambahannya." },
        { opens: newRevision, spot: { field: "Yang diminta" }, title: "Klien minta apa lagi?", body: "Sekecil apa pun, catat.", example: "“Ganti warna tombol bayar”." },
        { opens: newRevision, spot: { field: "Biaya tambahan" }, title: "Di luar jatah? Boleh nagih", body: "Isi biayanya, nanti dijumlahkan." },
      ],
      practice: { opens: newRevision, body: "Catat permintaan terakhir klien. Yang ditolak nggak ngurangin jatah." },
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
        { spot: BOARD, title: "Satu kartu, satu kerjaan", body: "Pegang titik-titik di pojok kartu, tarik ke kanan sampai Done. Puas, kan?" },
        { opens: { button: "Form lengkap" }, spot: { field: "Judul" }, title: "Mulai dengan kata kerja", body: "Biar jelas harus ngapain.", example: "“Buat halaman menu”, bukan “menu”." },
        { opens: { button: "Form lengkap" }, spot: { field: "PIC" }, title: "Siapa yang ngerjain?", body: "Satu orang aja. Task-nya langsung muncul di Hari ini miliknya." },
        { opens: { button: "Form lengkap" }, spot: { field: "Deadline" }, title: "Kasih deadline", body: "Tanpa ini, task nggak masuk Timeline dan nggak ada yang ngingetin." },
        { spot: TABS, title: "Masih ada tab lain", body: "Timeline buat jadwal, Kontrak buat jatah revisi klien." },
      ],
      practice: { opens: { button: "Form lengkap" }, body: "Bikin task buat dirimu, deadline besok. Lalu cek Hari ini, pasti nongol." },
    },
  },
  {
    path: /^\/operational\/invoices\/[^/]+$/,
    guide: {
      id: "invoice-detail",
      label: "Isi invoice",
      icon: ReceiptText,
      steps: [
        { spot: HEADER, title: "Ikuti tombolnya", body: "Yang muncul di sini selalu langkah berikutnya." },
        { spot: { button: "Terbitkan" }, title: "Sudah yakin? Terbitkan", body: "Cek rinciannya dulu, karena habis ini invoice dapat nomor resmi." },
        { spot: { heading: "PDF" }, title: "Yang klien lihat", body: "Persis begini. Bisa diunduh buat dikirim lewat WhatsApp." },
        { spot: { button: "Kirim email" }, title: "Kirim", body: "PDF-nya nempel otomatis." },
        { opens: recordPayment, spot: { field: "Jumlah" }, title: "Uangnya masuk!", body: "Boleh nyicil. Sisa nol, langsung lunas." },
        { opens: recordPayment, spot: { field: "Cara bayar" }, title: "Klien motong PPh?", body: "Catat potongannya terpisah sebagai Potongan pajak, biar tetap bisa lunas." },
        { spot: { heading: "Pembayaran" }, title: "Satu lagi", body: "Ini belum otomatis masuk Keuangan. Catat juga di sana, ya." },
      ],
    },
  },
];

function pageGuide(item: { to: string; label: string; icon: LucideIcon }): Guide | null {
  const guide = pageGuides[item.to];
  return guide ? { id: item.to, label: item.label, icon: item.icon, page: item.to, ...guide } : null;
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
