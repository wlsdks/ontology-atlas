import { createFolderMemory } from '@/shared/lib/vault-document/folder-memory';

/**
 * Browser mirror of the MCP `health()` result, computed from raw frontmatter rather than the
 * auto-healed derived graph so app and MCP agree (`tests/contract/analysis/vault-health.contract.test.ts`).
 */

/** An agent reaches both MCP calls below once the app has connected it; no terminal is involved. */
const MCP_CALL_HINT =
  'An agent connected to the ontology-atlas MCP server makes this call; the Ontology Atlas app connects one from Agents, with Connect in the agent\'s MCP column.';

/** Checks this mirror does not run (frontmatter validation, meaning assessment), named so the list never reads as complete. */
export const UNAVAILABLE_CHECKS = [
  {
    id: 'vault_validation',
    reason: 'the MCP tool layer runs it, not the compiled-graph engine this mirrors',
    where: 'validate_vault({})',
    hint: MCP_CALL_HINT,
  },
  {
    id: 'meaning_assessment',
    reason: 'asks whether a project\'s competency answers are finalized, which is a semantic judgement rather than a graph count',
    where: 'query_ontology({"operation":"health"})',
    hint: MCP_CALL_HINT,
  },
];

export interface VaultHealthDoc {
  slug: string;
  frontmatter: Record<string, unknown>;
  diagnostics?: ReadonlyArray<{ code: string }>;
}

type VaultHealthStatus = 'healthy' | 'needs_attention';
type VaultHealthCheckStatus = 'pass' | 'warn' | 'fail' | 'info';

interface VaultHealthCheck {
  id:
    | 'vault_present'
    | 'compile_issues'
    | 'unresolved_edges'
    | 'dependency_cycles'
    | 'relation_recommendations'
    | 'components';
  status: VaultHealthCheckStatus;
  count: number;
}

interface UnavailableVaultHealthCheck {
  id: string;
  reason: string;
  /** The MCP call that runs the check. */
  where: string;
  hint: string;
}

interface MissingContainmentTarget {
  slug: string;
  domain: string;
}

export interface VaultHealthResult {
  status: VaultHealthStatus;
  checks: VaultHealthCheck[];
  unavailableChecks: readonly UnavailableVaultHealthCheck[];
  summary: {
    nodes: number;
    edges: number;
    unresolvedEdges: number;
    issues: number;
    actionableComponents: number;
    ignoredComponents: number;
    dependencyCycles: number;
    /** The search hit its step budget, so `dependencyCycles` is a floor. */
    dependencyCyclesPartial: boolean;
    relationRecommendations: number;
  };
  missingContainment: MissingContainmentTarget[];
  islands: string[][];
}

// Array keys that become edges, in lockstep with `GRAPH_ARRAY_KEYS` in `src-tauri/crates/vault-document/src/schema.rs`.
const NEIGHBOR_KEYS = [
  'domains',
  'capabilities',
  'elements',
  'dependencies',
  'relates',
  'contains',
  'describes',
  'broader',
] as const;
// Frontmatter key → canonical edge `via`; only `depends_on` differs.
const NEIGHBOR_KEY_ALIASES: Record<string, string> = { depends_on: 'dependencies' };
// Singular string keys that also become an edge (`node --domain--> ref`).
const INLINE_NEIGHBOR_KEYS = ['domain'] as const;

const HEALTH_IGNORED_COMPONENT_KINDS = new Set(['vault-readme']);

interface CompiledEdge {
  from: string;
  to: string;
  via: string;
  ref: string;
  resolved: boolean;
  external: boolean;
}

/** Everything health reads of one concept; two folders with equal facts in order have equal health. */
interface ConceptFacts {
  slug: string;
  kind: string;
  /** The `slug:` and `domain:` lines, trimmed; null when the line is absent or blank. */
  ownName: string | null;
  domain: string | null;
  refs: ReadonlyArray<{ key: string; ref: string }>;
  malformedLines: number;
}

// Mirrors `is_path_like` in `src-tauri/crates/ontology-graph/src/graph_compiler.rs`.
function isPathLikeGraphRef(ref: string): boolean {
  return (
    ref.startsWith('src/') ||
    ref.startsWith('mcp/') ||
    ref.startsWith('cli/') ||
    ref.startsWith('app/') ||
    ref.startsWith('tests/') ||
    ref.startsWith('scripts/') ||
    ref.includes('.')
  );
}

