import { expect, it } from 'vitest';

import type { RecheckConcept } from '@/entities/library-round';
import type { RecheckRow } from '../../model/recheck';
import type { RowChanges } from '../../model/recheck-changes';
import type { Question } from '../../model/review-queue';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { ReviewQueue } from '../../model/use-review-queue';
import { waitsForAgent } from './asks-now';

const row = (docSlug: string, more: Partial<RecheckRow> = {}) => ({ docSlug, reason: 'stale', path: 'src/pay.ts', ...more }) as RecheckRow;
const question = (docSlug: string, outcome?: RecheckConcept['outcome'], more: { isTakenBack?: boolean; edits?: RecheckConcept['edits'] } = {}): Question => ({
  key: docSlug,
  row: row(docSlug),
  reading: outcome === undefined ? null : { runId: 'r', readAt: '', isTakenBack: more.isTakenBack ?? false, concept: { slug: docSlug, path: `${docSlug}.md`, outcome, files: [], edits: more.edits } },
});
const unchecked = [{ passage: 'a', replacement: 'b', check: 'unchecked' as const }];

const waiting = (listed: Question[], board: Partial<RecheckBoard> = {}) => waitsForAgent({ listed } as unknown as ReviewQueue, { uncommitted: new Set(), aside: null, changesOf: () => null, ...board } as unknown as RecheckBoard).map(({ key }) => key);

it('hands over what no agent has settled', () => {
  expect(waiting([
    question('new'),
    question('wrong', 'outdated'),
    question('unsure', 'left'),
    question('taken-back', 'accurate', { isTakenBack: true }),
    question('right-elsewhere', 'accurate'),
    question('not-read-twice', 'outdated', { edits: unchecked }),
  ])).toEqual(['new', 'right-elsewhere', 'not-read-twice']);
});

it('leaves out what an agent could not be shown or whose answer would not count yet', () => {
  const listed = [question('pay'), question('ship'), question('fee')];
  expect(waiting(listed, { uncommitted: new Set(['pay']) })).toEqual(['ship', 'fee']);
  expect(waiting(listed, { aside: { branch: 'atlas/recheck', answered: ['ship.md'], reworded: ['ship.md'], dropped: [] } })).toEqual(['pay', 'fee']);
  const changesOf = (each: RecheckRow) => ({ areFilesRead: true, comparedFrom: each.docSlug === 'fee' ? null : 'c1' }) as RowChanges;
  expect(waiting(listed, { changesOf })).toEqual(['pay', 'ship']);
});
