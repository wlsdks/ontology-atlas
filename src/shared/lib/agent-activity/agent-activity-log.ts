/**
 * Parser for the agent activity log (`.ontology-atlas/activity.jsonl`).
 * Writing is owned by MCP (`src-tauri/crates/mcp-server/src/audit/activity_log.rs`); the web only reads.
 * Line schema v1: {"v":1,"at":ISO,"tool","target","summary","agent","why"}
 * Broken lines are skipped — a parser dying and showing nothing is worse.
 * Drift against the MCP reader is caught by a cross-package contract test.
 */
export interface AgentActivityEntry {
  v: 1;
  at: string;
  tool: string;
  target: string;
  summary: string;
  agent: string | null;
  why: string | null;
}

/**
 * What reading the log answered. `absent` (no agent has written yet) and `unreadable` (the file is
 * there but the read failed) both have no entries, and only the second may say "could not read":
 * an empty list alone would claim the folder has no agent activity.
 */
export type AgentActivityLogRead =
  | { kind: "read"; entries: AgentActivityEntry[] }
  | { kind: "absent" }
  | { kind: "unreadable" };

export const ABSENT_AGENT_ACTIVITY_LOG: AgentActivityLogRead = Object.freeze({ kind: "absent" });

const NO_ENTRIES: AgentActivityEntry[] = [];

/** The entries a read holds; none for an absent or unreadable log, which the caller tells apart by `kind`. */
export function activityEntriesOf(read: AgentActivityLogRead | null | undefined): AgentActivityEntry[] {
  return read?.kind === "read" ? read.entries : NO_ENTRIES;
}

export function parseAgentActivityLog(raw: string, { limit = 100 }: { limit?: number } = {}): AgentActivityEntry[] {
  const entries: AgentActivityEntry[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as Partial<AgentActivityEntry>;
      if (parsed?.v !== 1 || typeof parsed.at !== "string" || typeof parsed.summary !== "string") continue;
      entries.push({
        v: 1,
        at: parsed.at,
        tool: typeof parsed.tool === "string" ? parsed.tool : "",
        target: typeof parsed.target === "string" ? parsed.target : "",
        summary: parsed.summary,
        agent: typeof parsed.agent === "string" ? parsed.agent : null,
        why: typeof parsed.why === "string" ? parsed.why : null,
      });
    } catch {
      /* skip broken line */
    }
  }
  return entries.slice(-limit);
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
