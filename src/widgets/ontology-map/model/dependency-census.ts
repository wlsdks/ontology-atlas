import type { DialModel } from "../dial/dial-shapes";

/** The folder's `depends_on` relations as the map's corner states them. */
export interface DependencyCensus {
  /** Every `depends_on` relation between two concepts on the map, each source and target once. */
  dependencies: number;
  /** Those whose two ends sit in different domains: the sum of `domain_matrix`'s rows. */
  betweenDomains: number;
  /** The directed domain pairs those join: `domain_matrix`'s row count. */
  directedPairs: number;
}

const censusByModel = new WeakMap<DialModel, DependencyCensus>();

/**
 * The folder's dependencies with the flows the Flat map draws, so the corner's figures and the
 * resting lines agree. Kept per model, so a render reads it without a second pass. O(E).
 */
export function readDependencyCensus(model: DialModel): DependencyCensus {
  const hit = censusByModel.get(model);
  if (hit) return hit;
  const { graph, places } = model.about;
  const seen = new Set<string>();
  for (const e of graph.edges) {
    if (e.relationType === "depends_on" && places.has(e.source) && places.has(e.target)) seen.add(`${e.source}\0${e.target}`);
  }
  let betweenDomains = 0;
  let directedPairs = 0;
  for (const f of model.flows) {
    betweenDomains += f.total;
    directedPairs += (f.ab > 0 ? 1 : 0) + (f.ba > 0 ? 1 : 0);
  }
  const census = { dependencies: seen.size, betweenDomains, directedPairs };
  censusByModel.set(model, census);
  return census;
}
