import { useMemo } from 'react';
import { useLocale } from 'use-intl';
import { heldFolderOf, useArrivingManifest } from '@/entities/vault-session';
import {
  type KnowledgeGraphNode,
  type KnowledgeGraphEdge,
  type KnowledgeProjectInsight,
  stripVaultSlugPrefix,
  isContainmentRelation,
} from '@/entities/knowledge-graph';
import type { VaultOntologyDerivation } from '@/entities/docs-vault';
import { keepEqualItems, sameRecord, sharesItem } from '@/shared/lib/identity/keep-if-equal';
import { useVaultOntology } from './use-vault-ontology';

// Vault nodes carry no time information, so `lastApprovedAt` is the epoch-0 sentinel.
const VAULT_SENTINEL_DATE = new Date(0);
const VAULT_SENTINEL_AUTHOR = 'vault-frontmatter';

type NodeStub = VaultOntologyDerivation['nodes'][number];
type EdgeStub = VaultOntologyDerivation['edges'][number];

/**
 * The graph node made from each stub, per locale and slug prefix. Derivation keeps the stub of every
 * unchanged document, so after a one-file save the same node objects come back and every index keyed
 * by node identity (the search name index, memos) keeps its entries.
 */
const nodeByStub = new Map<string, WeakMap<NodeStub, KnowledgeGraphNode>>();
const edgeByStub = new WeakMap<EdgeStub, KnowledgeGraphEdge>();

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, at) => value === b[at]);
}

/**
 * Each node's projects by the `contains` closure, since vault nodes carry no `project:` key. One BFS
 * per project over a contains adjacency map: O(P·(V+E)), plus an O(P) `includes` per visit.
 */
function projectIdsByNode(d: VaultOntologyDerivation): Map<string, string[]> {
  const projectIds = new Map<string, string[]>();
  const projects = d.nodes.filter((n) => n.kind === 'project');
  if (projects.length === 0) return projectIds;
  const containsAdj = new Map<string, string[]>();
  for (const e of d.edges) {
    if (!isContainmentRelation(e.type)) continue;
    const [from, to] = e.type === 'contains' ? [e.from, e.to] : [e.to, e.from];
    const children = containsAdj.get(from);
    if (children) children.push(to);
    else containsAdj.set(from, [to]);
  }
  for (const p of projects) {
    const projectSlug = p.id.replace(/^project:/, '');
    const visited = new Set<string>([p.id]);
    const queue: string[] = [p.id];
    // A head index instead of `Array.shift()`, which is O(n) and makes this O(n²) on a large vault.
    let head = 0;
    while (head < queue.length) {
      const children = containsAdj.get(queue[head++]);
      if (!children) continue;
      for (const c of children) {
        if (visited.has(c)) continue;
        visited.add(c);
        queue.push(c);
        const ids = projectIds.get(c);
        if (!ids) projectIds.set(c, [projectSlug]);
        else if (!ids.includes(projectSlug)) ids.push(projectSlug);
      }
    }
  }
  return projectIds;
}

const NO_PROJECTS: readonly string[] = [];
const idOf = (item: { id: string }) => item.id;

/**
 * The insight last made per locale and slug prefix, weakly: a screen that shows it keeps it alive,
 * and a closed folder's graph leaves with its screens.
 */
const lastInsight = new Map<string, WeakRef<KnowledgeProjectInsight>>();

/**
 * `next`, or what it repeats of the insight made before it for the same folder: the whole insight
 * when a save changed nothing a screen reads, else the lists and nodes that did not change. Two
 * folders share no node object, so one never hands its lists to the other. O(nodes + edges).
 */
function keepInsight(
  d: VaultOntologyDerivation,
  cacheKey: string,
  byStub: WeakMap<NodeStub, KnowledgeGraphNode>,
  next: KnowledgeProjectInsight,
): KnowledgeProjectInsight {
  const previous = lastInsight.get(cacheKey)?.deref();
  let kept = next;
  if (previous && sharesItem(previous.nodes, next.nodes)) {
    const nodes = keepEqualItems(previous.nodes, next.nodes, idOf) as KnowledgeGraphNode[];
    const edges = keepEqualItems(previous.edges, next.edges, idOf) as KnowledgeGraphEdge[];
    // The kept objects answer for the new stubs too: otherwise, once every document had been saved,
    // the next graph would share nothing with the one on screen.
    d.nodes.forEach((stub, at) => byStub.set(stub, nodes[at]!));
    d.edges.forEach((stub, at) => edgeByStub.set(stub, edges[at]!));
    kept = { ...next, nodes, edges };
    if (nodes === previous.nodes && edges === previous.edges && sameRecord(previous, kept)) return previous;
  }
  lastInsight.set(cacheKey, new WeakRef(kept));
  return kept;
}

