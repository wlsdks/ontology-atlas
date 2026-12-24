import type { ActivityEntry, ActivityLog } from "@/shared/contract/vault";

/**
 * What reading the log answered. `absent` (no agent has written yet) and `unreadable` (the file is
 * there but the read failed) both have no entries, and only the second may say "could not read":
 * an empty list alone would claim the folder has no agent activity.
 */
export type AgentActivityLogRead = ActivityLog | { kind: "unreadable" };

export const ABSENT_AGENT_ACTIVITY_LOG: AgentActivityLogRead = Object.freeze({ kind: "absent" });

const NO_ENTRIES: ActivityEntry[] = [];

/** The entries a read holds; none for an absent or unreadable log, which the caller tells apart by `kind`. */
export function activityEntriesOf(read: AgentActivityLogRead | null | undefined): ActivityEntry[] {
  return read?.kind === "read" ? read.entries : NO_ENTRIES;
}

/**
 * Passes only targets usable as a slug. A slug contains one `/` (`capabilities/checkout`), so a `/`
 * is no signal. Filtered: the `(batch)` marker, whitespace or a backslash, and a file path ending in
 * an extension.
 */
const NON_SLUG_TARGET = /[\s\\]|^\(|\.[A-Za-z0-9]{1,8}$/;

/**
 * The working-on row and the notification tray share this one filter, or one of them grows dead
 * links.
 */
export function toSlugTarget(target: string | null | undefined): string | null {
  const trimmed = (target ?? "").trim();
  if (!trimmed) return null;
  return NON_SLUG_TARGET.test(trimmed) ? null : trimmed;
}
