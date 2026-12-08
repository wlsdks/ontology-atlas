import { containmentKeyFor, CONTAINMENT_KEYS } from "../../vault-document/containment-keys";
import { WIKI_DIR } from "../../library/wiki-page-schema";
import { MAP_CONCEPT_KINDS } from "../vault-shape";
import { layoutRadialTree } from "./radial-layout";

/**
 * A folder's last map, small enough to keep beside its recent-folder record: the concepts' kinds
 * and places, some relations, the first ring's names and the census per kind. Computed from the
 * folder's files at the moment its counts are, so deleting it changes no answer (`local-first.md`).
 */

/** The version of the stored shape below; a record with another one is read as having none. */
export const MAP_SUMMARY_FORMAT = 1;
/** At most this many concepts are drawn: the hub, then each ring in turn until the cap. */
export const MAP_SUMMARY_MAX_NODES = 200;
export const MAP_SUMMARY_MAX_EDGES = 300;
/** Names kept for the first ring only, cut to a short label. */
export const MAP_SUMMARY_MAX_LABELS = 12;
export const MAP_SUMMARY_LABEL_MAX_CHARS = 24;
/** The whole stored value as JSON, in UTF-8 bytes. */
export const MAP_SUMMARY_MAX_BYTES = 4096;
/** Positions are quantised to one byte per axis: 0..GRID, the centre at GRID / 2. */
export const MAP_SUMMARY_GRID = 254;

export type MapSummaryKind = "project" | "domain" | "capability" | "element";
export const MAP_SUMMARY_KINDS: readonly MapSummaryKind[] = ["project", "domain", "capability", "element"];

/**
 * What the record stores. `nodes` packs kind, x, y per concept; `edges` packs two node indexes,
 * the first `tree` of them the containment tree as parent then child, relations after.
 */
export interface VaultMapSummary {
  format: typeof MAP_SUMMARY_FORMAT;
  counts: Record<MapSummaryKind, number>;
  nodes: string;
  edges: string;
  tree: number;
  labels: [number, string][];
}

export interface MapSummaryNode {
  kind: MapSummaryKind;
  /** In the unit disc, the centre at 0. */
  x: number;
  y: number;
}

/** A summary read back for drawing. */
export interface MapSummaryPicture {
  counts: Record<MapSummaryKind, number>;
  nodes: MapSummaryNode[];
  edges: [number, number][];
  /** How many leading `edges` are the containment tree, parent first. */
  treeEdgeCount: number;
  labels: ReadonlyMap<number, string>;
}

export interface MapSummaryDoc {
  slug: string;
  title?: string;
  frontmatter?: Record<string, unknown> | null;
}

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

/** A ref resolves to a slug that exists, else to the one concept with that file name; a shared name resolves to none. */
function resolverFor(concepts: readonly Concept[]): (ref: string) => number {
  const bySlug = new Map<string, number>();
  const byTail = new Map<string, number>();
  concepts.forEach((concept, index) => {
    bySlug.set(concept.slug, index);
    const tail = tailOf(concept.slug);
    byTail.set(tail, byTail.has(tail) ? -1 : index);
  });
  return (ref) => {
    const slug = refSlug(ref);
    return bySlug.get(slug) ?? byTail.get(tailOf(slug)) ?? -1;
  };
}

function shortLabel(title: string): string {
  const characters = Array.from(title.trim());
  return characters.length <= MAP_SUMMARY_LABEL_MAX_CHARS ? characters.join("") : `${characters.slice(0, MAP_SUMMARY_LABEL_MAX_CHARS - 1).join("")}…`;
}

