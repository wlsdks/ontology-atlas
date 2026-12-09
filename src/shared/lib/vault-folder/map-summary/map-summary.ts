import { containmentKeyFor, CONTAINMENT_KEYS } from "../../vault-document/containment-keys";
import { slugifyName } from "../../vault-document/slugify-name";
import { WIKI_DIR } from "../../library/wiki-page-schema";
import { MAP_CONCEPT_KINDS } from "../vault-shape";

/**
 * A folder's last map, small enough to keep beside its recent-folder record: the concepts' kinds,
 * the containment tree and some relations, the first ring's domains with their names and totals,
 * and the census per kind. Computed from the
 * folder's files at the moment its counts are, so deleting it changes no answer (`local-first.md`).
 */

/**
 * The version of the stored shape below. 2 keeps one byte per concept (its kind, no place: the door
 * lays its islands out itself) and `held`; a 1 record still reads, its totals the drawn counts.
 */
export const MAP_SUMMARY_FORMAT = 2;
const READABLE_FORMATS: ReadonlySet<unknown> = new Set([1, MAP_SUMMARY_FORMAT]);
/** At most this many concepts are drawn: the hub, the first ring, then each first-ring holder in turn. */
export const MAP_SUMMARY_MAX_NODES = 200;
export const MAP_SUMMARY_MAX_EDGES = 300;
/** First-ring domains whose totals and names are kept, the biggest first; the door draws one island each. */
export const MAP_SUMMARY_MAX_HOLDERS = 24;
export const MAP_SUMMARY_LABEL_MAX_CHARS = 24;
/** The whole stored value as JSON, in UTF-8 bytes. */
export const MAP_SUMMARY_MAX_BYTES = 4096;

export type MapSummaryKind = "project" | "domain" | "capability" | "element";
export const MAP_SUMMARY_KINDS: readonly MapSummaryKind[] = ["project", "domain", "capability", "element"];

/**
 * What the record stores. `nodes` packs one kind byte per concept; `edges` packs two node indexes,
 * the first `tree` of them the containment tree as parent then child, relations after. `held` pairs
 * a first-ring domain's node index with how many concepts it holds in the folder, drawn or not.
 */
export interface VaultMapSummary {
  format: typeof MAP_SUMMARY_FORMAT;
  counts: Record<MapSummaryKind, number>;
  nodes: string;
  edges: string;
  tree: number;
  labels: [number, string][];
  held: [number, number][];
}

export interface MapSummaryNode {
  kind: MapSummaryKind;
}

/** A summary read back for drawing. */
export interface MapSummaryPicture {
  counts: Record<MapSummaryKind, number>;
  nodes: MapSummaryNode[];
  edges: [number, number][];
  /** How many leading `edges` are the containment tree, parent first. */
  treeEdgeCount: number;
  labels: ReadonlyMap<number, string>;
  /** Concepts each first-ring domain holds in the folder; null for a format 1 record, which kept none. */
  held: ReadonlyMap<number, number> | null;
}

export interface MapSummaryDoc {
  slug: string;
  title?: string;
  frontmatter?: Record<string, unknown> | null;
}

/** The order parentless concepts take in the first ring: holders first, a second project last. */
const FIRST_RING_RANK: Record<MapSummaryKind, number> = { domain: 0, capability: 1, element: 2, project: 3 };

/** Relations other than containment, drawn when both ends are kept. */
const RELATION_KEYS = ["dependencies", "relates", "describes", "contains"] as const;

interface Concept {
  slug: string;
  kind: MapSummaryKind;
  title: string;
  frontmatter: Record<string, unknown>;
}

function refSlug(ref: string): string {
  return ref.normalize("NFC").trim().replace(/\.md$/i, "");
}

function tailOf(slug: string): string {
  return slug.slice(slug.lastIndexOf("/") + 1);
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim() !== "") : [];
}

/**
 * A ref resolves as the map resolves it (`derive-ontology-from-vault.ts`): by a concept's full slug,
 * file name or frontmatter `slug:`, else by its slugified name against file names. A name two
 * concepts claim resolves to none.
 */
