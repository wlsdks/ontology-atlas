import type { ChangeBaseline, FirstChangeBaseline } from "@/shared/lib/open-vault/graph-protocol";
import type { KnowledgeGraphNode } from "../../../model";
import { parseStoredJson } from "@/shared/lib/preferences/preference-storage/browser-storage";

/** What a stored baseline may be read as, and the content-overlap guard deciding whether it is restored. Pure. */

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
const isIndexArray = (value: unknown, below: number, allowMissing = false): value is number[] =>
  Array.isArray(value) &&
  value.every((item) => Number.isInteger(item) && item < below && (item >= 0 || (allowMissing && item === -1)));
const isStringPairArray = (value: unknown): value is [string, string][] =>
  Array.isArray(value) &&
  value.every((pair) => Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string");

function parsedOf(raw: string | null): Record<string, unknown> | null {
  const parsed = raw ? parseStoredJson(raw) : undefined;
  return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
}

/** Null on any shape mismatch, so corrupt or unknown payloads are ignored. */
export function readBaseline(raw: string | null): ChangeBaseline | null {
  const { v, takenAt, ids, sigs, kinds, kindOf, types, edges } = parsedOf(raw) ?? {};
  if (v !== 2 || typeof takenAt !== "number") return null;
  if (!isStringArray(ids) || !isStringArray(kinds) || !isStringArray(types)) return null;
  if (!Array.isArray(sigs) || !sigs.every((sig) => Number.isSafeInteger(sig) && sig >= 0)) return null;
  if (sigs.length > ids.length || !isIndexArray(kindOf, kinds.length, true) || kindOf.length !== sigs.length) return null;
  if (!isIndexArray(edges, ids.length) || edges.length % 3 !== 0) return null;
  for (let at = 2; at < edges.length; at += 3) if (edges[at] >= types.length) return null;
  return { v, takenAt, ids, sigs, kinds, kindOf, types, edges };
}

/** A baseline stored in the first form, which Rust renews; null on any shape mismatch. */
export function readFirstForm(raw: string | null): FirstChangeBaseline | null {
  const { v, takenAt, nodeSigs, nodeKinds, edgeKeys } = parsedOf(raw) ?? {};
  if (v !== 1 || typeof takenAt !== "number") return null;
  if (!isStringPairArray(nodeSigs) || !isStringPairArray(nodeKinds) || !isStringArray(edgeKeys)) return null;
  return { takenAt, nodeSigs, nodeKinds, edgeKeys };
}

/**
 * True when enough baseline concepts are still present; additions do not count against it, a
 * different vault scores ~0, and an empty baseline is false.
 */
export function baselineMatchesGraph(
  baseline: ChangeBaseline,
  currentNodes: readonly Pick<KnowledgeGraphNode, "id">[],
  threshold = 0.5,
): boolean {
  const total = baseline.sigs.length;
  if (total === 0) return false;
  const currentIds = new Set(currentNodes.map((node) => node.id));
  let present = 0;
  for (let at = 0; at < total; at += 1) if (currentIds.has(baseline.ids[at])) present += 1;
  return present / total >= threshold;
}
