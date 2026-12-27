import { expect, it } from 'vitest';

import type { HandRecord, PickRow } from '../contract';
import type { HandState } from './fold-hand-state';
import { handStandingOf, macosNoticeOf, usedAppsOf } from './hand-standing';

const NOTES = { id: 'com.apple.Notes', name: 'Notes' };
const MAIL = { id: 'com.apple.mail', name: 'Mail' };
const record = (app: typeof NOTES, kind: 'cannot-tell' | 'permission-off', startedAt = '2026-12-27T10:00:00.000Z') => ({ app, ending: { kind }, startedAt, tookMs: 1500 }) as HandRecord;
const state = (more: Partial<HandState>) => ({ switch: { isOn: true, isKept: true, stopped: null }, permission: 'unknown', picks: [], records: [], ...more }) as HandState;

it('says that macOS is still to be set up with nothing picked, and knows an earlier use from none', () => {
  expect(macosNoticeOf(state({}))).toBe('setUp');
  expect(macosNoticeOf(state({ permission: 'off' }))).toBe('setUp');
  const used = [record(NOTES, 'cannot-tell')];
  expect(macosNoticeOf(state({ records: used }))).toBe('unchecked');
  expect(macosNoticeOf(state({ permission: 'off', records: used }))).toBe('gone');
  expect(macosNoticeOf(state({ records: [...used, record(NOTES, 'permission-off')] }))).toBe('setUp');
  expect(macosNoticeOf(state({ permission: 'allowed' }))).toBeNull();
  expect(macosNoticeOf(state({ permission: 'allowed', picks: [{ ...NOTES, permission: 'this-app-not', last: null } as PickRow] }))).toBe('missing');
});

it('names the hand off before anything else, and ready only once macOS has said yes', () => {
  expect(handStandingOf(state({ permission: 'allowed', switch: { isOn: false, isKept: true, stopped: null } }))).toBe('off');
  expect(handStandingOf(state({ permission: 'allowed' }))).toBe('ready');
  expect(handStandingOf(state({ permission: 'off' }))).toBe('notSetUp');
  expect(handStandingOf(state({ records: [record(NOTES, 'cannot-tell')] }))).toBe('unchecked');
});

it('lists each used app once with the end of its last turn, the newest first', () => {
  const records = [record(NOTES, 'cannot-tell'), record(MAIL, 'cannot-tell'), record(NOTES, 'permission-off', '2026-12-27T11:00:00.000Z')];
  expect(usedAppsOf({ records })).toEqual([
    { app: NOTES, last: { ending: 'permission-off', endedAt: '2026-12-27T11:00:01.500Z' } },
    { app: MAIL, last: { ending: 'cannot-tell', endedAt: '2026-12-27T10:00:01.500Z' } },
  ]);
});
