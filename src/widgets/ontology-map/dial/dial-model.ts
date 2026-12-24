import type { DialAttention, DialEvidence, DialEvidenceView, DialModel } from "./dial-shapes";

export function dialConceptTotal(model: DialModel): number {
  return model.domainOf.size + model.projects.length;
}

/** Whether `id` is a project the map draws. O(projects), and O(1) in a folder of one. */
export function isProject(model: DialModel, id: string | null | undefined): boolean {
  return id !== null && id !== undefined && (id === model.projectId || (model.projects.length > 1 && model.projects.some((project) => project.id === id)));
}

const evidenceViews = new WeakMap<DialModel, { evidence: ReadonlyMap<string, DialEvidence> | null; view: DialEvidenceView }>();

export function dialEvidenceView(model: DialModel, evidence: ReadonlyMap<string, DialEvidence> | null): DialEvidenceView {
  const hit = evidenceViews.get(model);
  if (hit && hit.evidence === evidence) return hit.view;
  const staleByDomain = new Map<string, number>();
  if (evidence) {
    // Every member counts, capability or element, as Neural's title counts them.
    for (const [id, domainId] of model.domainOf) {
      if (domainId !== null && domainId !== id && evidence.get(id) === "stale") staleByDomain.set(domainId, (staleByDomain.get(domainId) ?? 0) + 1);
    }
  }
  const view: DialEvidenceView = {
    measured: evidence !== null && [...evidence.values()].some((state) => state !== "unknown"),
    stateOf: (id) => evidence?.get(id) ?? "unknown",
    staleByDomain,
  };
  evidenceViews.set(model, { evidence, view });
  return view;
}

/** The concept that holds `id`: an element's capability, a member's domain, a domain's project. O(1). */
export function ownerOf({ projectId, projects, projectOf, domainOf, capabilityOf }: DialModel, id: string): string | null {
  const domain = domainOf.get(id);
  if (domain === undefined) return null;
  if (id === domain) return projects.length > 1 ? projectOf.get(id) ?? null : projectId;
  return capabilityOf.get(id) ?? domain;
}

export function resolveDialAttention(model: DialModel, hoveredId: string | null, focusedId: string | null): DialAttention {
  const id = focusedId ?? hoveredId;
  const selected = focusedId !== null;
  let domainId: string | null = null;
  let capabilityId: string | null = null;
  if (id !== null) {
    if (model.domainById.has(id)) domainId = id;
    else if (model.capabilityById.has(id)) capabilityId = id;
    else capabilityId = model.capabilityOf.get(id) ?? null;
    if (capabilityId !== null) domainId = model.capabilityById.get(capabilityId)?.domainId ?? null;
    else if (domainId === null) domainId = model.domainOf.get(id) ?? null;
  }
  const needsCaps = new Set<string>();
  const usedByCaps = new Set<string>();
  const relatesCaps = new Set<string>();
  const partnerDomains = new Set<string>();
  if (domainId === null) {
    return { key: `||${selected ? 1 : 0}`, domainId: null, capabilityId: null, needsCaps, usedByCaps, relatesCaps, partnerDomains, selected };
  }
  if (capabilityId !== null) {
    for (const r of model.capabilityRelates) {
      const other = r.a === capabilityId ? r.b : r.b === capabilityId ? r.a : null;
      if (other === null) continue;
      relatesCaps.add(other);
      const otherDomain = model.capabilityById.get(other)?.domainId;
      if (otherDomain && otherDomain !== domainId) partnerDomains.add(otherDomain);
    }
  }
  for (const dep of model.capabilityDependencies) {
    if (capabilityId !== null) {
      if (dep.from === capabilityId) {
        needsCaps.add(dep.to);
        if (dep.toDomain !== domainId) partnerDomains.add(dep.toDomain);
      } else if (dep.to === capabilityId) {
        usedByCaps.add(dep.from);
        if (dep.fromDomain !== domainId) partnerDomains.add(dep.fromDomain);
      }
      continue;
    }
    if (dep.fromDomain === dep.toDomain) continue;
    if (dep.fromDomain === domainId) needsCaps.add(dep.to);
    else if (dep.toDomain === domainId) usedByCaps.add(dep.from);
  }
  if (capabilityId === null) {
    for (const f of model.flows) {
      if (f.a === domainId) partnerDomains.add(f.b);
      else if (f.b === domainId) partnerDomains.add(f.a);
    }
  }
  return {
    key: `${domainId}|${capabilityId ?? ""}|${selected ? 1 : 0}`,
    domainId,
    capabilityId,
    needsCaps,
    usedByCaps,
    relatesCaps,
    partnerDomains,
    selected,
  };
}
