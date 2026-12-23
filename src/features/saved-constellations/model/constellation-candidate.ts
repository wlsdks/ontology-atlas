import type { VaultDoc } from '@/entities/docs-vault';
import { isContainmentRelation, isMapConcept, resolveNodeDocument, type KnowledgeProjectInsight } from '@/entities/knowledge-graph';

export interface ConstellationCandidate {
  uid: string;
  mergedUids: readonly string[];
  mapId: string;
  lastKnownPath: string;
  label: string;
  /** The name of the domain that holds it; absent on a domain, a project, and a concept in none. */
  domain?: string;
  kind: 'project' | 'domain' | 'capability' | 'element';
}

export type CandidateIdentityResolution =
  | { status: 'resolved'; candidate: ConstellationCandidate; identityResolution: 'current' | 'merged' }
  | { status: 'unresolved'; reason: 'missing' | 'ambiguous' };

export function resolveConstellationCandidate(
  uid: string,
  candidates: readonly ConstellationCandidate[],
): CandidateIdentityResolution {
  const claimants = candidates.filter((candidate) => candidate.uid === uid || candidate.mergedUids.includes(uid));
  if (claimants.length !== 1) return { status: 'unresolved', reason: claimants.length === 0 ? 'missing' : 'ambiguous' };
  return {
    status: 'resolved',
    candidate: claimants[0],
    identityResolution: claimants[0].uid === uid ? 'current' : 'merged',
  };
}

/**
 * Every concept a set can hold, in the ontology's order: one the map draws whose own document has a
 * `uid`, since a set names its members by it.
 */
export function constellationCandidates(
  insight: Pick<KnowledgeProjectInsight, 'nodes' | 'edges'>,
  documents: readonly VaultDoc[],
): ConstellationCandidate[] {
  const concepts = new Map(insight.nodes.filter(isMapConcept).map((node) => [node.id, node]));
  const holders = new Map(insight.edges.flatMap((edge) =>
    isContainmentRelation(edge.type) && !edge.listedOnly && edge.from !== edge.to && concepts.has(edge.from)
      ? [[edge.to, edge.from] as const]
      : []));
  const documentsBySlug = new Map(documents.map((document) => [document.slug, document]));
  const domainOf = (id: string): string | undefined => {
    const seen = new Set([id]);
    for (let at = holders.get(id); at !== undefined && !seen.has(at); at = holders.get(at)) {
      const holder = concepts.get(at);
      if (holder?.kind === 'domain') return holder.display ?? holder.title;
      seen.add(at);
    }
    return undefined;
  };
  return [...concepts.values()].flatMap((node) => {
    const { ownSlug } = resolveNodeDocument(node);
    const document = ownSlug ? documentsBySlug.get(ownSlug) : undefined;
    if (!document || typeof document.frontmatter.uid !== 'string') return [];
    const { uid, merged_uids: merged } = document.frontmatter;
    return [{
      uid,
      mergedUids: Array.isArray(merged) ? merged.filter((value): value is string => typeof value === 'string') : [],
      mapId: node.id,
      lastKnownPath: document.path,
      label: node.display ?? node.title,
      kind: node.kind as ConstellationCandidate['kind'],
      domain: node.kind === 'domain' ? undefined : domainOf(node.id),
    }];
  });
}
