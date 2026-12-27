import { chartSeries } from "@/lib/chart-theme";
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

/** A category keeps its colour in every chart, whoever or whatever comes first. */
export function siteCategoryColor(category: string) {
  if (category === "uncategorized") {
    return "color-mix(in srgb, var(--chart-other) 45%, hsl(var(--surface)))";
  }
  const index = siteCategoryOptions.findIndex((option) => option.value === category);
  return chartSeries[index] ?? "var(--chart-other)";
}

export function formatShare(value: number) {
  return `${Math.round(value)}%`;
}
