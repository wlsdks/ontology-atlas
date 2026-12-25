import { standingAnswers } from '@/widgets/organization-claim';
import type {
  OrganizationOverview,
  OrganizationType,
  OverviewDocument,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { selectionGroups, type ListRow } from './organization-lists';

/** The most known rows a band shows at first, and a job started from it begins with. */
export const KNOWN_SHOWN = 4;

const SEP = '\u0000';

/** A document of a band; `alsoIn` names the other works it is linked with. */
type HeldDocument = OrganizationOverview['workBands'][number]['holds'][number];

type RowOf<Kind extends ListRow['kind']> = Extract<ListRow, { kind: Kind }>;

/**
 * A relation that stands with one answer, or with several that belong together, and the document it is
 * of. `onPaper` is what the document still says instead, where it is out of date.
 */
export interface KnownRow {
  kind: 'known';
  key: string;
  slug: string;
  says: string;
  onPaper: readonly string[];
}

/** A place where answers differ, or where they did until somebody settled it: it stays where it stood. */
export type DifferRow = RowOf<'differ'> | KnownRow;
/** A promise past its day, or the outcome recorded for it since. */
type PastDueRow = RowOf<'pastDue'> | KnownRow;
export type QuestionRow = RowOf<'question'> | RowOf<'missing'>;
type FindingRow = RowOf<'secondhand'> | RowOf<'pastDue'> | QuestionRow;

/** One band as it is drawn: a work, or a document with a finding that belongs to none. */
export interface Band {
  slug: string;
  isWork: boolean;
  differs: DifferRow[];
  pastDue: PastDueRow[];
  /** What is known where the document still says otherwise: before the rest, and none of its four. */
  paper: KnownRow[];
  secondhand: RowOf<'secondhand'>[];
  known: KnownRow[];
  questions: QuestionRow[];
  /** The other works a document of this band is linked with, by its slug. */
  alsoIn: ReadonlyMap<string, readonly string[]>;
}

/** The findings of a folder by document, so a band reads only its own. */
export interface FindingsByDocument {
  differ: ReadonlyMap<string, ReadonlySet<string>>;
  pastDue: ReadonlyMap<string, RowOf<'pastDue'>>;
  /** By relation, what the document still says. */
  paper: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
  secondhand: ReadonlyMap<string, RowOf<'secondhand'>[]>;
  /** Open questions first, then what nobody has said. */
  questions: ReadonlyMap<string, QuestionRow[]>;
}

export const differKey = (slug: string, says: string) => `differ${SEP}${slug}${SEP}${says}`;
export const knownKey = (slug: string, says: string) => `known${SEP}${slug}${SEP}${says}`;

export function findingsByDocument(overview: OrganizationOverview): FindingsByDocument {
  const rowsOf = <Row extends FindingRow>(selection: 'secondhand' | 'pastDue' | 'notKnown', kinds: readonly Row['kind'][]) => {
    const bySlug = new Map<string, Row[]>();
    for (const kind of kinds) {
      for (const group of selectionGroups(overview, selection)) {
        for (const row of group.rows) {
          if (row.kind !== kind) continue;
          const own = row as Row;
          const rows = bySlug.get(own.slug);
          if (rows) rows.push(own);
          else bySlug.set(own.slug, [own]);
        }
      }
    }
    return bySlug;
  };
  const differ = new Map<string, Set<string>>();
  for (const { slug, says } of overview.accountsDiffer) differ.set(slug, (differ.get(slug) ?? new Set()).add(says));
  const paper = new Map<string, Map<string, string[]>>();
  for (const { slug, says, paper: words } of overview.paperOutOfDate) {
    const ofDocument = paper.get(slug) ?? new Map<string, string[]>();
    paper.set(slug, ofDocument.set(says, [...new Set([...(ofDocument.get(says) ?? []), words])]));
  }
  return {
    differ,
    pastDue: new Map([...rowsOf<RowOf<'pastDue'>>('pastDue', ['pastDue'])].map(([slug, [row]]) => [slug, row])),
    paper,
    secondhand: rowsOf<RowOf<'secondhand'>>('secondhand', ['secondhand']),
    questions: rowsOf<QuestionRow>('notKnown', ['question', 'missing']),
  };
}

/** What a band says of a work of its own accord, in this order; every fact comes before them. */
const WORK_KNOWN = ['takes', 'steps', 'uses'];

const hasStood = (document: OverviewDocument | undefined, says: string) => standingAnswers(document, says).length > 0;

function knownOfWork(document: OverviewDocument, isSaid: (says: string) => boolean): string[] {
  const facts = document.relations.map(({ says }) => says).filter((says) => says.startsWith('fact:'));
  return [...facts, ...WORK_KNOWN].filter((says) => {
    const standing = standingAnswers(document, says).length;
    return !isSaid(says) && (says === 'uses' ? standing > 0 : standing === 1);
  });
}

/** What was decided, or when the decision applies; nothing when that is the very thing people disagree on. */
function knownOfDecision(document: OverviewDocument, isSaid: (says: string) => boolean): string[] {
  const says = hasStood(document, 'outcome') ? 'outcome' : 'threshold';
  return !isSaid(says) && standingAnswers(document, says).length === 1 ? [says] : [];
}

/**
 * One band's rows. `held` is every place that was a finding since the person arrived: one that has
 * been settled meanwhile keeps its place as the answer that stands, so nothing moves under the hand
 * and Undo finds it where it was.
 */
export function bandOf(
  { slug, isWork, holds }: { slug: string; isWork: boolean; holds: readonly HeldDocument[] },
  findings: FindingsByDocument,
  documents: ReadonlyMap<string, OverviewDocument>,
  held: ReadonlySet<string>,
): Band {
  const band: Band = {
    slug, isWork, differs: [], pastDue: [], paper: [], secondhand: [], known: [], questions: [],
    alsoIn: new Map(holds.filter(({ alsoIn }) => alsoIn.length > 0).map((document) => [document.slug, document.alsoIn])),
  };
  const missing: QuestionRow[] = [];
  for (const { slug: of } of holds) {
    const document = documents.get(of);
    if (!document) continue;
    const differ = findings.differ.get(of);
    const paper = findings.paper.get(of);
    const known = (says: string): KnownRow => ({ kind: 'known', key: knownKey(of, says), slug: of, says, onPaper: paper?.get(says) ?? [] });
    /** The relations another row of the band already says. */
    const said = new Set(differ);
    for (const { says } of document.relations) {
      if (differ?.has(says)) band.differs.push({ kind: 'differ', key: differKey(of, says), slug: of, says });
      else if (held.has(differKey(of, says)) && hasStood(document, says)) {
        said.add(says);
        band.differs.push(known(says));
      }
    }
    const due = findings.pastDue.get(of);
    if (due) band.pastDue.push(due);
    else if (held.has(`pastDue${SEP}${of}`) && standingAnswers(document, 'state').some(({ answer }) => answer === 'done' || answer === 'dropped')) {
      said.add('state');
      band.pastDue.push(known('state'));
    }
    for (const says of paper?.keys() ?? []) {
      if (said.has(says)) continue;
      said.add(says);
      band.paper.push(known(says));
    }
    band.secondhand.push(...(findings.secondhand.get(of) ?? []));
    if (isWork) {
      const isSaid = (says: string) => said.has(says);
      const rest = of === slug ? knownOfWork(document, isSaid) : document.type === 'decision' ? knownOfDecision(document, isSaid) : [];
      band.known.push(...rest.map(known));
    }
    for (const row of findings.questions.get(of) ?? []) (row.kind === 'question' ? band.questions : missing).push(row);
  }
  band.questions.push(...missing);
  return band;
}

/** Whether a document outside every work gets a band of its own: a question or a blank alone does not make one. */
export function standsAlone(band: Band): boolean {
  return band.differs.length + band.pastDue.length + band.paper.length + band.secondhand.length > 0;
}

/** Whose a document is, by its type: the relation that says who does, decides, promised, owns or wants it. */
export const WHOSE: Readonly<Record<OrganizationType, string>> = {
  work: 'done_by', decision: 'decided_by', commitment: 'promised_by', role: 'in', system: 'owned_by', goal: 'wanted_by', unit: 'part_of',
};
