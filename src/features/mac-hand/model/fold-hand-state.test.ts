import { expect, it } from 'vitest';

import type { HandAsk, HandAtWork, HandRecord, PickRow } from '../contract';
import { foldHandState, lastStepBeforeOff, type HandState } from './fold-hand-state';

const NOTES = { id: 'com.apple.Notes', name: 'Notes' };
const MAIL = { id: 'com.apple.mail', name: 'Mail' };
const EMPTY: HandState = { isOffered: true, switch: { isOn: true, isKept: true, stopped: null }, control: { isShown: true, hasKeys: false }, isListAddedTo: true, trouble: null, permission: 'unknown', everyApp: { isAllowed: false, isKept: true }, picks: [], asks: [], atWork: [], records: [] };
const pick = (app: typeof NOTES, permission: PickRow['permission'] = 'allowed'): PickRow => ({ ...app, permission, last: null, needsOwnYes: false });
const ask = { id: 'a1', app: MAIL } as HandAsk;
const work = (conversation: string, app: typeof NOTES, waits: HandAtWork['waits'] = 'nothing') => ({ conversation, app, waits }) as HandAtWork;

it('puts what is told in the place of what was told of the same thing, and takes away what is gone', () => {
  const told = [
    { kind: 'picked', row: pick(NOTES, 'off') }, { kind: 'picked', row: pick(MAIL) }, { kind: 'picked', row: pick(NOTES) },
    { kind: 'asks', ask },
    { kind: 'works', atWork: work('c1', NOTES) }, { kind: 'works', atWork: work('c2', NOTES) }, { kind: 'works', atWork: work('c1', NOTES, 'front') },
    { kind: 'recorded', record: { id: 'r1' } as HandRecord },
    { kind: 'troubled', trouble: 'picks-not-readable' },
    { kind: 'control-set', control: { isShown: false, hasKeys: true } },
    { kind: 'macos-says', permission: 'allowed' },
    { kind: 'every-app-set', everyApp: { isAllowed: true, isKept: true } },
  ] as const;
  const full = told.reduce<HandState>(foldHandState, EMPTY);
  expect(full).toEqual({
    isOffered: true, switch: { isOn: true, isKept: true, stopped: null }, control: { isShown: false, hasKeys: true }, isListAddedTo: true, permission: 'allowed', everyApp: { isAllowed: true, isKept: true }, picks: [pick(NOTES), pick(MAIL)], asks: [ask], atWork: [work('c1', NOTES, 'front'), work('c2', NOTES)], records: [{ id: 'r1' }], trouble: 'picks-not-readable',
  });
  const gone = [
    { kind: 'unpicked', app: NOTES.id }, { kind: 'answered', ask: 'a1' }, { kind: 'left', conversation: 'c1', app: NOTES.id }, { kind: 'forgotten', record: 'r1' }, { kind: 'troubled', trouble: null }, { kind: 'every-app-set', everyApp: { isAllowed: false, isKept: true } },
  ] as const;
  expect(gone.reduce<HandState>(foldHandState, full)).toEqual({ ...EMPTY, permission: 'allowed', control: full.control, picks: [pick(MAIL)], atWork: [work('c2', NOTES)], trouble: null });
});

it('names the last step before the hand was turned off, from the work and then from its newest record', () => {
  const step = (n: number, part: string) => ({ n, act: 'press', part, text: null, became: 'changed', what: null }) as const;
  const off = foldHandState(EMPTY, { kind: 'switched', switch: { isOn: false, isKept: true, stopped: { conversation: 'c1', app: MAIL } } });
  expect(lastStepBeforeOff(off)).toBeNull();
  const recorded = { ...off, records: [{ ...work('c1', MAIL), steps: [step(1, 'Old')] }, { ...work('c1', MAIL), steps: [step(1, 'To'), step(2, 'Send')] }, { ...work('c2', MAIL), steps: [step(1, 'Other')] }] as unknown as HandRecord[] };
  expect(lastStepBeforeOff(recorded)).toEqual({ app: MAIL, step: step(2, 'Send') });
  const working = { ...recorded, atWork: [{ ...work('c1', NOTES), steps: [step(1, 'New')] }, { ...work('c1', MAIL), steps: [step(1, 'Reply')] }] };
  expect(lastStepBeforeOff(working)?.step.part).toBe('Reply');
  expect(lastStepBeforeOff({ ...working, switch: EMPTY.switch })).toBeNull();
});
