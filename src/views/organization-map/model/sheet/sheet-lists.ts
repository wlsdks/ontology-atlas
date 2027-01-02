import { daysSince } from '@/shared/lib/organization/today-stamp';
import type { AccountsDiffer, OverviewAnswer, OverviewClaim, OverviewDocument, PastDue } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { unitOf, type OrganizationMapDocument, type UnitSigns } from '@/widgets/organization-map';

/** One answer, and the newest claim behind it. */
export interface Account {
  answer: string;
  /** The document it names. */
  slug: string | null;
  claim: OverviewClaim | null;
}

export interface ListedRow {
  /** One document may differ in two places. */
  key: string;
  slug: string;
  title: string;
  accounts: readonly Account[];
}

export interface LateRow extends ListedRow {
  due: string;
  daysLate: number;
  from: string | null;
  to: string | null;
}

/** A seat, and how many units under its own do work nobody has told of yet. */
export interface UnknownRow {
  unit: string;
  seat: string;
  title: string;
  count: number;
}

export interface SheetListsModel {
  differing: readonly ListedRow[];
  /** Every differing place is a decision. */
  areAllDecisions: boolean;
  late: readonly LateRow[];
  /** Only where nothing differs and nothing is late: the folder's first week. */
  unknown: { count: number; rows: readonly UnknownRow[] };
}

type Documents = ReadonlyMap<string, OrganizationMapDocument>;
type Details = ReadonlyMap<string, OverviewDocument>;

const newest = (claims: readonly OverviewClaim[]): OverviewClaim | null =>
  claims.filter((claim) => claim.ruledOut === null).reduce<OverviewClaim | null>((best, claim) => (best === null || claim.when > best.when ? claim : best), null);

export function standingAccounts(document: OverviewDocument | undefined, says: string): Account[] {
  const answers: readonly OverviewAnswer[] = document?.relations.find((relation) => relation.says === says)?.answers ?? [];
  return answers.filter((answer) => answer.standing).map((answer) => ({ answer: answer.answer, slug: answer.to, claim: newest(answer.claims) }));
}

/** What the lists beside the sheet hold, in the order the sheet is read. O(documents + rows log rows). */
export function sheetLists({ documents, details, accountsDiffer, pastDue, signs, orderOf, today }: {
  documents: Documents;
  details: Details;
  accountsDiffer: readonly AccountsDiffer[];
  pastDue: readonly PastDue[];
  signs: ReadonlyMap<string, UnitSigns>;
  orderOf: (unit: string) => number;
  today: string;
}): SheetListsModel {
  const placeOf = (slug: string) => orderOf(unitOf(slug, documents) ?? '');
  const inReadingOrder = (a: ListedRow, b: ListedRow) => placeOf(a.slug) - placeOf(b.slug) || (a.key < b.key ? -1 : 1);
  const differing = accountsDiffer
    .filter(({ slug }) => documents.has(slug))
    .map(({ slug, says }) => ({ key: `${slug} ${says}`, slug, title: documents.get(slug)!.title, accounts: standingAccounts(details.get(slug), says) }))
    .sort(inReadingOrder);
  const late = pastDue
    .filter(({ slug }) => documents.has(slug))
    .map(({ slug, due }) => {
      const detail = details.get(slug);
      const [by, to] = [standingAccounts(detail, 'promised_by'), standingAccounts(detail, 'promised_to')];
      return {
        key: slug,
        slug,
        title: documents.get(slug)!.title,
        due,
        daysLate: daysSince(due, today),
        from: by[0]?.answer ?? null,
        to: to[0]?.answer ?? null,
        accounts: [...by.slice(0, 1), ...to.slice(0, 1)],
      };
    })
    .sort((a, b) => b.daysLate - a.daysLate || inReadingOrder(a, b));
  const isCalm = differing.length === 0 && late.length === 0;
  return {
    differing,
    areAllDecisions: differing.every((row) => documents.get(row.slug)?.type === 'decision'),
    late,
    unknown: isCalm ? unknownWork(documents, signs, orderOf) : { count: 0, rows: [] },
  };
}

/** Each unit with units under it, by how many of them nobody has told of; only those with a seat to ask. O(units · depth). */
function unknownWork(documents: Documents, signs: ReadonlyMap<string, UnitSigns>, orderOf: (unit: string) => number): SheetListsModel['unknown'] {
  const isUnknown = (slug: string) => signs.get(slug)?.isUnknown === true && documents.get(slug)?.unit?.parent != null;
  const units = [...documents.values()].filter((document) => document.type === 'unit');
  const under = new Map<string, number>();
  const hasUnits = new Set(units.map((unit) => unit.unit?.parent).filter((parent): parent is string => parent != null));
  for (const unit of units) {
    if (!isUnknown(unit.slug)) continue;
    const seen = new Set<string>();
    for (let at: string | null = unit.slug; at !== null && !seen.has(at); at = documents.get(at)?.unit?.parent ?? null) {
      seen.add(at);
      under.set(at, (under.get(at) ?? 0) + 1);
    }
  }
  const seatOf = new Map<string, string>();
  for (const document of documents.values()) if (document.type === 'role' && document.home !== null && !seatOf.has(document.home)) seatOf.set(document.home, document.slug);
  const rows = units
    .filter((unit) => unit.unit?.parent != null && hasUnits.has(unit.slug) && under.has(unit.slug) && seatOf.has(unit.slug))
    .map((unit) => ({ unit: unit.slug, seat: seatOf.get(unit.slug)!, title: documents.get(seatOf.get(unit.slug)!)!.title, count: under.get(unit.slug)! }))
    .sort((a, b) => b.count - a.count || orderOf(a.unit) - orderOf(b.unit));
  return { count: units.filter((unit) => isUnknown(unit.slug)).length, rows };
}

const HALF_ROW = 0.5;

/**
 * The height of each list: the free room by how many rows it has. Every list but the last ends in the
 * middle of a row, so one that goes on is seen to go on; a list with room for all its rows takes no more.
 */
export function listHeights(free: number, rowCounts: readonly number[], rowPx: number, endPx: number): number[] {
  const all = rowCounts.reduce((sum, count) => sum + count, 0);
  let left = free;
  return rowCounts.map((count, at) => {
    const whole = count * rowPx + endPx;
    const share = at === rowCounts.length - 1 ? left : Math.min(whole, Math.max(0, (Math.round((free * count) / all / rowPx - HALF_ROW) + HALF_ROW) * rowPx));
    left -= share;
    return Math.max(0, share);
  });
}
