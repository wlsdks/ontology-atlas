import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

export interface UpdatedAgo {
  key: "today" | "yesterday" | "daysAgo" | "weeksAgo" | "monthsAgo";
  count: number;
}

export function computeUpdatedAgo(updatedAtIso: string, nowMs: number): UpdatedAgo | null {
  const updatedMs = Date.parse(updatedAtIso);
  if (Number.isNaN(updatedMs)) return null;
  const days = calendarDaysBetween(updatedMs, nowMs);
  if (days <= 0) return { key: "today", count: 0 };
  if (days === 1) return { key: "yesterday", count: 1 };
  if (days < 7) return { key: "daysAgo", count: days };
  if (days < 30) return { key: "weeksAgo", count: Math.floor(days / 7) };
  return { key: "monthsAgo", count: Math.floor(days / 30) };
}
