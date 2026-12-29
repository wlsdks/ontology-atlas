import { describe, expect, it } from 'vitest';

import type { DoneWhen } from '@/shared/contract/tickets';

import { ticketParts } from './ticket-parts';
import { conceptPlace, fileAt, openedOf, outsideAt } from './ticket.fixture';

const paths = (files: readonly { path: string }[] | null) => files?.map(({ path }) => path) ?? null;
const done = (text: string, patch: Partial<DoneWhen> = {}): DoneWhen => ({ text, met: 'not-checked', how: null, by: null, checkedAt: null, changedSince: null, earlier: [], ...patch });

describe('ticketParts', () => {
  const ticket = openedOf({
    mayChange: [conceptPlace('menu'), conceptPlace('settings')],
    widened: [{ by: null, widenedAt: '2026-12-28T14:05:00.000Z', why: 'counts the menu width too', places: [conceptPlace('chat')] }],
    changes: {
      kind: 'read',
      total: 4,
      outside: 1,
      places: [
        { of: { kind: 'scope', place: conceptPlace('menu') }, files: [fileAt('menu/a.ts'), fileAt('menu/b.ts')] },
        { of: { kind: 'scope', place: conceptPlace('settings') }, files: [] },
        { of: { kind: 'scope', place: conceptPlace('chat') }, files: [fileAt('chat/a.ts')] },
        { of: { kind: 'outside', place: outsideAt('map') }, files: [fileAt('map/a.ts')] },
      ],
    },
  });

  it('stands each place set at the start, added later or never named beside the files that changed there', () => {
    const { places, outside } = ticketParts(ticket);
    expect(places.map(({ files, added }) => [paths(files), added?.why ?? null])).toEqual([[['menu/a.ts', 'menu/b.ts'], null], [[], null], [['chat/a.ts'], 'counts the menu width too']]);
    expect(outside.map(({ place, files }) => [place, paths(files)])).toEqual([[outsideAt('map'), ['map/a.ts']]]);
  });

  it('counts every changed file once, whatever its place is called and however often it was named', () => {
    const { changes } = ticket;
    if (changes.kind !== 'read') throw new Error('planted as read');
    for (const patch of [{}, { mayChange: [] }, { mayChange: [], widened: [] }, { mayChange: [conceptPlace('menu'), conceptPlace('menu'), conceptPlace('chat')] }, { changes: { ...changes, outside: null } }]) {
      const { places, outside } = ticketParts({ ...ticket, ...patch });
      const drawn = [...places, ...outside].flatMap(({ files }) => paths(files) ?? []);
      expect(drawn.toSorted()).toEqual(['chat/a.ts', 'map/a.ts', 'menu/a.ts', 'menu/b.ts']);
    }
  });

  it('says nothing of the changes where Git could not', () => {
    const { places, outside } = ticketParts({ ...ticket, changes: { kind: 'not-read', why: 'gone' } });
    expect(places.map(({ files }) => files)).toEqual([null, null, null]);
    expect(outside).toEqual([]);
  });

  it('tells a result nobody wrote from one not checked, and a bare word from one that says how', () => {
    const checkedAt = '2026-12-28T14:52:00.000Z';
    const doneWhen = [done('open'), done('unseen', { checkedAt }), done('bare', { met: 'met', checkedAt }), done('shown', { met: 'met', how: '52px', checkedAt: '2026-12-28T14:50:00.000Z' }), done('failed', { met: 'not-met', how: 'too wide', checkedAt })];
    const { conditions } = ticketParts(openedOf({ doneWhen }));
    expect(conditions.map(({ text, result }) => `${text}: ${result}`)).toEqual(['open: open', 'unseen: not-checked', 'bare: said-met', 'shown: met', 'failed: not-met']);
  });
});
