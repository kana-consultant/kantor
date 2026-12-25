import { authGetJSON } from "@/lib/api-client";
import type { Today } from "@/types/today";

export const todayKeys = { all: ["today"] as const };

export function getToday() {
  return authGetJSON<Today>("/today");
}