export function derivationToInsight(
  d: VaultOntologyDerivation,
  locale?: string,
  options?: { agentSlugPrefix?: string },
): KnowledgeProjectInsight {
  const agentSlugPrefix = options?.agentSlugPrefix;
  // Rust sends each concept's projects; only a graph made without them is walked here.
  const projectIds = d.nodes.some((node) => node.projectIds === undefined) ? projectIdsByNode(d) : null;
  const cacheKey = `${locale ?? ''}\u0000${agentSlugPrefix ?? ''}`;
  let cache = nodeByStub.get(cacheKey);
  if (!cache) {
    cache = new WeakMap();
    nodeByStub.set(cacheKey, cache);
  }
  const nodes = d.nodes.map((stub): KnowledgeGraphNode => {
    const ids = stub.projectIds ?? projectIds?.get(stub.id) ?? NO_PROJECTS;
    const kept = cache.get(stub);
    if (kept && sameStrings(kept.projectIds, ids)) return kept;
    const node: KnowledgeGraphNode = {
      id: stub.id,
      title: stub.title,
      display: (locale && stub.displayLocales?.[locale]) || stub.display,
      // Passed through verbatim so a node is findable by its name in any locale, whatever the screen's language.
      displayLocales: stub.displayLocales,
      kind: stub.kind,
      projectIds: [...ids],
      // The first evidenceId is the node's own doc, or the doc that first referenced a synthetic node.
      evidenceIds: stub.sourceSlug ? [stub.sourceSlug] : [],
      // `evidenceIds` cannot tell those apart, so the own-document flag is passed through.
      hasOwnDocument: stub.hasOwnDocument,
      agentSlug:
        stub.hasOwnDocument && stub.sourceSlug
          ? stripVaultSlugPrefix(stub.sourceSlug, agentSlugPrefix)
          : null,
      ref: stub.ref,
      lastApprovedAt: VAULT_SENTINEL_DATE,
      lastApprovedBy: VAULT_SENTINEL_AUTHOR,
      createdBy: stub.createdBy,
      summary: stub.summary,
      summaryUnread: stub.summaryUnread,
    };
    cache.set(stub, node);
    return node;
  });
  const edges = d.edges.map((stub) => {
    const kept = edgeByStub.get(stub);
    if (kept) return kept;
    const edge: KnowledgeGraphEdge = {
      id: stub.id,
      from: stub.from,
      to: stub.to,
      type: stub.type,
      label: stub.label,
      ...(stub.listedOnly ? { listedOnly: true } : {}),
      projectIds: [],
      evidenceIds: stub.sourceSlug ? [stub.sourceSlug] : [],
      lastApprovedAt: VAULT_SENTINEL_DATE,
      lastApprovedBy: VAULT_SENTINEL_AUTHOR,
    };
    edgeByStub.set(stub, edge);
    return edge;
  });

  return keepInsight(d, cacheKey, cache, {
    nodes,
    edges,
    sourceConceptCount: d.sourceConceptCount,
    sourceKindCounts: d.sourceKindCounts,
  });
}

const localInsightCache = new WeakMap<VaultOntologyDerivation, Map<string, KnowledgeProjectInsight>>();
function localInsight(d: VaultOntologyDerivation, locale: string): KnowledgeProjectInsight {
  let byLocale = localInsightCache.get(d);
  if (!byLocale) {
    byLocale = new Map();
    localInsightCache.set(d, byLocale);
  }
  let insight = byLocale.get(locale);
  if (!insight) {
    insight = derivationToInsight(d, locale);
    byLocale.set(locale, insight);
  }
  return insight;
}

export function useOntologyInsight(): {
  insight: KnowledgeProjectInsight | null;
  error: Error | null;
} {
  const vault = useVaultOntology();
  const locale = useLocale();

  const insight = localInsight(vault, locale);
  return useMemo(() => ({ insight, error: null }), [insight]);
}

export function useArrivingOntologyInsight(): KnowledgeProjectInsight | null {
  const partialManifest = useArrivingManifest();
  const locale = useLocale();
  return useMemo(
    () => {
      const arriving = heldFolderOf(partialManifest)?.ontology;
      return arriving ? localInsight(arriving, locale) : null;
    },
    [partialManifest, locale],
  );
}
