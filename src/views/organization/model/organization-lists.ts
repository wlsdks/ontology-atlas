import type {
  OrganizationOverview,
  OrganizationProblem,
  OrganizationType,
  OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** Two ways of knowing whose standing answers differ somewhere, as the crate names them in `between`. */
export type AccountPair = 'written-said' | 'said-seen' | 'written-seen' | 'said-said' | 'written-written' | 'seen-seen';

/** The menu's order: what differs across two ways of knowing, then within one. Ties on arrival go to the first. */
export const ACCOUNT_PAIRS: readonly AccountPair[] = ['written-said', 'said-seen', 'written-seen', 'said-said', 'written-written', 'seen-seen'];

export type OrganizationFigure = 'paper' | 'secondhand' | 'notKnown' | 'pastDue';

/**
 * What the list view shows: the folder by its work, or records: every place answers differ, those
 * of one pair, a figure, every document, or the claims set aside.
 */
export type Selection = 'work' | 'differ' | AccountPair | OrganizationFigure | 'everything' | 'problems';

export const ORGANIZATION_TYPES: readonly OrganizationType[] = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'];

export interface OrganizationCounts {
  /** Every place answers differ; one may count in several pairs. */
  differ: number;
  pairs: Record<AccountPair, number>;
  paper: number;
  secondhand: number;
  /** Relations nobody has answered and every open question. */
  notKnown: number;
  pastDue: number;
}

export function isAccountPair(value: string): value is AccountPair {
  return (ACCOUNT_PAIRS as readonly string[]).includes(value);
}

/** How many open questions the documents hold, in one pass. */
function openQuestionCount(documents: readonly OverviewDocument[]): number {
  let count = 0;
  for (const document of documents) count += document.openQuestions.length;
  return count;
}

export function organizationCounts(overview: OrganizationOverview): OrganizationCounts {
  const pairs = Object.fromEntries(ACCOUNT_PAIRS.map((pair) => [pair, 0])) as Record<AccountPair, number>;
  for (const row of overview.accountsDiffer) {
    for (const pair of new Set(row.between)) if (isAccountPair(pair)) pairs[pair] += 1;
  }
  return {
    differ: overview.accountsDiffer.length,
    pairs,
    paper: overview.paperOutOfDate.length,
    secondhand: overview.secondhand.length,
    notKnown: overview.notKnown.length + openQuestionCount(overview.documents),
    pastDue: overview.pastDue.length,
  };
}

/** The folder by its work; without one, the pair with the most places, else the first figure with rows in this order, else every document. */
export function arrivalSelection(counts: OrganizationCounts, hasWork: boolean): Selection {
  if (hasWork) return 'work';
  let best: AccountPair | null = null;
  for (const pair of ACCOUNT_PAIRS) if (counts.pairs[pair] > 0 && (best === null || counts.pairs[pair] > counts.pairs[best])) best = pair;
  if (best) return best;
  for (const figure of ['paper', 'pastDue', 'notKnown', 'secondhand'] as const) if (counts[figure] > 0) return figure;
  return 'everything';
}

export function selectionCount(counts: OrganizationCounts, selection: Exclude<Selection, 'work'>, documents: number, problems: number): number {
  if (selection === 'everything') return documents;
  if (selection === 'problems') return problems;
  return isAccountPair(selection) ? counts.pairs[selection] : counts[selection];
}

/** The pairs the menu over the list offers: each that has places, and the one chosen; none when there is nothing to choose between. */
export function offeredPairs(counts: OrganizationCounts, selection: Selection): readonly AccountPair[] {
  const offered = ACCOUNT_PAIRS.filter((pair) => counts.pairs[pair] > 0 || pair === selection);
  return offered.length > 1 ? offered : [];
}

export type ListRow =
  | { kind: 'differ'; key: string; slug: string; says: string }
  | { kind: 'paper'; key: string; slug: string; says: string; paper: string; now: string[] }
  | { kind: 'secondhand'; key: string; slug: string; says: string; about: string; saidBy: string[] }
  | { kind: 'question'; key: string; slug: string; text: string; ask: string | null }
  | { kind: 'missing'; key: string; slug: string; says: string; lastAnswerEnded: string[] }
  | { kind: 'pastDue'; key: string; slug: string; due: string }
  | { kind: 'document'; key: string; slug: string }
  | { kind: 'problem'; key: string; slug: string | null; problem: OrganizationProblem };

/** A group's heading: a document, the role to ask (or nobody named), a type, or none. */
export type GroupHeading =
  | { kind: 'document'; slug: string }
  | { kind: 'ask'; slug: string | null }
  | { kind: 'type'; type: OrganizationType }
  | null;

export interface ListGroup {
  key: string;
  heading: GroupHeading;
  rows: ListRow[];
}

const SEP = '\u0000';

/** Every key names its row's kind and content, so two different rows never share one. */
export const documentKey = (slug: string) => `document${SEP}${slug}`;

/** The slug a problem's place names: `<slug>` or `<slug> claim <n>`. */
export function problemSlug(where: string): string {
  return where.replace(/ claim \d+$/, '');
}

function groupedBy(rows: readonly ListRow[], headingOf: (row: ListRow) => GroupHeading, last?: (heading: GroupHeading) => boolean): ListGroup[] {
  const groups = new Map<string, ListGroup>();
  for (const row of rows) {
    const heading = headingOf(row);
    const key = heading === null ? '' : heading.kind === 'type' ? `type${SEP}${heading.type}` : `${heading.kind}${SEP}${heading.slug ?? ''}`;
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, heading, rows: [row] });
  }
  const ordered = [...groups.values()];
  return last ? [...ordered.filter((group) => !last(group.heading)), ...ordered.filter((group) => last(group.heading))] : ordered;
}