function resolverFor(concepts: readonly Concept[]): (ref: string) => number {
  const aliases = new Map<string, number>();
  const byTail = new Map<string, number>();
  const claim = (table: Map<string, number>, alias: string, index: number) => {
    const claimed = table.get(alias);
    table.set(alias, claimed === undefined || claimed === index ? index : -1);
  };
  concepts.forEach((concept, index) => {
    const tail = tailOf(concept.slug);
    claim(aliases, concept.slug, index);
    claim(aliases, tail, index);
    const ownSlug = concept.frontmatter.slug;
    if (typeof ownSlug === "string" && ownSlug.trim() !== "") claim(aliases, refSlug(ownSlug), index);
    claim(byTail, tail, index);
  });
  return (ref) => {
    const slug = refSlug(ref);
    const exact = aliases.get(slug) ?? aliases.get(tailOf(slug));
    if (exact !== undefined) return exact;
    return byTail.get(slugifyName(tailOf(slug))) ?? -1;
  };
}

/** A title as a name: control and format characters dropped, at most `max` characters, cut with an ellipsis. */
function shortLabel(title: string, max: number): string {
  const characters = Array.from(title.replace(/[\p{Cc}\p{Cf}]/gu, "").trim());
  return characters.length <= max ? characters.join("") : `${characters.slice(0, max - 1).join("")}…`;
}

