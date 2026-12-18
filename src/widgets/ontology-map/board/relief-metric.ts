import type { DialModel } from "../dial/dial-shapes";

const DECLARED = new Set(["depends_on", "dependencies"]);

export interface ReliefMetric {
  capability: ReadonlyMap<string, number>;
  region: ReadonlyMap<string, number>;
  capabilityMax: number;
  regionMax: number;
}

/** What a board lifts before its model is here. */
export const NO_DEPENDENTS: ReliefMetric = { capability: new Map(), region: new Map(), capabilityMax: 0, regionMax: 0 };

/**
 * The concepts that state a dependency on each capability and, from outside it, on each domain,
 * read over `model`'s containment. An element in a capability counts as the capability. O(E).
 */
export function declaredDependents({ about, capabilityOf, domainOf }: DialModel): ReliefMetric {
  const { nodes, edges } = about.graph;
  const inDomain = (id: string) => domainOf.get(id) ?? null;
  const capabilities = nodes.filter((node) => node.kind === "capability");
  const isCapability = new Set(capabilities.map((node) => node.id));
  const capabilityAt = (id: string): string | null => (isCapability.has(id) ? id : capabilityOf.get(id) ?? null);

  const byCapability = new Map<string, Set<string>>();
  const byRegion = new Map<string, Set<string>>();
  const add = (into: Map<string, Set<string>>, key: string, source: string) => {
    const set = into.get(key);
    if (set) set.add(source);
    else into.set(key, new Set([source]));
  };
  for (const e of edges) {
    if (!DECLARED.has(e.relationType)) continue;
    const targetCapability = capabilityAt(e.target);
    if (targetCapability && e.source !== targetCapability && capabilityAt(e.source) !== targetCapability)
      add(byCapability, targetCapability, e.source);
    const targetDomain = inDomain(e.target);
    if (targetDomain && inDomain(e.source) !== targetDomain) add(byRegion, targetDomain, e.source);
  }

  const capability = new Map<string, number>();
  let capabilityMax = 0;
  for (const c of capabilities) {
    const n = byCapability.get(c.id)?.size ?? 0;
    capability.set(c.id, n);
    capabilityMax = Math.max(capabilityMax, n);
  }
  const region = new Map<string, number>();
  let regionMax = 0;
  for (const d of nodes.filter((node) => node.kind === "domain")) {
    const n = byRegion.get(d.id)?.size ?? 0;
    region.set(d.id, n);
    regionMax = Math.max(regionMax, n);
  }
  return { capability, region, capabilityMax, regionMax };
}
