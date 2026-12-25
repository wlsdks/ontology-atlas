import { describe, expect, it } from 'vitest';

import type { OrganizationOverview, OverviewAnswer, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { arrangeBands, withNewBands } from './held-bands';
import { documentsBySlug } from './organization-lists';
import { claim, document, overview } from './organization-overview.fixture';
import { bandOf, differKey, findingsByDocument, knownKey } from './work-bands';

const ORDER = 'organization/work/order';
const GROUP = 'organization/work/group';
const LEAFLET = 'organization/commitments/leaflet';
const RIVAL = 'organization/goals/rival';

const answer = (words: string, partial: Partial<OverviewAnswer> = {}): OverviewAnswer => ({ answer: words, to: null, standing: true, retired: null, claims: [claim()], ...partial }) as OverviewAnswer;
const relation = (says: string, ...answers: OverviewAnswer[]) => ({ says, one: true, answers }) as OverviewDocument['relations'][number];
const only = (slug: string) => ({ slug, alsoIn: [] });

const DOCUMENTS = [
  document(ORDER, 'work', {
    relations: [relation('takes', answer('an hour')), relation('fact:order day', answer('Monday'), answer('Tuesday')), relation('fact:arrival', answer('Friday'))],
    openQuestions: [{ text: 'Who is the supplier?', ask: null }],
  }),
  document(GROUP, 'work', { relations: [relation('fact:notice', answer('a day before'))] }),
  document(LEAFLET, 'commitment', { relations: [relation('due', answer('2026-07-31')), relation('state', answer('promised'))] }),
  document(RIVAL, 'goal', { openQuestions: [{ text: 'Since when?', ask: null }] }),
];
const FOLDER = overview({
  documents: DOCUMENTS,
  accountsDiffer: [{ slug: ORDER, says: 'fact:order day', between: ['written-said'] }],
  pastDue: [{ slug: LEAFLET, due: '2026-07-31', state: 'promised' }],
  notKnown: [{ slug: ORDER, missing: 'done_by', lastAnswerEnded: [] }],
  workBands: [{ work: ORDER, holds: [only(ORDER)], jobs: [] }, { work: GROUP, holds: [only(GROUP)], jobs: [] }],
  unattached: [LEAFLET, RIVAL],
});
const arrange = (folder: OrganizationOverview) => arrangeBands(folder, documentsBySlug(folder));
const orderBand = (folder: OrganizationOverview, held: ReadonlySet<string>) =>
  bandOf({ slug: ORDER, isWork: true, holds: [only(ORDER)] }, findingsByDocument(folder), documentsBySlug(folder), held);

/** The folder once somebody settled the order day: the crate then puts the other work first. */
const RULED: OrganizationOverview = {
  ...FOLDER,
  accountsDiffer: [],
  paperOutOfDate: [{ slug: ORDER, says: 'fact:order day', paper: 'Tuesday', now: ['Monday'], why: 'ruledOut' }],
  workBands: [...FOLDER.workBands].reverse(),
  documents: DOCUMENTS.map((each) => (each.slug === ORDER
    ? { ...each, relations: each.relations.map((said) => (said.says === 'fact:order day' ? relation(said.says, answer('Monday'), answer('Tuesday', { standing: false, retired: 'ruledOut' })) : said)) }
    : each)),
};

describe('the order of the bands', () => {
  it('draws the first disagreement of the first work, and gives a band only to a loose document with a finding', () => {
    const held = arrange(FOLDER);
    expect(held.works).toEqual([ORDER, GROUP]);
    expect(held.unattached).toEqual([LEAFLET]);
    expect(held.compared).toBe(differKey(ORDER, 'fact:order day'));
    expect(held.folds).toBe(false);
  });

  it('holds while a ruling changes what the folder says, and the settled place keeps its row', () => {
    const held = arrange(FOLDER);
    expect(withNewBands(held, RULED, documentsBySlug(RULED))).toBe(held);
    expect(orderBand(FOLDER, held.findings).differs.map((row) => row.key)).toEqual([differKey(ORDER, 'fact:order day')]);
    expect(orderBand(RULED, held.findings).differs.map((row) => row.key)).toEqual([knownKey(ORDER, 'fact:order day')]);
  });

  it('says a settled answer once, with what the document still has, and first among the known on the next arrival', () => {
    const row = { kind: 'known', key: knownKey(ORDER, 'fact:order day'), slug: ORDER, says: 'fact:order day', onPaper: ['Tuesday'] };
    const stayed = orderBand(RULED, arrange(FOLDER).findings);
    expect([stayed.differs, stayed.paper]).toEqual([[row], []]);
    const returned = orderBand(RULED, arrange(RULED).findings);
    expect([returned.differs, returned.paper]).toEqual([[], [row]]);
    // It is none of the rows the limit of four counts.
    expect(returned.known.map(({ says }) => says)).toEqual(['fact:arrival', 'takes']);
  });

  it('adds what is new at the end of its part, and takes the order again after a reading', () => {
    const first = 'organization/work/closing';
    const grown = { ...FOLDER, documents: [...DOCUMENTS, document(first, 'work')], workBands: [{ work: first, holds: [only(first)], jobs: [] }, ...FOLDER.workBands] };
    const held = arrange(FOLDER);
    expect(withNewBands(held, grown, documentsBySlug(grown)).works).toEqual([ORDER, GROUP, first]);
    const read = arrangeBands(grown, documentsBySlug(grown), held);
    expect(read.works).toEqual([first, ORDER, GROUP]);
    expect([...read.fresh]).toEqual([first]);
    // The comparison and the band in front of the person stay open.
    expect([read.compared, read.first]).toEqual([held.compared, ORDER]);
  });

  it('folds more than six bands into lines', () => {
    const works = Array.from({ length: 7 }, (_, at) => document(`organization/work/w${at}`, 'work'));
    const folder = (count: number) => overview({ documents: works.slice(0, count), workBands: works.slice(0, count).map(({ slug }) => ({ work: slug, holds: [only(slug)], jobs: [] })) });
    expect(arrange(folder(6)).folds).toBe(false);
    expect(arrange(folder(7)).folds).toBe(true);
  });
});

describe('the rows of a band', () => {
  it('says facts before how long a work takes, and questions before blanks', () => {
    const band = orderBand(FOLDER, arrange(FOLDER).findings);
    expect(band.known.map(({ says }) => says)).toEqual(['fact:arrival', 'takes']);
    expect(band.questions.map(({ kind }) => kind)).toEqual(['question', 'missing']);
  });
});
