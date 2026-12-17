import type { TreeFocus, TreeModel } from "./tree-shapes";

/** What the node depends on, what depends on it, and its ancestors nearest first, forks included. */
export function readTreeFocus(model: TreeModel, node: number, selected: boolean): TreeFocus {
  const needs = Array.from(model.needs.subarray(model.needsStart[node]!, model.needsStart[node + 1]!));
  const usedBy = Array.from(model.usedBy.subarray(model.usedByStart[node]!, model.usedByStart[node + 1]!));
  const path: number[] = [];
  for (let p = model.parent[node]!; p >= 0; p = model.parent[p]!) path.push(p);
  return { node, selected, needs, usedBy, path };
}
