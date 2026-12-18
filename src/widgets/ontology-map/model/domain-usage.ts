import type { DialModel } from "../dial/dial-shapes";
import { domainPartners, type DomainPartner } from "../dial/domain-partners";

export interface DomainUsageRow {
  domainId: string;
  label: string;
  links: number;
}

export interface DomainUsage {
  usedBy: DomainUsageRow[];
  needs: DomainUsageRow[];
}

/** Reads one domain's partners from the same flows the map draws between domains. O(flows). */
export function readDomainUsage(model: DialModel, domainId: string): DomainUsage | null {
  if (!model.domainById.has(domainId)) return null;
  const partners = domainPartners(model.flows, domainId);
  const rows = (list: readonly DomainPartner[]): DomainUsageRow[] =>
    list.map((p) => ({ domainId: p.domainId, label: model.domainById.get(p.domainId)?.label ?? p.domainId, links: p.links }));
  const byWeight = (a: DomainUsageRow, b: DomainUsageRow) =>
    b.links - a.links || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  return { usedBy: rows(partners.usedBy).sort(byWeight), needs: rows(partners.needs).sort(byWeight) };
}
