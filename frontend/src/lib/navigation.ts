import {
  Activity,
  BarChart3,
  Building2,
  CalendarCheck,
  CreditCard,
  FileSignature,
  FileText,
  FolderKanban,
  Globe,
  HandCoins,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  Receipt,
  ReceiptText,
  Scale,
  ScrollText,
  Server,
  Settings2,
  Shield,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { permissions } from "@/lib/permissions";

export type NavSectionId = "ops" | "hr" | "mkt" | "admin";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  permission: string;
  /** Extra permissions the page needs besides `permission`. */
  requires?: string[];
  /** Only a super admin sees it, whatever their permissions. */
  superAdminOnly?: boolean;
  /** Other words people type when they look for this page. */
  keywords: string;
}

export interface NavSection {
  id: NavSectionId;
  /** Module id used by the access checks. */
  module: "operational" | "hris" | "marketing" | "admin";
  label: string;
  items: NavItem[];
}

/** The first page of the menu. It belongs to no module and needs no permission:
 *  everyone sees their own work there. */
export const todayNavItem: NavItem = {
  to: "/today",
  label: "Hari ini",
  icon: CalendarCheck,
  permission: "",
  keywords: "today beranda home task tugas saya persetujuan deadline",
};

/** Every other page of the menu, in menu order. The sidebar, the breadcrumb and the
 *  quick search all read this one list. */
export const navSections: NavSection[] = [
  {
    id: "ops",
    module: "operational",
    label: "Operasional",
    items: [
      { to: "/operational/overview", label: "Ringkasan", icon: LayoutDashboard, permission: permissions.operationalOverview, keywords: "overview ringkasan dashboard beranda" },
      { to: "/operational/projects", label: "Project", icon: FolderKanban, permission: permissions.operationalProjectView, keywords: "projects proyek board kanban task tugas" },
      { to: "/operational/tracker", label: "Activity Tracker", icon: Activity, permission: permissions.operationalTrackerView, keywords: "jam kerja aktivitas extension waktu" },
      { to: "/operational/wa-broadcast", label: "WA Broadcast", icon: MessageCircle, permission: permissions.operationalWAView, keywords: "whatsapp pesan jadwal template" },
      { to: "/operational/vps", label: "VPS Monitor", icon: Server, permission: permissions.operationalVPSView, keywords: "server uptime hosting" },
      { to: "/operational/domains", label: "Domain", icon: Globe, permission: permissions.operationalDomainView, keywords: "domains dns whois renewal perpanjangan" },
      { to: "/operational/invoices", label: "Invoice", icon: ReceiptText, permission: permissions.operationalInvoiceView, keywords: "invoice tagihan klien piutang penagihan bayar" },
      { to: "/operational/legal-documents", label: "Dokumen Legal", icon: Scale, permission: permissions.operationalLegalView, keywords: "perjanjian sow sla bast mou" },
    ],
  },
  {
    id: "hr",
    module: "hris",
    label: "HRIS",
    items: [
      { to: "/hris/overview", label: "Ringkasan", icon: LayoutDashboard, permission: permissions.hrisOverview, keywords: "overview ringkasan dashboard" },
      { to: "/hris/employees", label: "Karyawan", icon: Users, permission: permissions.hrisEmployeeView, keywords: "employees karyawan pegawai staff gaji" },
      { to: "/hris/departments", label: "Departemen", icon: Building2, permission: permissions.hrisDepartmentView, keywords: "departments departemen divisi tim" },
      { to: "/hris/finance", label: "Keuangan", icon: Wallet, permission: permissions.hrisFinanceView, keywords: "finance keuangan pemasukan pengeluaran kas" },
      { to: "/hris/reimbursements", label: "Reimbursement", icon: Receipt, permission: permissions.hrisReimbursementView, keywords: "reimbursements klaim ganti uang struk nota" },
      { to: "/hris/kasbon", label: "Kasbon", icon: HandCoins, permission: permissions.hrisDebtView, keywords: "utang pinjaman cicilan" },
      { to: "/hris/subscriptions", label: "Langganan", icon: CreditCard, permission: permissions.hrisSubscriptionView, keywords: "subscriptions langganan software tools" },
      { to: "/hris/payslips", label: "Slip Gaji", icon: FileText, permission: permissions.hrisPayslipView, requires: [permissions.hrisSalaryView], keywords: "payslip payroll salary" },
      { to: "/hris/contracts", label: "Kontrak Kerja", icon: FileSignature, permission: permissions.hrisContractView, keywords: "contract pkwt nda magang" },
    ],
  },
  {
    id: "mkt",
    module: "marketing",
    label: "Marketing",
    items: [
      { to: "/marketing/overview", label: "Ringkasan", icon: LayoutDashboard, permission: permissions.marketingOverview, keywords: "overview ringkasan dashboard" },
      { to: "/marketing/campaigns", label: "Campaign", icon: Megaphone, permission: permissions.marketingCampaignView, keywords: "campaigns kampanye konten board" },
      { to: "/marketing/ads-metrics", label: "Metrik Iklan", icon: BarChart3, permission: permissions.marketingAdsMetricsView, keywords: "ads metrics iklan meta roas spend" },
      { to: "/marketing/leads", label: "Leads", icon: UserPlus, permission: permissions.marketingLeadsView, keywords: "prospek calon klien crm pipeline form website" },
    ],
  },
  {
    id: "admin",
    module: "admin",
    label: "Admin",
    items: [
      { to: "/admin/audit-logs", label: "Log Audit", icon: ScrollText, permission: permissions.adminAuditLogView, keywords: "audit logs riwayat log jejak" },
      { to: "/admin/roles", label: "Role", icon: Shield, permission: permissions.adminRolesView, keywords: "roles peran izin permission akses" },
      { to: "/admin/users", label: "Pengguna", icon: Users, permission: permissions.adminUsersView, keywords: "users pengguna akun" },
      { to: "/admin/settings", label: "Pengaturan", icon: Settings2, permission: permissions.adminSettingsView, keywords: "settings pengaturan konfigurasi email perusahaan" },
      { to: "/admin/registration", label: "Registrasi", icon: ShieldCheck, permission: "", superAdminOnly: true, keywords: "kode daftar domain email" },
    ],
  },
];

export function isNavItemActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function findNavLocation(pathname: string) {
  for (const section of navSections) {
    const item = section.items.find((entry) => isNavItemActive(pathname, entry.to));
    if (item) {
      return { section, item };
    }
  }
  return null;
}
