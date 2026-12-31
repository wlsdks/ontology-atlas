import { describe, expect, it } from 'vitest';

import type { AgentTold, WhatCame } from '@/shared/contract/task-asks';

import { early, endOf, none, notSaid, reportOf, RESTED, told } from './came.fixture';
import { countOf, headOf, isUnread, laterEndOf, qualifiersOf, rowCameOf, sectionsOf } from './what-came';

const AT_MS = Date.parse('2026-12-26T10:00:00.000Z');
const words: AgentTold = { kind: 'words', text: 'I changed the login.', whole: 'yes' };
const nothing: AgentTold = { kind: 'nothing' };
const report = (patch = {}): AgentTold => ({ kind: 'report', report: reportOf(patch) });
const cut = report({ whole: 'no' });
const stillRuns: WhatCame['how'] = { kind: 'at-rest', stillRuns: 'maybe' };

describe('the head and what qualifies it', () => {
  it.each<[string, Partial<WhatCame>, 'yes' | 'no', string, string[]]>([
    ['a report', {}, 'yes', 'finished', []],
    ['a cut report', { told: cut }, 'yes', 'finished', ['cut']],
    ['something left running', { how: stillRuns }, 'yes', 'finished', ['may-still-run']],
    ['words where a report was asked for', { told: words }, 'yes', 'finished', []],
    ['words where none was', { told: words }, 'no', 'finished', []],
    ['nothing said', { told: nothing }, 'yes', 'finished', ['words-not-heard']],
    ['nothing said nor asked', { told: nothing }, 'no', 'finished', []],
    ['a report it worked on after', { since: 'went-on' }, 'yes', 'worked-on', ['went-on']],
    ['the same where nobody asked for a report', { since: 'went-on' }, 'no', 'worked-on', ['went-on']],
    ['all three at once, in their order', { since: 'went-on', told: cut, how: stillRuns }, 'yes', 'worked-on', ['went-on', 'cut', 'may-still-run']],
    ['a stop by the person', { how: early('by-the-person'), told: nothing }, 'yes', 'stopped', ['stopped-early']],
    ['a failure', { how: early('failed'), told: words }, 'yes', 'failed', ['not-finished']],
    ['a failure where no report was asked for', { how: early('failed'), told: words }, 'no', 'failed', []],
    ['a failure behind a whole report', { how: early('failed') }, 'yes', 'failed', []],
    ['an agent that was closed', { how: early('agent-left'), told: nothing }, 'yes', 'left', ['not-finished']],
    ['an end nobody heard', { how: early('not-heard'), told: nothing }, 'yes', 'not-heard', ['not-heard']],
    ['the same where no report was asked for', { how: early('not-heard'), told: nothing }, 'no', 'not-heard', ['not-heard']],
  ])('%s', (_, patch, asked, head, lines) => {
    const { came } = endOf(patch);
    expect(headOf(came).is).toBe(head);
    expect(qualifiersOf(came, asked)).toEqual(lines);
  });

  it('gives an end nobody heard no time, since only its beginning is known', () => {
    expect(headOf(endOf({ how: early('not-heard') }).came).atMs).toBeNull();
    expect(headOf(endOf().came).atMs).toBe(AT_MS);
  });
});

describe('the sections', () => {
  it('stand by what the person needs first, and Did leaves where it was not said', () => {
    expect(sectionsOf(reportOf()).map(({ name }) => name)).toEqual(['leftOut', 'notChecked', 'decided', 'did']);
    expect(sectionsOf(reportOf({ did: notSaid, leftOut: notSaid })).map(({ name }) => name)).toEqual(['leftOut', 'notChecked', 'decided']);
  });

  it('are counted only in a report that is whole', () => {
    expect(countOf(told('a', 'b'), { whole: 'yes' })).toBe(2);
    expect(countOf(told('a', 'b'), { whole: 'no' })).toBeNull();
    expect(countOf(none, { whole: 'yes' })).toBeNull();
  });
});

