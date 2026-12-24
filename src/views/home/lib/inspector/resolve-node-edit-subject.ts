import { freshHeartbeat, type AgentActivityStatus } from "@/entities/vault-session";
import { pickLastEditSubject, type LastEditSubjectFact } from "@/shared/lib/edit-provenance/last-edit-subject";
import { hasUnaccountedMtimeChange } from "@/shared/lib/edit-provenance/mtime-conflict";

/**
 * The graph-node twin of `resolveDocLastEditSubject`: the same two sources keyed by graph id. The
 * agent side takes the resolved focus id as a param so the "agent just now" badge agrees on the
 * node; the human side reads `selfEditTimestamps` by vault slug, shared
 * through `LocalVaultProvider` with `/docs`.
 */
export function resolveNodeLastEditSubject(params: {
  nodeId: string;
  sourceSlug: string | null;
  agentActivityStatus: AgentActivityStatus;
  agentFocusNodeId: string | null;
  selfEditTimestamps: ReadonlyMap<string, number>;
}): LastEditSubjectFact | null {
  const { nodeId, sourceSlug, agentActivityStatus, agentFocusNodeId, selfEditTimestamps } = params;
  const heartbeat = agentFocusNodeId === nodeId ? freshHeartbeat(agentActivityStatus) : null;
  const selfEditAtMs = sourceSlug ? selfEditTimestamps.get(sourceSlug) ?? null : null;

  return pickLastEditSubject([
    { kind: "agent", atMs: heartbeat && Date.parse(heartbeat.updatedAt) },
    { kind: "human", atMs: selfEditAtMs },
  ]);
}

export function hasNodeMtimeConflict(params: {
  sourceSlug: string | null;
  baselineFreshnessIso: string | null;
  currentFreshnessIso: string | null;
  selfEditTimestamps: ReadonlyMap<string, number>;
  wroteInAppAt?: ((slug: string, atMs: number) => boolean) | undefined;
}): boolean {
  const { sourceSlug, baselineFreshnessIso, currentFreshnessIso, selfEditTimestamps, wroteInAppAt } = params;
  return hasUnaccountedMtimeChange({
    baseline: baselineFreshnessIso,
    current: currentFreshnessIso,
    selfEditAtMs: sourceSlug ? selfEditTimestamps.get(sourceSlug) ?? null : null,
    wroteInAppAt: (atMs) => sourceSlug !== null && (wroteInAppAt?.(sourceSlug, atMs) ?? false),
  });
}
