/**
 * The week "recent" means in the docs sidebar and beside an open concept, over dates the page
 * already holds. The map's recent lens is Rust's answer, by the same arithmetic
 * (`src-tauri/crates/folder-answers/src/evidence/note_dates.rs`).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const RECENT_CHANGES_DEFAULT_WINDOW_DAYS = 7;

/** `nowMs` is a session snapshot, so documents created later count as today within 24h. */
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/** Unparseable dates are false: unknown is not recent. */
export function isWithinRecentWindow(
  updatedAtIso: string,
  nowMs: number,
  windowDays: number = RECENT_CHANGES_DEFAULT_WINDOW_DAYS,
): boolean {
  const updatedMs = Date.parse(updatedAtIso);
  if (!Number.isFinite(updatedMs)) return false;
  const ageMs = nowMs - updatedMs;
  if (ageMs < -FUTURE_TOLERANCE_MS) return false;
  return ageMs <= windowDays * DAY_MS;
}

export function selectRecentVaultDocs<T extends { updatedAt: string }>(
  docs: readonly T[],
  nowMs: number,
  windowDays: number = RECENT_CHANGES_DEFAULT_WINDOW_DAYS,
): T[] {
  return docs
    .filter((doc) => isWithinRecentWindow(doc.updatedAt, nowMs, windowDays))
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