describe('the row', () => {
  const rowOf = (patch: Partial<WhatCame>, asked: 'yes' | 'no' = 'yes', isOver = false) => rowCameOf(endOf(patch, asked), isOver);

  it('tells said none and not said apart', () => {
    expect(rowOf({ told: report({ leftOut: none, notChecked: none }) })?.says).toEqual({ is: 'report', leftOut: { is: 'none' }, notChecked: { is: 'none' } });
    expect(rowOf({ told: report({ leftOut: none, notChecked: notSaid }) })?.says).toEqual({ is: 'report', leftOut: { is: 'none' }, notChecked: { is: 'not-said' } });
  });

  it('has no count of a report that was cut', () => {
    expect(rowOf({ told: cut })?.says).toEqual({ is: 'report', leftOut: { is: 'told', count: null }, notChecked: { is: 'told', count: null } });
  });

  it.each<[string, Partial<WhatCame>, object]>([
    ['at rest without a report', { told: words }, { glyph: 'done', says: { is: 'finished-at', atMs: AT_MS }, ageOfMs: null }],
    ['failed', { how: early('failed'), told: words }, { glyph: 'stopped', says: { is: 'failed' }, ageOfMs: AT_MS }],
    ['closed', { how: early('agent-left'), told: nothing }, { glyph: 'stopped', says: { is: 'left' }, ageOfMs: AT_MS }],
    ['not heard', { how: early('not-heard'), told: nothing }, { glyph: 'idle', says: { is: 'not-heard' }, ageOfMs: null }],
  ])('%s reads as its own thing', (_, patch, row) => expect(rowOf(patch)).toEqual({ isUnread: true, ...row }));

  it('says nothing of a report nobody asked for, and stays unread', () => {
    expect(rowOf({ told: words }, 'no')).toEqual({ isUnread: true, glyph: 'done', says: null, ageOfMs: null });
    expect(rowOf({ told: words, how: early('failed') }, 'no')?.says).toEqual({ is: 'failed-at', atMs: AT_MS });
  });

  it('is quiet once it was read or put away, and tells when it ended only where no agent is left to tell it', () => {
    for (const settled of ['read', 'put-away'] as const) {
      expect(rowOf({ settled })).toEqual({ isUnread: false, glyph: null, says: null, ageOfMs: null });
      expect(rowOf({ settled }, 'yes', true)).toEqual({ isUnread: false, glyph: 'done', says: { is: 'finished-at', atMs: AT_MS }, ageOfMs: null });
    }
  });

  it('stays a failure once it was read, whether or not its agent is still there', () => {
    for (const isOver of [true, false]) expect(rowOf({ how: early('failed'), settled: 'read' }, 'yes', isOver)).toEqual({ isUnread: false, glyph: 'stopped', says: { is: 'failed-at', atMs: AT_MS }, ageOfMs: null });
  });

  const later = (how: WhatCame['how']) => ({ since: 'went-on', lastEnded: { at: '2026-12-26T10:06:00.000Z', how } }) as const;
  const LATER_MS = Date.parse('2026-12-26T10:06:00.000Z');

  it.each<[string, WhatCame['how'], object, object | null, object]>([
    ['finished', RESTED, { is: 'finished', atMs: LATER_MS }, null, { glyph: 'done', says: { is: 'finished-at', atMs: LATER_MS }, ageOfMs: null }],
    ['was stopped by the person', early('by-the-person'), { is: 'stopped', atMs: LATER_MS }, { glyph: 'stopped', says: { is: 'stopped-at', atMs: LATER_MS }, ageOfMs: null }, {}],
    ['failed', early('failed'), { is: 'failed', atMs: LATER_MS }, { glyph: 'stopped', says: { is: 'failed-at', atMs: LATER_MS }, ageOfMs: null }, {}],
    ['was closed', early('agent-left'), { is: 'left', atMs: LATER_MS }, { glyph: 'stopped', says: { is: 'left' }, ageOfMs: LATER_MS }, {}],
    ['was not heard', early('not-heard'), { is: 'not-heard', atMs: null }, { glyph: 'idle', says: { is: 'not-heard' }, ageOfMs: null }, {}],
  ])('says how a later turn behind the report %s', (_, how, head, whileThere, over) => {
    expect(laterEndOf(endOf(later(how)).came)).toEqual(head);
    expect(rowOf(later(how))).toEqual(whileThere && { isUnread: false, ...whileThere });
    expect(rowOf(later(how), 'yes', true)).toEqual({ isUnread: false, ...whileThere, ...over });
  });

  it('is never unread where the person stopped it, nor behind an agent that went on', () => {
    expect(isUnread(endOf({ how: early('by-the-person') }).came)).toBe(false);
    expect(isUnread(endOf({ since: 'went-on' }).came)).toBe(false);
    expect(rowOf({ how: early('by-the-person') })).toMatchObject({ isUnread: false, glyph: 'stopped', says: { is: 'stopped-at' } });
    expect(rowOf({ since: 'went-on' }, 'yes', true)).toBeNull();
    expect(laterEndOf(endOf({ since: 'went-on' }).came)).toBeNull();
    expect(isUnread(endOf({ how: RESTED }).came)).toBe(true);
  });
});
