import { compareText } from "../locale-text/text-order";
import type { VaultShapeNode } from "./vault-shape-events";

/** What a person may leave out of the agent changes: a task under way, a finished one, and what one did to the folder. */
export type AgentNotificationKind =
  | "task-start"
  | "task-end"
  | "domain-added"
  | "domain-removed"
  | "bridge-inserted"
  | "vault-problem";

export const AGENT_NOTIFICATION_KINDS: readonly AgentNotificationKind[] = [
  "task-start",
  "task-end",
  "domain-added",
  "domain-removed",
  "bridge-inserted",
  "vault-problem",
];

/** What a task did to the folder's shape or health, observed as it ended and never logged. */
export interface FolderNotice {
  /** Built from the content: it is re-derived every poll, and keys must hold. */
  id: string;
  taskId: string;
  kind: Exclude<AgentNotificationKind, "task-start" | "task-end">;
  at: number;
  /** The concept to open on the map, or null for one that is gone. */
  node: VaultShapeNode | null;
  /** The name of a domain that disappeared. */
  label?: string;
  /** `bridge-inserted` only: how many children it took over. */
  childCount?: number;
  /** `vault-problem` only: how many dangling references and cycles were added. */
  problems?: VaultProblemCounts;
}

export interface VaultProblemCounts {
  unresolvedEdges: number;
  dependencyCycles: number;
  dependencyCyclesPartial?: boolean;
}

/** What rose between two readings. A partial cycle count is a floor: a rise to one is a floor, and none is read from one. */
export function risenVaultProblems(
  before: VaultProblemCounts,
  after: VaultProblemCounts,
): VaultProblemCounts | null {
  const unresolvedEdges = Math.max(0, after.unresolvedEdges - before.unresolvedEdges);
  const dependencyCycles = before.dependencyCyclesPartial
    ? 0
    : Math.max(0, after.dependencyCycles - before.dependencyCycles);
  if (unresolvedEdges === 0 && dependencyCycles === 0) return null;
  return after.dependencyCyclesPartial && dependencyCycles > 0
    ? { unresolvedEdges, dependencyCycles, dependencyCyclesPartial: true }
    : { unresolvedEdges, dependencyCycles };
}

/** The list is not an audit log: past a scannable length, history lives in Git and `activity.jsonl`. */
export const AGENT_TURN_LIMIT = 60;

export function mergeNotices(...groups: readonly (readonly FolderNotice[])[]): FolderNotice[] {
  const seen = new Map<string, FolderNotice>();
  for (const group of groups) {
    for (const item of group) if (!seen.has(item.id)) seen.set(item.id, item);
  }
  return [...seen.values()]
    .sort((a, b) => b.at - a.at || compareText(a.id, b.id))
    .slice(0, AGENT_TURN_LIMIT);
}
