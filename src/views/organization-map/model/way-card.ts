import type { Basis, OrganizationWayHop, OrganizationWays } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * The way card's model (`docs/specs/2026-12-05-organization-map-questions.md`, "The way"): one row
 * per way, every row the same columns (a document, a hop, a document, ...), so equal steps sit
 * under each other. The best way is written out; every other row leaves blank the documents it
 * shares from the start with a row above, and starts where it parts, so a shared beginning is read
 * once.
 */

export interface WayCardRow {
  /** Every document of the way, in order. */
  documents: string[];
  hops: OrganizationWayHop[];
  /**
   * The index of the last document this row shares from the start with a row above it: columns
   * before it are blank and it shows the branch mark. -1 for the first row, which shows them all.
   */
  partsAt: number;
  /**
   * Blank document columns this row passes a branch through: a later row parts at that column from
   * a row above this one, so the branch's line runs down through here.
   */
  rails: number[];
  /** A later row hangs from the same document: this row's branch mark runs on down to it. */
  branchContinues: boolean;
}

export type WayCard =
  | {
      kind: 'ways';
      rows: WayCardRow[];
      /** Hops per way: every way is a shortest one, so all are equal. */
      hops: number;
      /** The weakest basis on the best way. */
      weakest: Basis | null;
      /** More ways exist than the rows show. */
      more: boolean;
      /** How many distinct hops across the rows have accounts that differ. */
      differs: number;
    }
  | { kind: 'none'; beyond: boolean; nearest: [string, string] | null };

/** The documents of a way, in order. */
export function wayDocuments(hops: readonly OrganizationWayHop[]): string[] {
  return hops.length === 0 ? [] : [hops[0].from, ...hops.map((hop) => hop.to)];
}

function sharedFromStart(a: readonly string[], b: readonly string[]): number {
  let shared = 0;
  while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared += 1;
  return shared;
}

/** The card for an answer. O(ways² · hops). */
export function wayCardOf(answer: OrganizationWays): WayCard {
  if (answer.ways.length === 0) return { kind: 'none', beyond: answer.none?.beyond ?? false, nearest: answer.none?.nearest ?? null };
  const rows: WayCardRow[] = [];
  for (const way of answer.ways) {
    const documents = wayDocuments(way.hops);
    let shared = 0;
    for (const above of rows) shared = Math.max(shared, sharedFromStart(above.documents, documents));
    const partsAt = rows.length === 0 ? -1 : Math.max(0, shared - 1);
    // The branch hangs from the latest row above that shows something in that column: the shared
    // document itself, or a sibling's branch mark. Rows below it are blank there.
    let source = -1;
    rows.forEach((above, index) => {
      if (above.partsAt <= partsAt && sharedFromStart(above.documents, documents) === shared) source = index;
    });
    // The branch runs down from the source row through the rows between, where that column is blank;
    // a branch mark already in that column, the source's or a sibling's, runs on down to this one.
    for (let between = Math.max(0, source); between < rows.length; between += 1) {
      const row = rows[between];
      if (row.partsAt === partsAt) row.branchContinues = true;
      else if (between > source && row.partsAt > partsAt) row.rails.push(partsAt);
    }
    rows.push({ documents, hops: way.hops, partsAt, rails: [], branchContinues: false });
  }
  const differing = new Set<string>();
  for (const way of answer.ways) for (const hop of way.hops) if (hop.differs) differing.add(hopKey(hop));
  return {
    kind: 'ways',
    rows,
    hops: answer.ways[0].hops.length,
    weakest: answer.ways[0].weakest,
    more: answer.more,
    differs: differing.size,
  };
}

/** A hop's link, the same whichever way the hop runs: `from`, `says`, `to` of the link itself. */
export function hopKey(hop: OrganizationWayHop): string {
  const [from, to] = hop.forward ? [hop.from, hop.to] : [hop.to, hop.from];
  return `${from}\u0000${hop.says}\u0000${to}`;
}

/** Every document on any way. */
export function wayDocumentSet(answer: OrganizationWays): Set<string> {
  const documents = new Set<string>();
  for (const way of answer.ways) for (const slug of wayDocuments(way.hops)) documents.add(slug);
  return documents;
}
