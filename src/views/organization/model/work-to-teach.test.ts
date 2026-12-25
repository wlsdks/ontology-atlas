import { expect, it } from 'vitest';

import type { OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { document, overview } from './organization-overview.fixture';
import { documentsBySlug } from './organization-lists';
import { bandOf, differKey, findingsByDocument } from './work-bands';
import { jobToOpen, workToTeach, type WorkWords } from './work-to-teach';

const ORDER = 'organization/work/order';
const PRICE = 'organization/commitments/price-list';

const said = (says: string, ...answers: string[]) => ({
  says, one: true,
  answers: answers.map((answer) => ({ answer, to: null, standing: true, retired: null, retiredOn: null, retiredBy: null, claims: [], claimIds: [] })),
});
const FACTS = ['a', 'b', 'c', 'd', 'e'].map((name) => said(`fact:${name}`, name.toUpperCase()));

const words: WorkWords = {
  title: 'Bean order',
  known: ({ slug, says }) => ({ label: slug === ORDER ? says : `${slug} ${says}`, value: `${says} stands` }),
  subject: ({ says }) => says,
  answers: () => 'Monday, Tuesday',
  list: (names) => names.join(', '),
  subjectWithAnswers: (subject, answers) => `${subject} (${answers})`,
  andMore: (subjects, count) => `${subjects} and ${count} more`,
};

function taught(partial: Partial<OrganizationOverview>, held: string[] = []) {
  const folder = overview(partial);
  const holds = folder.documents.map(({ slug }) => ({ slug, alsoIn: [] }));
  return workToTeach(bandOf({ slug: ORDER, isWork: true, holds }, findingsByDocument(folder), documentsBySlug(folder), new Set(held)), words);
}
const work = (...relations: ReturnType<typeof said>[]) => document(ORDER, 'work', { relations, openQuestions: [{ text: 'Who delivers?', ask: null }] });

it('takes every settled row, one a line under the name of the work, and ends on an empty line', () => {
  expect(taught({ documents: [work(...FACTS)] })).toEqual({
    path: ORDER, title: 'Bean order', leftOut: null,
    text: 'Bean order\nfact:a: fact:a stands\nfact:b: fact:b stands\nfact:c: fact:c stands\nfact:d: fact:d stands\nfact:e: fact:e stands\n',
  });
  expect(taught({ documents: [work()] })).toMatchObject({ text: 'Bean order', leftOut: null });
});

it('takes the answer somebody settled on first, whatever the old paper says', () => {
  const documents = [work(...FACTS)];
  const paperOutOfDate = [{ slug: ORDER, says: 'fact:e', paper: 'old words', now: ['E'], why: 'ruledOut' }] as OrganizationOverview['paperOutOfDate'];
  const { text } = taught({ documents, paperOutOfDate });
  expect(text.split('\n')).toEqual(['Bean order', 'fact:e: fact:e stands', 'fact:a: fact:a stands', 'fact:b: fact:b stands', 'fact:c: fact:c stands', 'fact:d: fact:d stands', '']);
  expect(taught({ documents, paperOutOfDate }, [differKey(ORDER, 'fact:e')]).text).toBe(text);
});

it('leaves out what the sources disagree on, and says so', () => {
  const differing = (...names: string[]) => taught({
    documents: [work(...FACTS)],
    accountsDiffer: names.map((name) => ({ slug: ORDER, says: `fact:${name}`, between: ['written-said'] })) as OrganizationOverview['accountsDiffer'],
  });
  expect(differing('a')).toMatchObject({ leftOut: 'fact:a (Monday, Tuesday)' });
  expect(differing('a').text).not.toContain('fact:a');
  expect(differing('a', 'b').leftOut).toBe('fact:a, fact:b');
  expect(differing('a', 'b', 'c', 'd', 'e')).toMatchObject({ leftOut: 'fact:a, fact:b, fact:c and 2 more', text: 'Bean order' });
});

it('takes nothing from a promise past its day, also not where its document is out of date', () => {
  const promise = document(PRICE, 'commitment', { relations: [said('due', '2026-07-15'), said('state', 'promised')] });
  const { text } = taught({
    documents: [work(said('fact:a', 'A')), promise],
    pastDue: [{ slug: PRICE, due: '2026-07-15', state: 'promised' }],
    paperOutOfDate: [{ slug: PRICE, says: 'due', paper: '2026-06-01', now: ['2026-07-15'], why: 'replaced' }] as OrganizationOverview['paperOutOfDate'],
  });
  expect(text).toBe('Bean order\nfact:a: fact:a stands\n');
});

it('opens the job of a work that was used last, else the first by name', () => {
  const jobs = [{ path: 'organization/rules/재고.md'.normalize('NFD'), title: 'Stock' }, { path: 'organization/rules/a.md', title: 'Answers' }];
  expect(jobToOpen(jobs, [])?.title).toBe('Answers');
  expect(jobToOpen(jobs, ['organization/rules/other.md', 'organization/rules/재고.md'.normalize('NFC'), 'organization/rules/a.md'])?.title).toBe('Stock');
});
