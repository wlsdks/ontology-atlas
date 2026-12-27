import { expect, it } from 'vitest';

import type { HandAsk, HandAtWork, HandRecord, PickRow } from '../contract';
import { foldHandState, type HandState } from './fold-hand-state';

const NOTES = { id: 'com.apple.Notes', name: 'Notes' };
const MAIL = { id: 'com.apple.mail', name: 'Mail' };
const EMPTY: HandState = { isOffered: true, isListAddedTo: true, trouble: null, picks: [], asks: [], atWork: [], records: [] };
const pick = (app: typeof NOTES, permission: PickRow['permission'] = 'allowed'): PickRow => ({ ...app, permission, last: null });
const ask = { id: 'a1', app: MAIL } as HandAsk;
const work = (conversation: string, app: typeof NOTES, waits: HandAtWork['waits'] = 'nothing') => ({ conversation, app, waits }) as HandAtWork;

it('puts what is told in the place of what was told of the same thing, and takes away what is gone', () => {
  const told = [
    { kind: 'picked', row: pick(NOTES, 'off') }, { kind: 'picked', row: pick(MAIL) }, { kind: 'picked', row: pick(NOTES) },
    { kind: 'asks', ask },
    { kind: 'works', atWork: work('c1', NOTES) }, { kind: 'works', atWork: work('c2', NOTES) }, { kind: 'works', atWork: work('c1', NOTES, 'front') },
    { kind: 'recorded', record: { id: 'r1' } as HandRecord },
    { kind: 'troubled', trouble: 'picks-not-readable' },
  ] as const;
  const full = told.reduce<HandState>(foldHandState, EMPTY);
  expect(full).toEqual({
    isOffered: true, isListAddedTo: true, picks: [pick(NOTES), pick(MAIL)], asks: [ask], atWork: [work('c1', NOTES, 'front'), work('c2', NOTES)], records: [{ id: 'r1' }], trouble: 'picks-not-readable',
  });
  const gone = [
    { kind: 'unpicked', app: NOTES.id }, { kind: 'answered', ask: 'a1' }, { kind: 'left', conversation: 'c1', app: NOTES.id }, { kind: 'forgotten', record: 'r1' }, { kind: 'troubled', trouble: null },
  ] as const;
  expect(gone.reduce<HandState>(foldHandState, full)).toEqual({ ...EMPTY, picks: [pick(MAIL)], atWork: [work('c2', NOTES)], trouble: null });
});
