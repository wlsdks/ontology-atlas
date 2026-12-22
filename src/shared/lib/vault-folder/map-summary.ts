import type { MapKindCounts, VaultMapSummary } from "../open-vault/tree-facts-protocol";
import { MAP_CONCEPT_KINDS } from "../open-vault/validation-protocol";

/**
 * A folder's last map, as Rust packs it beside its recent-folder record
 * (`src-tauri/crates/folder-answers/src/tree_facts/map_summary.rs`), read back for drawing.
 * Deleting a record changes no answer: the folder's next open packs it again (`local-first.md`).
 */

/** A format 1 record still reads: it kept a place beside each kind, and no totals. */
const READABLE_FORMATS: ReadonlySet<unknown> = new Set([1, 2]);

export type MapSummaryKind = (typeof MAP_CONCEPT_KINDS)[number];
export const MAP_SUMMARY_KINDS: readonly MapSummaryKind[] = MAP_CONCEPT_KINDS;

export interface MapSummaryNode {
  kind: MapSummaryKind;
}

/** A summary read back for drawing. */
export interface MapSummaryPicture {
  counts: MapKindCounts;
  nodes: MapSummaryNode[];
  edges: [number, number][];
  /** How many leading `edges` are the containment tree, parent first. */
  treeEdgeCount: number;
  labels: ReadonlyMap<number, string>;
  /** Concepts each first-ring domain holds in the folder; null for a format 1 record, which kept none. */
  held: ReadonlyMap<number, number> | null;
}

function unpackBytes(packed: string): number[] | null {
  try {
    return Array.from(atob(packed), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * The picture a stored summary draws, or null for anything that is not one: an older record has
 * none, and a damaged one must read as none rather than fail the screen. Its names are those of
 * `locale` where the map has them, else the titles.
 */
export function readVaultMapSummary(value: unknown, locale: string | null = null): MapSummaryPicture | null {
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
  const localized: unknown = locale === null ? undefined : summary.localized?.[locale];
  for (const entry of [summary.labels, localized].flatMap((names): unknown[] => (Array.isArray(names) ? names : []))) {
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
