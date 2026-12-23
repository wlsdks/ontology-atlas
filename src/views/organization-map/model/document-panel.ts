import type { VaultManifest } from '@/entities/docs-vault';
import { leftRuledOut } from '@/shared/lib/organization/ruled-out';
import type { Basis, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { OrganizationMapDocument, OrganizationMapLink } from '@/widgets/organization-map';

/** One line meeting the pressed document, read from its side: the document at the other end and which way the line runs. */
export interface Connection {
  link: OrganizationMapLink;
  neighbour: OrganizationMapDocument;
  /** The line leaves the pressed document (it says this of the neighbour). */
  outgoing: boolean;
}

/** The pressed document's lines, leaving it first, each set in link order. */
export function connectionsOf(slug: string, links: readonly OrganizationMapLink[], documents: ReadonlyMap<string, OrganizationMapDocument>): Connection[] {
  const leaving: Connection[] = [];
  const arriving: Connection[] = [];
  for (const link of links) {
    const outgoing = link.from === slug;
    if (!outgoing && link.to !== slug) continue;
    const neighbour = documents.get(outgoing ? link.to : link.from);
    if (neighbour) (outgoing ? leaving : arriving).push({ link, neighbour, outgoing });
  }
  return [...leaving, ...arriving];
}

/**
 * The documents, `slug` itself apart, that name `slug`: in a claim, as its answer or as who said it,
 * then every other file of the folder that links to it (a deliverable citing it), from `folder`.
 */
export function documentsNaming(slug: string, details: ReadonlyMap<string, OverviewDocument>, folder: Pick<VaultManifest, 'docs' | 'backlinkSources'> | null): { slug: string; title: string }[] {
  const naming = new Map<string, string>();
  for (const document of details.values()) {
    if (document.relations.some((relation) => relation.answers.some((answer) => answer.to === slug || answer.claims.some((claim) => claim.by === slug)))) naming.set(document.slug, document.title);
  }
  const linking = new Set(folder?.backlinkSources?.[slug]);
  for (const document of folder?.docs ?? []) if (linking.has(document.slug) && !naming.has(document.slug)) naming.set(document.slug, document.title);
  naming.delete(slug);
  return [...naming].map(([from, title]) => ({ slug: from, title }));
}

/** One standing answer on a row. */
export interface PanelAnswer {
  /** The answer as the overview gives it: the target's title for a link, the literal otherwise. */
  text: string;
  /** The answer as a ruling names it: the link's slug, or the literal. */
  answer: string;
  /** The document at the line's other end, for an answer that links. */
  neighbour: OrganizationMapDocument | null;
  /** The firmest basis behind it, in the map's order (seen, written, said): the stroke its line takes. */
  basis: Basis;
  /** What identifies the claims behind it; `null` for a line the overview has not read. */
  claimIds: string[] | null;
}

/** What identifies the claims by which `document` says `says` of `answer`; `null` when the overview holds no such standing answer. */
export function claimIdsOf(document: OverviewDocument | null | undefined, says: string, answer: string): string[] | null {
  const given = document?.relations.find((relation) => relation.says === says)?.answers.find((candidate) => (candidate.to ?? candidate.answer) === answer);
  return given?.standing ? given.claimIds : null;
}

/** One relation of the pressed document: what stands now, and how many answers no longer do. */
export interface PanelRow {
  says: string;
  /** Standing answers, in the overview's order; empty when only earlier ones remain. */
  answers: PanelAnswer[];
  /** A relation with one answer at a time holds more than one standing answer: the accounts differ. */
  differs: boolean;
  /** Answers replaced, ruled out or otherwise set aside: counted here, listed in Organization. */
  earlier: number;
  /** Nothing stands and the last answer was ruled out on this day. */
  ruledOut: string | null;
}

/** One source sentence behind the rows, printed once however many claims it backs. */
export interface PanelSource {
  source: string;
  quote: string;
  basis: Basis;
  /** The newest day a claim cites it. */
  when: string;
  /** The `says` of each row it backs, in row order. */
  backs: string[];
}

export interface DocumentPanelModel {
  rows: PanelRow[];
  /** Lines arriving at the pressed document. */
  arriving: Connection[];
  /** The newest distinct sentences, at most `SOURCES_SHOWN`. */
  sources: PanelSource[];
  /** Sentences beyond those shown, which Organization lists. */
  moreSources: number;
  openQuestions: number;
}

export const SOURCES_SHOWN = 3;

/** The map's stroke order: the first basis present sets a line's stroke. */
const FIRMNESS: readonly Basis[] = ['seen', 'written', 'said'];

const firmest = (bases: readonly Basis[]): Basis => FIRMNESS.find((basis) => bases.includes(basis)) ?? 'seen';

/**
 * What the map's document panel shows, from the overview's reading of the document and the lines
 * meeting it on the map. Each relation is one row of its standing answers; an answer set aside is
 * only counted. A line leaving the document that no standing answer names (the overview not read
 * yet, or a hand write the next read will carry) is still a row, so every leaving line is reachable
 * once and only once. Source sentences are gathered once each, with the rows they back.
 */
export function documentPanelModel(document: OverviewDocument | null, connections: readonly Connection[]): DocumentPanelModel {
  const leaving = connections.filter((connection) => connection.outgoing);
  const rows: PanelRow[] = [];
  const sources = new Map<string, PanelSource>();
  for (const relation of document?.relations ?? []) {
    const standing = relation.answers.filter((answer) => answer.standing);
    const row: PanelRow = { says: relation.says, answers: [], differs: relation.one && standing.length > 1, earlier: relation.answers.length - standing.length, ruledOut: leftRuledOut(relation) };
    for (const answer of standing) {
      const claims = answer.claims.filter((claim) => claim.ruledOut === null);
      const line = answer.to ? leaving.find(({ link }) => link.says === relation.says && link.to === answer.to) : undefined;
      row.answers.push({ text: answer.answer, answer: answer.to ?? answer.answer, neighbour: line?.neighbour ?? null, basis: firmest(claims.map((claim) => claim.basis)), claimIds: answer.claimIds });
      for (const claim of claims) {
        if (!claim.quote) continue;
        const key = `${claim.source}\u0000${claim.quote}`;
        const known = sources.get(key);
        if (!known) {
          sources.set(key, { source: claim.source, quote: claim.quote, basis: claim.basis, when: claim.when, backs: [relation.says] });
          continue;
        }
        if (claim.when > known.when) known.when = claim.when;
        if (!known.backs.includes(relation.says)) known.backs.push(relation.says);
      }
    }
    if (row.answers.length > 0 || row.earlier > 0) rows.push(row);
  }
  for (const { link, neighbour } of leaving) {
    const named = rows.some((row) => row.says === link.says && row.answers.some((answer) => answer.neighbour?.slug === neighbour.slug));
    if (named) continue;
    const answer: PanelAnswer = { text: neighbour.title, answer: neighbour.slug, neighbour, basis: firmest(link.bases), claimIds: null };
    const row = rows.find((candidate) => candidate.says === link.says);
    if (row) row.answers.push(answer);
    else rows.push({ says: link.says, answers: [answer], differs: link.differs, earlier: 0, ruledOut: null });
  }
  // Newest first; a stable sort keeps the reading order among sentences of one day.
  const sentences = [...sources.values()].sort((a, b) => (a.when === b.when ? 0 : a.when > b.when ? -1 : 1));
  return {
    rows,
    // One relation's arrivals stand together, so the list can say its name once.
    arriving: groupBySays(connections.filter((connection) => !connection.outgoing)),
    sources: sentences.slice(0, SOURCES_SHOWN),
    moreSources: Math.max(0, sentences.length - SOURCES_SHOWN),
    openQuestions: document?.openQuestions.length ?? 0,
  };
}

/** Connections with one relation together, in the order each relation first appears. O(n). */
function groupBySays(connections: Connection[]): Connection[] {
  const order: string[] = [];
  const bySays = new Map<string, Connection[]>();
  for (const connection of connections) {
    const says = connection.link.says;
    const group = bySays.get(says);
    if (group) group.push(connection);
    else {
      bySays.set(says, [connection]);
      order.push(says);
    }
  }
  return order.flatMap((says) => bySays.get(says) ?? []);
}

/**
 * A quote as a person reads it: a Markdown table row (`| a | b |`) shows its cells joined by a
 * middle dot, a separator row (`|---|---|`) nothing; any other quote as it is.
 */
export function readableQuote(quote: string): string {
  const trimmed = quote.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|') || trimmed.length < 2) return quote;
  const cells = trimmed.slice(1, -1).split('|').map((cell) => cell.trim());
  if (cells.every((cell) => /^:?-{3,}:?$/.test(cell) || cell === '')) return '';
  return cells.filter((cell) => cell !== '').join(' · ');
}
