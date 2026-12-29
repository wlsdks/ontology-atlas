/**
 * Groups activity-log lines into work sessions. Atlas only watches a folder, so the end of a session
 * is inferred from how long writing has stopped. The idle threshold is 2.24x the largest observed
 * in-session silence and equals `STALE_AFTER_MS` of `src-tauri/crates/vault-records/src/heartbeat.rs`.
 */
import type { ActivityEntry } from "@/shared/contract/vault";
import { toSlugTarget } from "./agent-activity-log";
import { turnChangeGroups, type ChangeGroupKind } from "./turn-changes";

/** Writing quiet for this long counts as the session having ended; rationale in the file header. */
export const AGENT_TASK_IDLE_MS = 5 * 60 * 1000;

/**
 * How long "last worked N minutes ago" stays on screen: a day-old record belongs in the
 * notification list.
 */
export const AGENT_TASK_VISIBLE_WINDOW_MS = 24 * 60 * 60 * 1000;

type WriteCounts = Record<"added" | "edited" | "removed", number>;

/** Each concept and each relation once, however often the task wrote it. */
export interface AgentWriteCounts {
  concepts: WriteCounts;
  relations: WriteCounts;
}

/** The tool name is the intent, so a rename is an edit, never "removed and added" as a manifest diff reads it. */
const COUNTED_AS: Readonly<Record<ChangeGroupKind, readonly [keyof AgentWriteCounts, keyof WriteCounts]>> = {
  relationsAdded: ["relations", "added"],
  relationsReworded: ["relations", "edited"],
  relationsChanged: ["relations", "edited"],
  relationsRemoved: ["relations", "removed"],
  conceptsAdded: ["concepts", "added"],
  conceptsEdited: ["concepts", "edited"],
  conceptsRenamed: ["concepts", "edited"],
  conceptsRemoved: ["concepts", "removed"],
};

function countsOf(entries: readonly ActivityEntry[]): AgentWriteCounts {
  const counts = emptyCounts();
  for (const { kind, count } of turnChangeGroups(entries)) {
    const [what, how] = COUNTED_AS[kind];
    counts[what][how] += count;
  }
  return counts;
}

export interface AgentWorkSession {
  /** Start time: the list is re-derived every poll, and an index key would renew every notification. */
  id: string;
  startAt: number;
  endAt: number;
  /** Its log lines, oldest first. */
  entries: ActivityEntry[];
  counts: AgentWriteCounts;
  /** Candidate slug of the last thing touched; null for batches and document absorption. */
  lastTarget: string | null;
  lastTool: string | null;
  /**
   * The last agent to identify itself (`src-tauri/crates/mcp-server/src/audit/agent_heartbeat.rs`);
   * an anonymous line does not erase it. Null if never heard.
   */
  agent: string | null;
  /** Has it been quiet for `idleMs` — true only for finished sessions. */
  done: boolean;
}

function emptyCounts(): AgentWriteCounts {
  return { concepts: { added: 0, edited: 0, removed: 0 }, relations: { added: 0, edited: 0, removed: 0 } };
}

/** All zeros is no write: a task that only read, or connected a source. */
export function hasWrites({ concepts, relations }: AgentWriteCounts): boolean {
  return [concepts, relations].some(({ added, edited, removed }) => added + edited + removed > 0);
}

/** Oldest first. Pure: `nowMs` only decides whether the last session ended. */
export function deriveAgentWorkSessions(
  entries: readonly ActivityEntry[],
  nowMs: number,
  { idleMs = AGENT_TASK_IDLE_MS }: { idleMs?: number } = {},
): AgentWorkSession[] {
  const timed = entries
    .map((entry) => ({ entry, at: Date.parse(entry.at) }))
    .filter((row) => Number.isFinite(row.at))
    .sort((a, b) => a.at - b.at);

  const sessions: AgentWorkSession[] = [];
  let current: AgentWorkSession | null = null;

  for (const { entry, at } of timed) {
    if (current && at - current.endAt > idleMs) current = null;
    if (!current) {
      current = {
        id: `task:${at}`,
        startAt: at,
        endAt: at,
        entries: [],
        counts: emptyCounts(),
        lastTarget: null,
        lastTool: null,
        agent: null,
        done: false,
      };
      sessions.push(current);
    }
    current.endAt = at;
    current.entries.push(entry);
    current.lastTool = entry.tool.trim() || current.lastTool;
    // A trailing batch line carries no slug and must not erase the known target.
    current.lastTarget = toSlugTarget(entry.target) ?? current.lastTarget;
    current.agent = entry.agent?.trim() || current.agent;
  }

  for (const session of sessions) {
    session.counts = countsOf(session.entries);
    session.done = nowMs - session.endAt > idleMs;
  }
  return sessions;
}

/** The session being written right now (the last one not yet finished), or null. */
export function activeSession(sessions: readonly AgentWorkSession[]): AgentWorkSession | null {
  const last = sessions.at(-1);
  return last && !last.done ? last : null;
}
