import { describe, expect, it } from 'vitest';

import type { PartPlace, ScopesStand } from '@/shared/contract/tickets';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { linesOf } from '@/shared/lib/tickets/relations/listed-lines';
import type { OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';

import { addressOfOpened, openedRelation } from './opened-relation';

const cart: PartPlace = { kind: 'concept', concept: 'capabilities/cart' };
const mail: PartPlace = { kind: 'folder', folder: 'src/mail' };
const line = (from: PartPlace, to: PartPlace) => ({ from, to, changed: 7, of: 8, work: { kind: 'none' } }) as const;
const told = (standing: ScopesStand): OutsideScopeTold => ({
  kind: 'told', standing, parts: [{ place: cart, tickets: 8, lines: 1, isJudged: true }, { place: mail, tickets: 0, lines: 1, isJudged: true }], map: 'read', fewestTickets: 8, isKept: true, isMapHistoryKnown: true, calmer: [],
  basis: { days: 90, merged: 9, compared: 9, withoutScope: 0, needsMap: 0, notReadable: 0, openTickets: 0, lastMergedAt: null },
});
const group = (about: string) => ({ about, tickets: 3, lines: [] });
const keeps = { groups: [group('speed'), group('Windows')] };
const lines = told({ kind: 'lines', lines: [line(cart, mail)], weaker: [line(mail, cart)], beyond: 0 });

describe('what the address has open', () => {
  it('is a line by its two places, whatever number it has now', () => {
    const other = line({ kind: 'concept', concept: 'capabilities/pay' }, mail);
    const moved = told({ kind: 'lines', lines: [other, line(cart, mail)], weaker: [], beyond: 0 });
    const search = { line: 'capabilities/cart>src/mail/' };
    expect(openedRelation(search, lines, keeps)).toMatchObject({ kind: 'line', line: { number: 1 } });
    expect(openedRelation(search, moved, keeps)).toMatchObject({ kind: 'line', line: { number: 2 } });
    expect(openedRelation({ line: 'src/mail/>capabilities/cart' }, lines, keeps)).toMatchObject({ line: { number: null } });
  });

  it('is a line that went calmer, also where no other is left', () => {
    const calm = { ...told({ kind: 'no-line' }), calmer: [line(cart, mail)] };
    expect(openedRelation({ line: 'capabilities/cart>src/mail/' }, calm, keeps)).toMatchObject({ kind: 'line', line: { number: null } });
  });

  it('is a part, which stands also where no line does', () => {
    expect(openedRelation({ part: 'src/mail/' }, lines, keeps)).toMatchObject({ kind: 'part', part: { tickets: 0 } });
    expect(openedRelation({ part: 'capabilities/cart' }, told({ kind: 'no-line' }), keeps)).toMatchObject({ kind: 'part' });
    expect(openedRelation({ part: 'capabilities/cart' }, told({ kind: 'few', tickets: [] }), keeps), 'none is shown there').toBeNull();
  });

  it.each<[string, TicketsSearch]>([
    ['a line that is gone', { line: 'capabilities/cart>src/gone/' }],
    ['a part that is gone', { part: 'src/gone/' }],
    ['a group that was settled', { about: 'gone' }],
    ['a group that was settled, by its older address', { view: 'left-again', about: 'gone' }],
    ['nothing', {}],
  ])('is nothing for %s', (_, search) => {
    expect(openedRelation(search, lines, keeps)).toBeNull();
  });

  it('is the group that is named, and the first where only the older address of the groups is', () => {
    expect(openedRelation({ about: 'Windows' }, null, keeps)).toMatchObject({ kind: 'group', key: 'Windows' });
    expect(openedRelation({ view: 'left-again' }, lines, keeps)).toMatchObject({ kind: 'group', key: 'speed' });
    expect(openedRelation({ view: 'left-again' }, lines, { groups: [] })).toBeNull();
  });

  it('is written back as it was read', () => {
    const [first] = linesOf(lines).numbered;
    expect(openedRelation(addressOfOpened('line', first!.key), lines, keeps)).toMatchObject({ key: first!.key });
    expect(addressOfOpened('group', 'speed')).toEqual({ about: 'speed' });
  });
});
