import type { GrayAreaNode, GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import { compareText } from '@/shared/lib/locale-text/text-order';

export interface GrayAreaCandidate {
  id: string;
  kind: 'missing-link' | 'changed-source' | 'recorded-gap';
  slug: string;
  relatedSlug: string | null;
  path: string[];
  statement: string;
  sourcePaths: string[];
  currency: 'observed' | 'recorded-unverified';
}
const DEPENDENCIES = new Set(['dependencies', 'depends_on']);
/** Choosing one of these chooses what it contains. */
const GROUPS = new Set(['project', 'domain', 'capability']);
const STATIC_IMPORTS = new Set(['static', 'require', 'reexport', 'side']);

function selectedPaths(snapshot: GrayAreaSnapshot): Map<string, string[]> {
  const selected = new Set(snapshot.basis.selectedUids);
  const paths = new Map(snapshot.nodes.filter(n => selected.has(n.uid)).map(n => [n.slug, [n.slug]]));
  const groupScope = new Set(snapshot.nodes.filter(n => selected.has(n.uid) && (GROUPS.has(n.kind))).map(n=>n.slug));
  let grew = true;
  while (grew) {
    grew = false;
    for (const edge of snapshot.edges) {
      if (!['domains','domain','capabilities','elements','contains'].includes(edge.via)) continue;
      const [parent,child] = edge.via === 'domain' ? [edge.to,edge.from] : [edge.from,edge.to];
      if (groupScope.has(parent) && !groupScope.has(child)) { groupScope.add(child); paths.set(child,[child]); grew=true; }
    }
  }
  const adjacency = new Map<string, Set<string>>();
  for (const edge of snapshot.edges) {
    if (!DEPENDENCIES.has(edge.via)) continue;
    for (const [from, to] of [[edge.from, edge.to], [edge.to, edge.from]]) {
      const neighbors = adjacency.get(from) ?? new Set<string>(); neighbors.add(to); adjacency.set(from, neighbors);
    }
  }
  const queue = [...paths.keys()];
  for (let i = 0; i < queue.length; i += 1) {
    const path = paths.get(queue[i])!;
    if (path.length >= 3) continue;
    for (const next of [...(adjacency.get(queue[i]) ?? [])].sort()) {
      if (paths.has(next)) continue;
      paths.set(next, [...path, next]); queue.push(next);
    }
  }
  return paths;
}

/** Every finding of a check, one row each, in the order a person reads them. O(edges + findings log findings). */
export function buildGrayAreaCandidates(snapshot: GrayAreaSnapshot): GrayAreaCandidate[] {
  const bySlug = new Map(snapshot.nodes.map(n => [n.slug, n]));
  const byPath = new Map<string, string[]>();
  for (const node of snapshot.nodes) {
    if (!node.path) continue;
    const slugs = byPath.get(node.path) ?? [];
    slugs.push(node.slug);
    byPath.set(node.path, slugs);
  }
  const paths = selectedPaths(snapshot);
  const declared = new Set(snapshot.edges.filter(edge => DEPENDENCIES.has(edge.via)).map(edge => JSON.stringify([edge.from, edge.to])));
  const rows = new Map<string, GrayAreaCandidate>();
  const changedAt = new Map<string, number>();
  const add = (row: Omit<GrayAreaCandidate, 'id'>) => {
    const id = JSON.stringify([snapshot.snapshotId, row.kind, row.slug, row.relatedSlug, row.statement]);
    rows.set(id, { ...row, id });
    return id;
  };
  if (snapshot.coverage.importsAvailable) for (const edge of snapshot.imports) {
    if (edge.sourceRole !== 'production' || edge.importUsage !== 'value' || !STATIC_IMPORTS.has(edge.kind)) continue;
    const from = byPath.get(edge.from); const to = byPath.get(edge.to);
    if (from?.length !== 1 || to?.length !== 1 || from[0] === to[0]) continue;
    if (declared.has(JSON.stringify([from[0], to[0]]))) continue;
    const path = paths.get(from[0]) ?? paths.get(to[0]);
    if (!path) continue;
    add({ kind: 'missing-link', slug: from[0], relatedSlug: to[0], path, statement: `${edge.from} → ${edge.to}`, sourcePaths: [edge.from, edge.to], currency: 'observed' });
  }
  for (const drift of snapshot.drift) {
    const path = paths.get(drift.slug);
    if (!path || !bySlug.has(drift.slug)) continue;
    const id = add({ kind: 'changed-source', slug: drift.slug, relatedSlug: null, path, statement: `${drift.documentChangedAt} → ${drift.sourceChangedAt}`, sourcePaths: [drift.path], currency: 'observed' });
    changedAt.set(id, Date.parse(drift.sourceChangedAt));
  }
  for (const read of snapshot.recordedReads) {
    const path = paths.get(read.slug); const node = bySlug.get(read.slug);
    if (!path || !node || read.kind === 'other' || !node.body.includes(read.statement)) continue;
    add({ kind: 'recorded-gap', slug: read.slug, relatedSlug: null, path, statement: read.statement, sourcePaths: read.paths, currency: 'recorded-unverified' });
  }
  const order = { 'changed-source': 0, 'missing-link': 1, 'recorded-gap': 2 };
  const joined = (row: GrayAreaCandidate) => Number(row.path.length > 1);
  return [...rows.values()].sort((a, b) => joined(a) - joined(b)
    || order[a.kind] - order[b.kind]
    || (changedAt.get(b.id) ?? 0) - (changedAt.get(a.id) ?? 0)
    || compareText(a.slug, b.slug) || compareText(a.id, b.id));
}

/** The concept a row is reached through, when the person did not choose the row's own. */
export function joinedTo(candidate: GrayAreaCandidate): string | null {
  return candidate.path.length > 1 ? candidate.path.at(-2) ?? null : null;
}

/** The capabilities the element `slug` belongs to, whose sentences say what it is for. O(edges + nodes). */
export function capabilitiesOf(snapshot: GrayAreaSnapshot, slug: string): GrayAreaNode[] {
  if (snapshot.nodes.find(node => node.slug === slug)?.kind !== 'element') return [];
  const holders = new Set(snapshot.edges.filter(edge => (edge.via === 'elements' || edge.via === 'contains') && edge.to === slug).map(edge => edge.from));
  return snapshot.nodes.filter(node => node.kind === 'capability' && holders.has(node.slug)).sort((a, b) => compareText(a.slug, b.slug));
}

/**
 * The recorded concepts that lean on `slug`, each once: the capabilities it belongs to with the
 * sentence that defines each, then what depends on it with the reason its document gives. O(edges + nodes).
 */
export function dependentsOf(snapshot: GrayAreaSnapshot, slug: string): { slug: string; reason: string | null }[] {
  const holders = capabilitiesOf(snapshot, slug);
  const held = new Set(holders.map(node => node.slug));
  const found = new Map<string, string | null>();
  for (const edge of snapshot.edges) {
    if (!DEPENDENCIES.has(edge.via) || edge.to !== slug || edge.from === slug || held.has(edge.from)) continue;
    found.set(edge.from, found.get(edge.from) ?? edge.rationale ?? null);
  }
  const dependents = [...found].map(([from, reason]) => ({ slug: from, reason }))
    .sort((a, b) => Number(b.reason !== null) - Number(a.reason !== null) || compareText(a.slug, b.slug));
  return [...holders.map(node => ({ slug: node.slug, reason: node.definition ?? null })), ...dependents];
}

/** What the document of `slug` already names as its dependencies. O(edges). */
export function dependenciesOf(snapshot: GrayAreaSnapshot, slug: string): string[] {
  return [...new Set(snapshot.edges.filter(edge => DEPENDENCIES.has(edge.via) && edge.from === slug).map(edge => edge.to))].sort(compareText);
}

/** One finding across two checks, whose ids differ. */
export function findingKey(row: GrayAreaCandidate): string {
  return JSON.stringify([row.kind, row.slug, row.relatedSlug, row.kind === 'recorded-gap' ? row.statement : null]);
}
