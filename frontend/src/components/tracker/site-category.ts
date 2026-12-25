import { humanizeValue } from "@/lib/status-label";

export const siteCategoryOptions = [
  { value: "development", label: "Pengembangan" },
  { value: "documentation", label: "Dokumentasi" },
  { value: "communication", label: "Komunikasi" },
  { value: "design", label: "Desain" },
  { value: "social_media", label: "Media sosial" },
  { value: "entertainment", label: "Hiburan" },
  { value: "other", label: "Lainnya" },
  { value: "uncategorized", label: "Tanpa kategori" },
];

export function siteCategoryLabel(category: string) {
  return siteCategoryOptions.find((option) => option.value === category)?.label ?? humanizeValue(category);
}

export function formatShare(value: number) {
  return `${Math.round(value)}%`;
}