function quantise(value: number): number {
  return Math.round(((Math.max(-1, Math.min(1, value)) + 1) / 2) * MAP_SUMMARY_GRID);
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
 * The summary of a folder's map, O(docs + refs). Each concept's parent is the holder its `domain`
 * names or the first holder listing it; the hub is the project holding the most, and everything
 * without a parent hangs from it.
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

  /* Kept breadth-first from the centre, so a cap drops the outer ring first. */
  const children: number[][] = concepts.map(() => []);
  const top: number[] = [];
  parent.forEach((holder, index) => {
    if (index === hub) return;
    if (holder >= 0) children[holder].push(index);
    else top.push(index);
  });
  const kept: number[] = [];
  const keptAt = new Map<number, number>();
  const queue = hub >= 0 ? [hub] : [...top];
  if (hub >= 0) children[hub].push(...top);
  for (let cursor = 0; cursor < queue.length && kept.length < MAP_SUMMARY_MAX_NODES; cursor += 1) {
    const index = queue[cursor];
    if (keptAt.has(index)) continue;
    keptAt.set(index, kept.length);
    kept.push(index);
    queue.push(...children[index]);
  }

  const topSet = new Set(top);
  const treeParent = kept.map((index) => {
    if (index === hub) return -1;
    const holder = topSet.has(index) ? hub : parent[index];
    return keptAt.get(holder) ?? -1;
  });
  const points = layoutRadialTree(treeParent, hub >= 0 ? 0 : -1);

  const nodeBytes: number[] = [];
  kept.forEach((index, position) => {
    const point = points[position] ?? { x: 0, y: 0 };
    nodeBytes.push(MAP_SUMMARY_KINDS.indexOf(concepts[index].kind), quantise(point.x), quantise(point.y));
  });

  const edgeKeys = new Set<string>();
  const edgeBytes: number[] = [];
  const addEdge = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || edgeBytes.length / 2 >= MAP_SUMMARY_MAX_EDGES) return;
    const key = from < to ? `${from}:${to}` : `${to}:${from}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edgeBytes.push(from, to);
  };
  treeParent.forEach((holder, position) => addEdge(holder, position));
  const tree = edgeBytes.length / 2;
  kept.forEach((index, position) => {
    for (const key of RELATION_KEYS) {
      for (const ref of stringList(concepts[index].frontmatter[key])) addEdge(position, keptAt.get(resolve(ref)) ?? -1);
    }
  });

  const labels: [number, string][] = [];
  for (let position = 0; position < kept.length && labels.length < MAP_SUMMARY_MAX_LABELS; position += 1) {
    if (points[position]?.depth === 1) labels.push([position, shortLabel(concepts[kept[position]].title)]);
  }

  return { format: MAP_SUMMARY_FORMAT, counts, nodes: packBytes(nodeBytes), edges: packBytes(edgeBytes), tree, labels };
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
  const summary = value as Partial<VaultMapSummary>;
  if (summary.format !== MAP_SUMMARY_FORMAT || typeof summary.nodes !== "string" || typeof summary.edges !== "string") return null;
  const counts = summary.counts;
  if (!counts || !MAP_SUMMARY_KINDS.every((kind) => isCount(counts[kind]))) return null;
  const nodeBytes = unpackBytes(summary.nodes);
  const edgeBytes = unpackBytes(summary.edges);
  if (!nodeBytes || !edgeBytes || nodeBytes.length % 3 !== 0 || edgeBytes.length % 2 !== 0) return null;
  const nodes: MapSummaryNode[] = [];
  for (let offset = 0; offset < nodeBytes.length; offset += 3) {
    const kind = MAP_SUMMARY_KINDS[nodeBytes[offset]];
    if (!kind) return null;
    nodes.push({ kind, x: (nodeBytes[offset + 1] / MAP_SUMMARY_GRID) * 2 - 1, y: (nodeBytes[offset + 2] / MAP_SUMMARY_GRID) * 2 - 1 });
  }
  const edges: [number, number][] = [];
  const storedTree = isCount(summary.tree) ? summary.tree : 0;
  let treeEdgeCount = 0;
  for (let offset = 0; offset < edgeBytes.length; offset += 2) {
    const from = edgeBytes[offset];
    const to = edgeBytes[offset + 1];
    if (from >= nodes.length || to >= nodes.length) continue;
    if (offset / 2 < storedTree) treeEdgeCount += 1;
    edges.push([from, to]);
  }
  const labels = new Map<number, string>();
  for (const entry of Array.isArray(summary.labels) ? summary.labels : []) {
    if (Array.isArray(entry) && isCount(entry[0]) && entry[0] < nodes.length && typeof entry[1] === "string") labels.set(entry[0], entry[1]);
  }
  return { counts: { project: counts.project, domain: counts.domain, capability: counts.capability, element: counts.element }, nodes, edges, treeEdgeCount, labels };
}
