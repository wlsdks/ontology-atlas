import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { unitOf, type OrganizationMapDocument, type OrganizationMapDocumentType, type OrganizationMapLink } from '@/widgets/organization-map';

import { standingAccounts, type Account } from './sheet-lists';

/** One relation of a document a unit holds, with the documents at its other end. */
export interface HoldingLine {
  says: string;
  /** The line leaves the held document; otherwise it arrives from another one. */
  isOutgoing: boolean;
  documents: readonly OrganizationMapDocument[];
}

export interface Holding {
  document: OrganizationMapDocument;
  /** The answers that differ, with what stands behind each. */
  differing: readonly { says: string; accounts: readonly Account[] }[];
  lines: readonly HoldingLine[];
}

const ORDER: readonly OrganizationMapDocumentType[] = ['decision', 'commitment', 'system', 'work', 'goal', 'role', 'unit'];

/**
 * What a unit holds: what differs first, then what is late, then by type. A line to the unit's own seat
 * says nothing the unit does not, so it is left out; a line from another unit stays, since the sheet
 * draws it. O(documents + links).
 */
export function unitHoldings(unit: string, documents: ReadonlyMap<string, OrganizationMapDocument>, links: readonly OrganizationMapLink[], details: ReadonlyMap<string, OverviewDocument>): Holding[] {
  const held = new Map([...documents.values()].filter((document) => document.type !== 'unit' && document.home === unit).map((document) => [document.slug, { document, differing: new Set<string>(), lines: new Map<string, { says: string; isOutgoing: boolean; documents: OrganizationMapDocument[] }>() }]));
  const addLine = (slug: string, says: string, isOutgoing: boolean, other: string) => {
    const document = documents.get(other);
    const holding = held.get(slug);
    if (!document || !holding) return;
    const key = `${says} ${isOutgoing}`;
    const line = holding.lines.get(key);
    if (line) line.documents.push(document);
    else holding.lines.set(key, { says, isOutgoing, documents: [document] });
  };
  for (const link of links) {
    const isInside = unitOf(link.from, documents) === unit && unitOf(link.to, documents) === unit;
    if (link.differs) held.get(link.from)?.differing.add(link.says);
    else if (!(isInside && ['role', 'unit'].includes(documents.get(link.to)?.type ?? ''))) addLine(link.from, link.says, true, link.to);
    if (!isInside || link.says === 'uses') addLine(link.to, link.says, false, link.from);
  }
  const rank = (holding: { document: OrganizationMapDocument; differing: ReadonlySet<string> }) =>
    (holding.differing.size > 0 ? 0 : holding.document.pastDue ? 1 : 2) * ORDER.length + ORDER.indexOf(holding.document.type);
  return [...held.values()]
    .sort((a, b) => rank(a) - rank(b) || (a.document.title < b.document.title ? -1 : 1))
    .map(({ document, differing, lines }) => ({
      document,
      differing: [...differing].map((says) => ({ says, accounts: standingAccounts(details.get(document.slug), says) })),
      lines: [...lines.values()],
    }));
}
