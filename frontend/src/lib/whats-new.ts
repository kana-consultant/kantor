import { CircleHelp, Search, type LucideIcon } from "lucide-react";

import { todayNavItem, type NavSection } from "@/lib/navigation";

/** Change this when the points below change: everyone then sees the panel once
 *  more. */
export const WHATS_NEW_VERSION = "2026-12";

export interface WhatsNewPoint {
  /** What to light up: the "Panduan" button, the search box, or a menu page. */
  target: "guide" | "search" | { page: string; label: string; section?: string };
  icon: LucideIcon;
  title: string;
  body: string;
}

const pagePoints: { page: string; title: string; body: string }[] = [
  {
    page: "/operational/projects",
    title: "Kontrak dan timeline project",
    body: "Buka satu project, intip tab Timeline dan Kontrak. Revisi yang lewat jatah langsung ketahuan.",
  },
  {
    page: "/operational/invoices",
    title: "Invoice klien",
    body: "Buat dari SOW, kirim lewat email, pantau sampai uangnya masuk.",
  },
  {
    page: "/marketing/leads",
    title: "Lead yang perlu follow-up",
    body: "Yang kelamaan didiamkan ditandai, biar nggak ada yang kelewat.",
  },
];

/** The points a person can use, in menu order. `sections` is the menu as they
 *  see it, so a page they cannot open is never announced. */
export function whatsNewPoints(sections: NavSection[]): WhatsNewPoint[] {
  if (sections.length === 0) {
    return [];
  }

  const points: WhatsNewPoint[] = [
    {
      target: "guide",
      icon: CircleHelp,
      title: "Bingung? Klik Panduan",
      body: "Ada di semua halaman. Sekali klik, kamu ditemani sampai bisa sendiri.",
    },
    {
      target: { page: todayNavItem.to, label: todayNavItem.label },
      icon: todayNavItem.icon,
      title: "Mulai dari Hari ini",
      body: "Task, persetujuan, dan deadline-mu di satu layar. Muncul pertama tiap habis login.",
    },
    {
      target: "search",
      icon: Search,
      title: "Cari dari mana saja",
      body: "Lompat ke halaman atau data tanpa buka menu.",
    },
  ];

  for (const { page, title, body } of pagePoints) {
    const section = sections.find((entry) => entry.items.some((item) => item.to === page));
    const item = section?.items.find((entry) => entry.to === page);
    if (section && item) {
      points.push({ target: { page, label: item.label, section: section.label }, icon: item.icon, title, body });
    }
  }

  return points;
}