// Mirrors `neighbor_refs` in `src-tauri/crates/ontology-graph/src/graph_compiler.rs`.
function collectNeighborRefs(fm: Record<string, unknown>): { key: string; ref: string }[] {
  const refs: { key: string; ref: string }[] = [];
  const seen = new Set<string>();
  const pushRef = (key: string, value: unknown) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed) return;
    const canonicalKey = NEIGHBOR_KEY_ALIASES[key] || key;
    const seenKey = `${canonicalKey}\0${trimmed}`;
    if (seen.has(seenKey)) return;
    seen.add(seenKey);
    refs.push({ key: canonicalKey, ref: trimmed });
  };
  for (const key of NEIGHBOR_KEYS) {
    const value = fm[key];
    if (!Array.isArray(value)) continue;
    for (const ref of value) pushRef(key, ref);
  }
  for (const key of Object.keys(NEIGHBOR_KEY_ALIASES)) {
    const value = fm[key];
    if (!Array.isArray(value)) continue;
    for (const ref of value) pushRef(key, ref);
  }
  for (const key of INLINE_NEIGHBOR_KEYS) {
    pushRef(key, fm[key]);
  }
  return refs;
}

// Mirrors MCP `normalizeRelationType`.
function normalizeRelationType(type: string): string {
  return type === 'depends_on' ? 'dependencies' : type;
}

interface CompiledGraph {
  nodes: readonly ConceptFacts[];
  edges: CompiledEdge[];
  issueCount: number;
  aliasToSlug: Map<string, string>;
}

function malformedFrontmatterCount(doc: VaultHealthDoc): number {
  return (doc.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.code === 'malformed-frontmatter-line',
  ).length;
}

function trimmedText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Null for a document without `kind:`: plain markdown, not a node, as in the MCP compiler. */
function readConceptFacts(doc: VaultHealthDoc): ConceptFacts | null {
  const frontmatter = doc.frontmatter ?? {};
  const kind = frontmatter.kind;
  if (typeof kind !== 'string' || trimmedText(kind) === null) return null;
  return {
    slug: doc.slug,
    kind,
    ownName: trimmedText(frontmatter.slug),
    domain: trimmedText(frontmatter.domain),
    refs: collectNeighborRefs(frontmatter),
    malformedLines: malformedFrontmatterCount(doc),
  };
}

function compileHealthGraph(concepts: readonly ConceptFacts[]): CompiledGraph {
  const aliasEntries = new Map<string, Set<string>>();
  const addAlias = (alias: string, slug: string) => {
    const key = alias.trim();
    if (!key) return;
    if (!aliasEntries.has(key)) aliasEntries.set(key, new Set());
    aliasEntries.get(key)!.add(slug);
  };

  for (const { slug, ownName } of concepts) {
    addAlias(slug, slug);
    const tail = slug.split('/').pop();
    if (tail && tail !== slug) addAlias(tail, slug);
    if (ownName !== null) addAlias(ownName, slug);
  }

  const aliasToSlug = new Map<string, string>();
  let ambiguousCount = 0;
  for (const [alias, slugs] of aliasEntries) {
    if (slugs.size === 1) aliasToSlug.set(alias, [...slugs][0]);
    else ambiguousCount += 1;
  }

  const edges: CompiledEdge[] = [];
  const edgeKeys = new Set<string>();
  let danglingCount = 0;
  for (const { slug, refs } of concepts) {
    for (const { key, ref } of refs) {
      const resolved = aliasToSlug.get(ref) || null;
      const external = !resolved && key === 'elements' && isPathLikeGraphRef(ref);
      const to = resolved || ref;
      const edgeKey = `${slug}\0${to}\0${key}\0${ref}`;
      if (edgeKeys.has(edgeKey)) continue;
      edgeKeys.add(edgeKey);
      edges.push({ from: slug, to, via: key, ref, resolved: Boolean(resolved), external });
      if (!resolved && !external) danglingCount += 1;
    }
  }

  const malformedCount = concepts.reduce((count, concept) => count + concept.malformedLines, 0);
  return {
    nodes: concepts,
    edges,
    issueCount: ambiguousCount + danglingCount + malformedCount,
    aliasToSlug,
  };
}

