import { freshHeartbeat, type AgentActivityStatus } from "@/entities/vault-session";
import type { Heartbeat } from "@/shared/contract/vault";
import { pickLastEditSubject, type LastEditSubjectFact } from "@/shared/lib/edit-provenance/last-edit-subject";
import { hasUnaccountedMtimeChange } from "@/shared/lib/edit-provenance/mtime-conflict";

/**
 * "Last edited · person/AI" from the only two real sources: a fresh heartbeat that
 * names this doc (matched by bare-slug suffix like `resolveAgentFocusNodeId`), or this session's
 * self-writes (`markSelfWrite`). Never inferred from mtime alone, which
 * a checkout or another editor can change. Null when neither has evidence.
 */
export function resolveDocLastEditSubject(params: {
  doc: { slug: string; path: string };
  agentActivityStatus: AgentActivityStatus | null;
  selfEditTimestamps: ReadonlyMap<string, number>;
}): LastEditSubjectFact | null {
  const { doc, agentActivityStatus, selfEditTimestamps } = params;
  const heartbeat = freshHeartbeat(agentActivityStatus);
  const selfEditAtMs = selfEditTimestamps.get(doc.slug) ?? null;

  return pickLastEditSubject([
    { kind: "agent", atMs: heartbeat && isAbout(heartbeat, doc) ? Date.parse(heartbeat.updatedAt) : null },
    { kind: "human", atMs: selfEditAtMs },
  ]);
}

function isAbout({ concept, files }: Heartbeat, doc: { slug: string; path: string }): boolean {
  const bareSlug = doc.slug.split("/").pop() ?? doc.slug;
  if (concept && (concept === doc.slug || concept === bareSlug || concept.endsWith(`/${bareSlug}`))) return true;
  return files.some((file) => file === doc.path || file.endsWith(`/${doc.path}`) || doc.path.endsWith(file));
}

/**
 * True only when `doc.mtime` moved from `baselineMtime` and no self-write explains it
 * (`hasUnaccountedMtimeChange`, the topology panel's rule).
 */
export function hasDocMtimeConflict(params: {
  doc: { slug: string; mtime?: number };
  baselineMtime: number | undefined;
  baselineCapturedAtMs: number;
  selfEditTimestamps: ReadonlyMap<string, number>;
}): boolean {
  const { doc, baselineMtime, baselineCapturedAtMs, selfEditTimestamps } = params;
  return hasUnaccountedMtimeChange({
    baseline: baselineMtime,
    current: doc.mtime,
    selfEditAtMs: selfEditTimestamps.get(doc.slug) ?? null,
    baselineCapturedAtMs,
  });
}