/** The Not known yet rows: each relation nobody has answered, then each open question, in document order. */
export function notKnownRows(overview: OrganizationOverview): ListRow[] {
  const missingBySlug = new Map<string, ListRow[]>();
  for (const row of overview.notKnown) {
    const rows = missingBySlug.get(row.slug) ?? [];
    rows.push({ kind: 'missing', key: `missing${SEP}${row.slug}${SEP}${row.missing}`, slug: row.slug, says: row.missing, lastAnswerEnded: row.lastAnswerEnded });
    missingBySlug.set(row.slug, rows);
  }
  const rows: ListRow[] = [];
  for (const document of overview.documents) {
    rows.push(...(missingBySlug.get(document.slug) ?? []));
    missingBySlug.delete(document.slug);
    document.openQuestions.forEach((question, index) => {
      rows.push({ kind: 'question', key: `question${SEP}${document.slug}${SEP}${index}${SEP}${question.text}`, slug: document.slug, text: question.text, ask: question.ask });
    });
  }
  for (const rest of missingBySlug.values()) rows.push(...rest);
  return rows;
}

/** One selection's rows, grouped as the list draws them; one pass over the rows it names. */
export function selectionGroups(overview: OrganizationOverview, selection: Selection): ListGroup[] {
  const byDocument = (row: ListRow): GroupHeading => ({ kind: 'document', slug: row.slug ?? '' });
  if (selection === 'differ' || isAccountPair(selection)) {
    const rows: ListRow[] = overview.accountsDiffer
      .filter((row) => selection === 'differ' || row.between.includes(selection))
      .map((row) => ({ kind: 'differ', key: `differ${SEP}${row.slug}${SEP}${row.says}`, slug: row.slug, says: row.says }));
    return groupedBy(rows, byDocument);
  }
  switch (selection) {
    case 'paper':
      return groupedBy(
        overview.paperOutOfDate.map((row, index) => ({
          kind: 'paper', key: `paper${SEP}${row.slug}${SEP}${row.says}${SEP}${row.paper}${SEP}${index}`, slug: row.slug, says: row.says, paper: row.paper, now: row.now,
        })),
        byDocument,
      );
    case 'secondhand':
      return groupedBy(
        overview.secondhand.map((row) => ({
          kind: 'secondhand', key: `secondhand${SEP}${row.slug}${SEP}${row.says}${SEP}${row.about}`, slug: row.slug, says: row.says, about: row.about, saidBy: row.saidBy,
        })),
        (row) => ({ kind: 'ask', slug: row.kind === 'secondhand' ? row.about : null }),
      );
    case 'notKnown':
      return groupedBy(
        notKnownRows(overview),
        (row) => ({ kind: 'ask', slug: row.kind === 'question' ? row.ask : null }),
        (heading) => heading?.kind === 'ask' && heading.slug === null,
      );
    case 'pastDue':
      return groupedBy(overview.pastDue.map((row) => ({ kind: 'pastDue', key: `pastDue${SEP}${row.slug}`, slug: row.slug, due: row.due })), () => null);
    case 'problems':
      return groupedBy(
        overview.problems.map((problem, index) => ({ kind: 'problem', key: `problem${SEP}${index}${SEP}${problem.where}${SEP}${problem.code}`, slug: problemSlug(problem.where), problem })),
        () => null,
      );
    case 'everything':
    default: {
      const byType = new Map<OrganizationType, ListRow[]>();
      for (const document of overview.documents) {
        const rows = byType.get(document.type) ?? [];
        rows.push({ kind: 'document', key: documentKey(document.slug), slug: document.slug });
        byType.set(document.type, rows);
      }
      return ORGANIZATION_TYPES.filter((type) => byType.has(type)).map((type) => ({ key: `type${SEP}${type}`, heading: { kind: 'type', type }, rows: byType.get(type)! }));
    }
  }
}

/** The relation a row is about, which the detail scrolls to and marks. */
export function rowRelation(row: ListRow): string | null {
  switch (row.kind) {
    case 'differ':
    case 'paper':
    case 'secondhand':
    case 'missing':
      return row.says;
    case 'pastDue':
      return 'due';
    default:
      return null;
  }
}

export function documentsBySlug(overview: OrganizationOverview): Map<string, OverviewDocument> {
  return new Map(overview.documents.map((document) => [document.slug, document]));
}