// Undirected components over resolved edges by BFS, O(V + E); groups of only ignored kinds drop.
function actionableComponentCounts(graph: CompiledGraph): {
  actionable: number;
  ignored: number;
  actionableGroups: string[][];
} {
  const kindBySlug = new Map(graph.nodes.map((n) => [n.slug, n.kind]));
  const adjacency = new Map<string, Set<string>>();
  const ensure = (slug: string) => {
    let set = adjacency.get(slug);
    if (!set) {
      set = new Set();
      adjacency.set(slug, set);
    }
    return set;
  };
  for (const node of graph.nodes) ensure(node.slug);
  for (const edge of graph.edges) {
    if (!edge.resolved) continue;
    ensure(edge.from).add(edge.to);
    ensure(edge.to).add(edge.from);
  }

  const visited = new Set<string>();
  let actionable = 0;
  let ignored = 0;
  const actionableGroups: string[][] = [];
  for (const node of graph.nodes) {
    if (visited.has(node.slug)) continue;
    const queue = [node.slug];
    visited.add(node.slug);
    const groupSlugs: string[] = [];
    // Head pointer for O(1) dequeue — `Array.shift()` is O(n).
    let head = 0;
    while (head < queue.length) {
      const current = queue[head++];
      groupSlugs.push(current);
      for (const next of adjacency.get(current) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    const onlyIgnored = groupSlugs.every((slug) => {
      const kind = kindBySlug.get(slug);
      return kind !== undefined && HEALTH_IGNORED_COMPONENT_KINDS.has(kind);
    });
    if (onlyIgnored) {
      ignored += 1;
    } else {
      actionable += 1;
      actionableGroups.push(groupSlugs.slice().sort((a, b) => a.localeCompare(b, 'en')));
    }
  }
  actionableGroups.sort((a, b) => b.length - a.length || (a[0] ?? '').localeCompare(b[0] ?? '', 'en'));
  return { actionable, ignored, actionableGroups };
}

// Mirrors MCP `missing_domain_containment`: a `domain:` the domain does not link back.
function missingDomainContainment(graph: CompiledGraph): MissingContainmentTarget[] {
  const slugSet = new Set(graph.nodes.map((n) => n.slug));
  // Exact slug first, then a single-target alias (MCP `resolveOptional`).
  const resolveOptional = (name: string): string | null =>
    slugSet.has(name) ? name : graph.aliasToSlug.get(name) ?? null;
  // O(E) index replaces repeated domain-edge scans.
  const membersByDomain = new Map<string, Map<string, Set<string>>>();
  for (const edge of graph.edges) {
    if (!edge.resolved || !['capabilities', 'elements', 'contains'].includes(edge.via)) continue;
    let relations = membersByDomain.get(edge.from);
    if (!relations) membersByDomain.set(edge.from, (relations = new Map()));
    let members = relations.get(edge.via);
    if (!members) relations.set(edge.via, (members = new Set()));
    members.add(edge.to);
  }

  const targets: MissingContainmentTarget[] = [];
  for (const node of graph.nodes.toSorted((a, b) => a.slug.localeCompare(b.slug, 'en'))) {
    if (node.kind !== 'capability' && node.kind !== 'element') continue;
    const domainSlug = node.domain === null ? null : resolveOptional(node.domain);
    if (!domainSlug) continue;
    const relation = node.kind === 'capability' ? 'capabilities' : 'elements';
    if (
      membersByDomain.get(domainSlug)?.get(relation)?.has(node.slug) ||
      membersByDomain.get(domainSlug)?.get('contains')?.has(node.slug)
    ) {
      continue;
    }
    targets.push({ slug: node.slug, domain: domainSlug });
  }
  return targets;
}

/** DFS calls the cycle count may spend, as many as the Insights cycle list; past it the count is a floor. */
const CYCLE_STEP_BUDGET = 500_000;

// Dependency cycles up to MAX_DEPTH, matching the engine's `cycles({types:['dependencies']})`, where a
// node that depends on itself is a cycle of one. Each is counted once, from its smallest slug (the
// minimum-vertex rule), so no key set grows with the count. Worst case O(V·b^MAX_DEPTH) for out-degree
// b, stopped at CYCLE_STEP_BUDGET calls; a reverse BFS per start over the slugs above it, O(V·(V+E)),
// prunes branches that cannot close.
function dependencyCycleCount(graph: CompiledGraph): { count: number; partial: boolean } {
  const MAX_DEPTH = 8;
  const successors = new Map<string, Set<string>>();
  const predecessors = new Map<string, Set<string>>();
  const selfDependent = new Set<string>();
  const link = (links: Map<string, Set<string>>, from: string, to: string) => {
    const targets = links.get(from);
    if (targets) targets.add(to);
    else links.set(from, new Set([to]));
  };
  for (const edge of graph.edges) {
    if (!edge.resolved || normalizeRelationType(edge.via) !== 'dependencies') continue;
    if (edge.from === edge.to) {
      selfDependent.add(edge.from);
      continue;
    }
    link(successors, edge.from, edge.to);
    link(predecessors, edge.to, edge.from);
  }

  const reverseDistances = (start: string): Map<string, number> => {
    const dist = new Map<string, number>();
    let frontier = [start];
    for (let step = 1; step <= MAX_DEPTH && frontier.length > 0; step += 1) {
      const next: string[] = [];
      for (const node of frontier) {
        for (const previous of predecessors.get(node) ?? []) {
          if (previous <= start || dist.has(previous)) continue;
          dist.set(previous, step);
          next.push(previous);
        }
      }
      frontier = next;
    }
    return dist;
  };

  let count = selfDependent.size;
  let steps = 0;
  let partial = false;
  const onPath = new Set<string>();
  const dfs = (start: string, current: string, length: number, backDist: Map<string, number>) => {
    if (steps++ > CYCLE_STEP_BUDGET) {
      partial = true;
      return;
    }
    for (const next of successors.get(current) ?? []) {
      if (next === start) {
        count += 1;
        continue;
      }
      if (next < start || onPath.has(next) || length >= MAX_DEPTH) continue;
      // Cycle length = length + backDist ≤ MAX_DEPTH, or this branch cannot close.
      const back = backDist.get(next);
      if (back === undefined || length + back > MAX_DEPTH) continue;
      onPath.add(next);
      dfs(start, next, length + 1, backDist);
      onPath.delete(next);
      if (partial) return;
    }
  };

  for (const start of [...successors.keys()].sort()) {
    const backDist = reverseDistances(start);
    if (backDist.size === 0) continue;
    onPath.add(start);
    dfs(start, start, 1, backDist);
    onPath.delete(start);
    if (partial) break;
  }
  return { count, partial };
}

/** An unchanged file keeps its document object, so a save reads only the documents it replaced. */
const factsByDocument = new WeakMap<VaultHealthDoc, ConceptFacts | null>();

function conceptFactsOf(doc: VaultHealthDoc): ConceptFacts | null {
  let facts = factsByDocument.get(doc);
  if (facts === undefined) {
    facts = readConceptFacts(doc);
    factsByDocument.set(doc, facts);
  }
  return facts;
}

function sameFacts(a: ConceptFacts, b: ConceptFacts): boolean {
  if (a === b) return true;
  return (
    a.slug === b.slug &&
    a.kind === b.kind &&
    a.ownName === b.ownName &&
    a.domain === b.domain &&
    a.malformedLines === b.malformedLines &&
    a.refs.length === b.refs.length &&
    a.refs.every(({ key, ref }, at) => key === b.refs[at].key && ref === b.refs[at].ref)
  );
}

const lastHealth = createFolderMemory<{ concepts: readonly ConceptFacts[]; health: VaultHealthResult }>();

/**
 * The six status-flipping checks of MCP `health()`, from raw frontmatter. O(documents) while no
 * concept's facts changed since the folder's last answer, which is then given back; any other
 * change computes the whole folder's health. A document is read once, so it must not be mutated.
 */
export function computeVaultHealth(docs: readonly VaultHealthDoc[]): VaultHealthResult {
  const concepts = docs.map(conceptFactsOf).filter((concept) => concept !== null);
  const last = lastHealth.last(docs);
  const unchanged =
    last !== undefined &&
    last.concepts.length === concepts.length &&
    last.concepts.every((concept, at) => sameFacts(concept, concepts[at]));
  const health = unchanged ? last.health : healthOfConcepts(concepts);
  lastHealth.keep(docs, { concepts, health });
  return health;
}

function healthOfConcepts(concepts: readonly ConceptFacts[]): VaultHealthResult {
  const graph = compileHealthGraph(concepts);
  const unresolvedEdges = graph.edges.filter((e) => !e.resolved && !e.external).length;
  const { actionable, ignored, actionableGroups } = actionableComponentCounts(graph);
  const { count: dependencyCycles, partial: dependencyCyclesPartial } = dependencyCycleCount(graph);
  const missingContainment = missingDomainContainment(graph);
  const relationRecommendations = missingContainment.length;
  const islands = actionableGroups.slice(1);

  const checks: VaultHealthCheck[] = [
    // An empty vault fails, or a wrong folder reads as healthy.
    { id: 'vault_present', status: graph.nodes.length === 0 ? 'fail' : 'pass', count: graph.nodes.length },
    { id: 'compile_issues', status: graph.issueCount === 0 ? 'pass' : 'warn', count: graph.issueCount },
    { id: 'unresolved_edges', status: unresolvedEdges === 0 ? 'pass' : 'warn', count: unresolvedEdges },
    { id: 'dependency_cycles', status: dependencyCycles === 0 ? 'pass' : 'fail', count: dependencyCycles },
    {
      id: 'relation_recommendations',
      status: relationRecommendations === 0 ? 'pass' : 'warn',
      count: relationRecommendations,
    },
    { id: 'components', status: actionable <= 1 ? 'pass' : 'info', count: actionable },
  ];

  const status: VaultHealthStatus = checks.some(
    (check) => check.status === 'fail' || check.status === 'warn',
  )
    ? 'needs_attention'
    : 'healthy';

  return {
    status,
    checks,
    unavailableChecks: UNAVAILABLE_CHECKS,
    summary: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      unresolvedEdges,
      issues: graph.issueCount,
      actionableComponents: actionable,
      ignoredComponents: ignored,
      dependencyCycles,
      dependencyCyclesPartial,
      relationRecommendations,
    },
    missingContainment,
    islands,
  };
}
