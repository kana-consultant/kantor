import {
  Activity,
  BarChart3,
  Building2,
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

/** Every page of the menu, in menu order. The sidebar, the breadcrumb and the
 *  quick search all read this one list. */
export const navSections: NavSection[] = [
  {
    id: "ops",
    module: "operational",
    label: "Operasional",
    items: [
      { to: "/operational/overview", label: "Overview", icon: LayoutDashboard, permission: permissions.operationalOverview, keywords: "ringkasan dashboard beranda" },
      { to: "/operational/projects", label: "Projects", icon: FolderKanban, permission: permissions.operationalProjectView, keywords: "proyek board kanban task tugas" },
      { to: "/operational/tracker", label: "Activity Tracker", icon: Activity, permission: permissions.operationalTrackerView, keywords: "jam kerja aktivitas extension waktu" },
      { to: "/operational/wa-broadcast", label: "WA Broadcast", icon: MessageCircle, permission: permissions.operationalWAView, keywords: "whatsapp pesan jadwal template" },
      { to: "/operational/vps", label: "VPS Monitor", icon: Server, permission: permissions.operationalVPSView, keywords: "server uptime hosting" },
      { to: "/operational/domains", label: "Domains", icon: Globe, permission: permissions.operationalDomainView, keywords: "dns whois renewal perpanjangan" },
      { to: "/operational/legal-documents", label: "Dokumen Legal", icon: Scale, permission: permissions.operationalLegalView, keywords: "perjanjian sow sla bast mou" },
    ],
  },
  {
    id: "hr",
    module: "hris",
    label: "HRIS",
    items: [
      { to: "/hris/overview", label: "Overview", icon: LayoutDashboard, permission: permissions.hrisOverview, keywords: "ringkasan dashboard" },
      { to: "/hris/employees", label: "Employees", icon: Users, permission: permissions.hrisEmployeeView, keywords: "karyawan pegawai staff gaji" },
      { to: "/hris/departments", label: "Departments", icon: Building2, permission: permissions.hrisDepartmentView, keywords: "departemen divisi tim" },
      { to: "/hris/finance", label: "Finance", icon: Wallet, permission: permissions.hrisFinanceView, keywords: "keuangan pemasukan pengeluaran kas" },
      { to: "/hris/reimbursements", label: "Reimbursements", icon: Receipt, permission: permissions.hrisReimbursementView, keywords: "klaim ganti uang struk nota" },
      { to: "/hris/kasbon", label: "Kasbon", icon: HandCoins, permission: permissions.hrisDebtView, keywords: "utang pinjaman cicilan" },
      { to: "/hris/subscriptions", label: "Subscriptions", icon: CreditCard, permission: permissions.hrisSubscriptionView, keywords: "langganan software tools" },
      { to: "/hris/payslips", label: "Slip Gaji", icon: FileText, permission: permissions.hrisPayslipView, requires: [permissions.hrisSalaryView], keywords: "payslip payroll salary" },
      { to: "/hris/contracts", label: "Kontrak Kerja", icon: FileSignature, permission: permissions.hrisContractView, keywords: "contract pkwt nda magang" },
    ],
  },
  {
    id: "mkt",
    module: "marketing",
    label: "Marketing",
    items: [
      { to: "/marketing/overview", label: "Overview", icon: LayoutDashboard, permission: permissions.marketingOverview, keywords: "ringkasan dashboard" },
      { to: "/marketing/campaigns", label: "Campaigns", icon: Megaphone, permission: permissions.marketingCampaignView, keywords: "kampanye konten board" },
      { to: "/marketing/ads-metrics", label: "Ads Metrics", icon: BarChart3, permission: permissions.marketingAdsMetricsView, keywords: "iklan meta roas spend" },
      { to: "/marketing/leads", label: "Leads", icon: UserPlus, permission: permissions.marketingLeadsView, keywords: "prospek calon klien crm pipeline form website" },
    ],
  },
  {
    id: "admin",
    module: "admin",
    label: "Admin",
    items: [
      { to: "/admin/audit-logs", label: "Audit Logs", icon: ScrollText, permission: permissions.adminAuditLogView, keywords: "riwayat log jejak" },
      { to: "/admin/roles", label: "Roles", icon: Shield, permission: permissions.adminRolesView, keywords: "peran izin permission akses" },
      { to: "/admin/users", label: "Users", icon: Users, permission: permissions.adminUsersView, keywords: "pengguna akun" },
      { to: "/admin/settings", label: "Settings", icon: Settings2, permission: permissions.adminSettingsView, keywords: "pengaturan konfigurasi email perusahaan" },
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