function packBytes(bytes: readonly number[]): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function unpackBytes(packed: string): number[] | null {
  try {
    return Array.from(atob(packed), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * The concepts drawn, at most `MAP_SUMMARY_MAX_NODES`: the hub, the holders (the first-ring
 * domains the door draws as islands), the rest of the first ring, then one concept from each
 * holder's subtree in turn, breadth-first inside it, so a cap leaves every island some members
 * rather than letting the first ones take the budget; what is left goes round the rest of the
 * first ring the same way. A parent is always kept before its child. O(n) over the concepts.
 */
function keepRoundRobin(hub: number, holders: readonly number[], firstRing: readonly number[], children: readonly number[][]): number[] {
  const kept: number[] = [];
  const isKept = new Uint8Array(children.length);
  const keep = (index: number) => {
    if (isKept[index] || kept.length >= MAP_SUMMARY_MAX_NODES) return false;
    isKept[index] = 1;
    kept.push(index);
    return true;
  };
  if (hub >= 0) keep(hub);
  for (const index of holders) keep(index);
  for (const index of firstRing) keep(index);
  const takeTurns = (roots: readonly number[]) => {
    /* One queue per root, read from a cursor so nothing is shifted. */
    let active = roots.filter((index) => isKept[index] && children[index].length > 0).map((index) => ({ queue: children[index].slice(), cursor: 0 }));
    while (active.length > 0 && kept.length < MAP_SUMMARY_MAX_NODES) {
      for (const holder of active) {
        const index = holder.queue[holder.cursor];
        holder.cursor += 1;
        /* Pushed one by one: a spread of a huge child list overflows the call stack. */
        if (keep(index)) for (const child of children[index]) holder.queue.push(child);
      }
      active = active.filter((holder) => holder.cursor < holder.queue.length);
    }
  };
  takeTurns(holders);
  const holderSet = new Set(holders);
  takeTurns(firstRing.filter((index) => !holderSet.has(index)));
  return kept;
}

/** Concepts under each concept in the containment forest, itself excluded. O(n). */
function subtreeSizes(roots: readonly number[], children: readonly number[][]): number[] {
  const order: number[] = roots.slice();
  for (let cursor = 0; cursor < order.length; cursor += 1) for (const child of children[order[cursor]]) order.push(child);
  const sizes = new Array<number>(children.length).fill(0);
  for (let cursor = order.length - 1; cursor >= 0; cursor -= 1) {
    for (const child of children[order[cursor]]) sizes[order[cursor]] += sizes[child] + 1;
  }
  return sizes;
}

/**
 * The summary of a folder's map, O(n log n + refs) for n concepts: two sorts, the rest linear. Each
 * concept's parent is the holder its `domain` names or the first holder listing it; the hub is the
 * project holding the most, and everything without a parent hangs from it.
 */
export function summarizeVaultMap(docs: ReadonlyArray<MapSummaryDoc>): VaultMapSummary {
  const concepts: Concept[] = [];
  const counts: Record<MapSummaryKind, number> = { project: 0, domain: 0, capability: 0, element: 0 };
  for (const doc of docs) {
    if (doc.slug.startsWith(`${WIKI_DIR}/`)) continue;
    const kind = doc.frontmatter?.kind;
    if (typeof kind !== "string" || !MAP_CONCEPT_KINDS.has(kind)) continue;
    counts[kind as MapSummaryKind] += 1;
    concepts.push({ slug: doc.slug.normalize("NFC"), kind: kind as MapSummaryKind, title: doc.title ?? tailOf(doc.slug), frontmatter: doc.frontmatter ?? {} });
  }
  concepts.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const resolve = resolverFor(concepts);

  const parent = new Array<number>(concepts.length).fill(-1);
  const holds = (holder: number, child: number) => holder >= 0 && holder !== child && containmentKeyFor(concepts[holder].kind, concepts[child].kind) !== null;
  concepts.forEach((concept, index) => {
    const domain = concept.frontmatter.domain;
    if (typeof domain !== "string") return;
    const holder = resolve(domain);
    if (holds(holder, index)) parent[index] = holder;
  });
  concepts.forEach((concept, holder) => {
    for (const key of CONTAINMENT_KEYS) {
      for (const ref of stringList(concept.frontmatter[key])) {
        const child = resolve(ref);
        if (child >= 0 && parent[child] === -1 && holds(holder, child)) parent[child] = holder;
      }
    }
  });

  const childCount = new Array<number>(concepts.length).fill(0);
  for (const holder of parent) if (holder >= 0) childCount[holder] += 1;
  let hub = -1;
  concepts.forEach((concept, index) => {
    if (concept.kind === "project" && (hub === -1 || childCount[index] > childCount[hub])) hub = index;
  });

  const children: number[][] = concepts.map(() => []);
  const top: number[] = [];
  parent.forEach((holder, index) => {
    if (index === hub) return;
    if (holder >= 0) children[holder].push(index);
    else top.push(index);
  });
  /* Parentless concepts join the first ring holders first, so a cap keeps the domains and their names. */
  top.sort((a, b) => FIRST_RING_RANK[concepts[a].kind] - FIRST_RING_RANK[concepts[b].kind] || a - b);
  const firstRing = hub >= 0 ? children[hub].slice() : top;
  if (hub >= 0) for (const index of top) firstRing.push(index);
  const sizes = subtreeSizes(firstRing, children);
  /* The biggest first-ring domains, in first-ring order: the islands the door will draw. */
  const ringOrder = new Map(firstRing.map((index, position) => [index, position]));
  const holders = firstRing
    .filter((index) => concepts[index].kind === "domain")
    .sort((a, b) => sizes[b] - sizes[a] || ringOrder.get(a)! - ringOrder.get(b)!)
    .slice(0, MAP_SUMMARY_MAX_HOLDERS)
    .sort((a, b) => ringOrder.get(a)! - ringOrder.get(b)!);
  const kept = keepRoundRobin(hub, holders, firstRing, children);
  const keptAt = new Map<number, number>();
  kept.forEach((index, position) => keptAt.set(index, position));

  const nodeBytes = kept.map((index) => MAP_SUMMARY_KINDS.indexOf(concepts[index].kind));
  const edgeKeys = new Set<string>();
  const edgeBytes: number[] = [];
  const addEdge = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || edgeBytes.length / 2 >= MAP_SUMMARY_MAX_EDGES) return;
    const key = from < to ? `${from}:${to}` : `${to}:${from}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edgeBytes.push(from, to);
  };
  const topSet = new Set(top);
  kept.forEach((index, position) => {
    if (index === hub) return;
    addEdge(keptAt.get(topSet.has(index) ? hub : parent[index]) ?? -1, position);
  });
  const tree = edgeBytes.length / 2;
  kept.forEach((index, position) => {
    for (const key of RELATION_KEYS) {
      for (const ref of stringList(concepts[index].frontmatter[key])) addEdge(position, keptAt.get(resolve(ref)) ?? -1);
    }
  });

  const held: [number, number][] = holders.map((index) => [keptAt.get(index)!, sizes[index]]);
  const labels: [number, string][] = holders.map((index) => [keptAt.get(index)!, shortLabel(concepts[index].title, MAP_SUMMARY_LABEL_MAX_CHARS)]);

  return withinBytes({ format: MAP_SUMMARY_FORMAT, counts, nodes: packBytes(nodeBytes), edges: packBytes(edgeBytes), tree, labels, held }, holders.map((index) => concepts[index].title));
}

function summaryBytes(summary: VaultMapSummary): number {
  return new TextEncoder().encode(JSON.stringify(summary)).length;
}

/** Each step down the names may take before relations are dropped to keep the record in its bytes. */
const LABEL_STEPS = [16, 10, 6];

/**
 * The summary inside `MAP_SUMMARY_MAX_BYTES`: names shorten first, then relations go from the end,
 * then names go. The tree and the totals always stay; they alone fit with room to spare.
 */
function withinBytes(summary: VaultMapSummary, titles: readonly string[]): VaultMapSummary {
  let fitted = summary;
  for (const chars of LABEL_STEPS) {
    if (summaryBytes(fitted) <= MAP_SUMMARY_MAX_BYTES) return fitted;
    fitted = { ...fitted, labels: fitted.labels.map(([index], at) => [index, shortLabel(titles[at], chars)]) };
  }
  const edgeBytes = unpackBytes(fitted.edges) ?? [];
  let edgeCount = edgeBytes.length / 2;
  while (summaryBytes(fitted) > MAP_SUMMARY_MAX_BYTES && edgeCount > fitted.tree) {
    edgeCount = Math.max(fitted.tree, edgeCount - 20);
    fitted = { ...fitted, edges: packBytes(edgeBytes.slice(0, edgeCount * 2)) };
  }
  return summaryBytes(fitted) <= MAP_SUMMARY_MAX_BYTES ? fitted : { ...fitted, labels: [] };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * The picture a stored summary draws, or null for anything that is not one: an older record has
 * none, and a damaged one must read as none rather than fail the screen.
 */
export function readVaultMapSummary(value: unknown): MapSummaryPicture | null {
  if (!value || typeof value !== "object") return null;
  const summary = value as Partial<Omit<VaultMapSummary, "format">> & { format?: unknown };
  if (!READABLE_FORMATS.has(summary.format) || typeof summary.nodes !== "string" || typeof summary.edges !== "string") return null;
  const counts = summary.counts;
  if (!counts || !MAP_SUMMARY_KINDS.every((kind) => isCount(counts[kind]))) return null;
  const nodeBytes = unpackBytes(summary.nodes);
  const edgeBytes = unpackBytes(summary.edges);
  /* Format 1 kept a place beside each kind, two bytes the door no longer reads. */
  const nodeStride = summary.format === 1 ? 3 : 1;
  if (!nodeBytes || !edgeBytes || nodeBytes.length % nodeStride !== 0 || edgeBytes.length % 2 !== 0) return null;
  const nodes: MapSummaryNode[] = [];
  for (let offset = 0; offset < nodeBytes.length; offset += nodeStride) {
    const kind = MAP_SUMMARY_KINDS[nodeBytes[offset]];
    if (!kind) return null;
    nodes.push({ kind });
  }
  const edges: [number, number][] = [];
  const storedTree = isCount(summary.tree) ? summary.tree : 0;
  let treeEdgeCount = 0;
  for (let offset = 0; offset < edgeBytes.length; offset += 2) {
    const from = edgeBytes[offset];
    const to = edgeBytes[offset + 1];
    if (from >= nodes.length || to >= nodes.length || from === to) continue;
    const isTree = offset / 2 < storedTree;
    /* The writer puts a parent before its child, so a tree edge running back is damage: a loop would never end. */
    if (isTree && from > to) continue;
    if (isTree) treeEdgeCount += 1;
    edges.push([from, to]);
  }
  const labels = new Map<number, string>();
  for (const entry of Array.isArray(summary.labels) ? summary.labels : []) {
    if (Array.isArray(entry) && isCount(entry[0]) && entry[0] < nodes.length && typeof entry[1] === "string") labels.set(entry[0], entry[1]);
  }
  let held: Map<number, number> | null = null;
  if (summary.format !== 1) {
    held = new Map();
    for (const entry of Array.isArray(summary.held) ? summary.held : []) {
      if (Array.isArray(entry) && isCount(entry[0]) && entry[0] < nodes.length && nodes[entry[0]].kind === "domain" && isCount(entry[1])) held.set(entry[0], entry[1]);
    }
  }
  return { counts: { project: counts.project, domain: counts.domain, capability: counts.capability, element: counts.element }, nodes, edges, treeEdgeCount, labels, held };
}
