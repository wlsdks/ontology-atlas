import type { WikiRow, WikiRowGroup } from "@/shared/lib/open-vault/library-protocol";

/**
 * The Wiki column as a list to draw: groups by what a page is, "Needs a look" first
 * (`docs/specs/2026-11-21-library-index-column.md`, flow 2-6). Rust places, names and orders the
 * rows (`src-tauri/crates/folder-answers/src/library/wiki_column.rs`).
 */
export type WikiIndexItem =
  | { type: "heading"; group: string; count: number }
  | { type: "row"; group: string; row: WikiRow }
  | { type: "more"; group: string; count: number };

/** The column as one list to window: each group's heading, its rows, and a line when it is cut. */
export function wikiIndexItems(groups: readonly WikiRowGroup[]): WikiIndexItem[] {
  const items: WikiIndexItem[] = [];
  for (const { key, count, rows } of groups) {
    items.push({ type: "heading", group: key, count });
    for (const row of rows) items.push({ type: "row", group: key, row });
    if (count > rows.length) items.push({ type: "more", group: key, count });
  }
  return items;
}

export type WikiIndexDay =
  | { kind: "now" | "today" | "yesterday" }
  | { kind: "ago"; days: number }
  | { kind: "date"; ms: number; otherYear: boolean };

const NOW_WINDOW_MS = 5 * 60_000;
const AGO_DAYS_UNDER = 7;

function localDayIndex(ms: number): number {
  const date = new Date(ms);
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

/** The row's date, by local calendar days; null when the page has none to show. */
export function wikiIndexDay(writtenAtMs: number | null, nowMs: number): WikiIndexDay | null {
  if (writtenAtMs === null || Number.isNaN(writtenAtMs)) return null;
  if (nowMs - writtenAtMs < NOW_WINDOW_MS) return { kind: "now" };
  const days = localDayIndex(nowMs) - localDayIndex(writtenAtMs);
  if (days <= 0) return { kind: "today" };
  if (days === 1) return { kind: "yesterday" };
  if (days < AGO_DAYS_UNDER) return { kind: "ago", days };
  return { kind: "date", ms: writtenAtMs, otherYear: new Date(writtenAtMs).getFullYear() !== new Date(nowMs).getFullYear() };
}
