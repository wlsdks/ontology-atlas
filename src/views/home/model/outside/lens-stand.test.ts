import { describe, expect, it } from 'vitest';

import type { PartPlace, ScopeLine, ScopesStand } from '@/shared/contract/tickets';
import type { OutsideScope, OutsideScopeTold } from '@/shared/lib/tickets/use-tickets-outside-scope';

import { choiceOf, NO_CHOICE, otherStand, placedLines, placedRow } from './lens-stand';
import { lineOnDisc, standNote } from './stand-note';

const concept = (slug: string): PartPlace => ({ kind: 'concept', concept: `capabilities/${slug}` });
const folder = (path: string): PartPlace => ({ kind: 'folder', folder: path });
const line = (from: PartPlace, to: PartPlace): ScopeLine => ({ from, to, changed: 7, of: 8, work: { kind: 'none' } });
const nodes = new Map(['cart', 'checkout', 'coupon'].map((slug) => [`capabilities/${slug}`, { id: `capability:${slug}` }]));
const MAP = { openId: 1, revision: 1, look: 0 };
const told = (standing: ScopesStand, map: OutsideScopeTold['map'] = 'read'): OutsideScopeTold => ({
  kind: 'told', standing, calmer: [], parts: [], map, fewestTickets: 8, isKept: true, isMapHistoryKnown: true,
  basis: { days: 90, merged: 9, compared: 9, withoutScope: 0, needsMap: 0, notReadable: 0, openTickets: 0, lastMergedAt: null },
});
const last = (standing: ScopesStand, by: Partial<NonNullable<OutsideScope['last']>> = {}) => ({ told: told(standing), map: MAP, isMapUnread: false, ...by });

const LINES = [line(folder('src/orders'), concept('cart')), line(concept('cart'), concept('checkout')), line(concept('cart'), folder('src/mail')), line(concept('gone'), concept('cart'))];
const WEAKER = [line(concept('coupon'), concept('cart')), line(concept('checkout'), folder('src/mail'))];
const answer = last({ kind: 'lines', lines: LINES, weaker: WEAKER, beyond: 0 });
const placed = placedLines(answer, nodes)!;
const keyAt = (at: number) => placed.rows[at]!.line.key;

it('can be opened for a line with a ticket and for a calmer one, which stand under no number', () => {
  const since = (barred: 'too-few-since' | 'calmer') => ({ kind: 'since', ticket: 'T-9', changed: 1, of: 4, untold: 0, barred }) as const;
  const [settling, weak] = WEAKER.map((each, at) => (at === 0 ? { ...each, work: since('too-few-since') } : each));
  const calmer = { ...line(concept('coupon'), concept('checkout')), work: since('calmer') };
  const { told: lines } = last({ kind: 'lines', lines: LINES, weaker: [weak!, settling!], beyond: 0 });
  const all = placedLines({ ...answer, told: { ...lines, calmer: [calmer] } }, nodes)!;
  expect(all.weaker.map(({ work }) => work)).toEqual([settling!.work, weak!.work, calmer.work]);
  const key = all.weaker[2]!.key;
  expect(choiceOf(all, key, NO_CHOICE)).toEqual({ chosen: key, weaker: key });
});

describe('what the map draws of the lines', () => {
  it('begins a line only at a concept it has, keeps the numbers of the answer, and ends one that leads elsewhere short', () => {
    expect(placed.rows.map(({ mapLine }) => mapLine)).toEqual([
      null,
      { from: 'capability:cart', to: 'capability:checkout', number: 2 },
      { from: 'capability:cart', to: null, number: 3 },
      null,
    ]);
    expect(placed.rows.map(({ isDrawn, isToOnMap }) => [isDrawn, isToOnMap])).toEqual([[false, true], [true, true], [true, false], [false, true]]);
  });

  it('is nothing for an answer that was read without a map', () => {
    for (const by of [{ map: null }, { isMapUnread: true }, { told: told({ kind: 'lines', lines: LINES, weaker: [], beyond: 0 }, 'unread') }]) {
      expect(placedLines({ ...answer, ...by }, nodes)).toBeNull();
      expect(otherStand({ last: { ...answer, ...by }, unread: null, progress: null }, null).kind).toBe('map-unread');
    }
    expect(otherStand({ last: last({ kind: 'few', tickets: [] }, { map: null }), unread: null, progress: null }, null).kind, 'few tickets are few without a map too').toBe('told');
  });
});

describe('the line that is chosen', () => {
  const gone = placedLines(last({ kind: 'lines', lines: LINES.slice(1), weaker: [LINES[0]!], beyond: 0 }), nodes)!;

  it('is the first the map can draw, or the first of all where it can draw none', () => {
    expect(choiceOf(placed, null, NO_CHOICE)).toEqual({ chosen: keyAt(1), weaker: null });
    expect(choiceOf(placedLines(answer, new Map())!, null, NO_CHOICE).chosen).toBe(keyAt(0));
  });

  it('is the one the address names, and stays by its two places through a new answer', () => {
    expect(choiceOf(placed, keyAt(2), NO_CHOICE).chosen).toBe(keyAt(2));
    expect(choiceOf(gone, null, { chosen: keyAt(2), weaker: null }).chosen).toBe(keyAt(2));
    expect(choiceOf(gone, null, { chosen: keyAt(0), weaker: null }), 'it is a weaker one now').toEqual({ chosen: keyAt(0), weaker: keyAt(0) });
    expect(choiceOf(placed, 'capabilities/a>capabilities/b', { chosen: 'gone>gone', weaker: null }).chosen).toBe(keyAt(1));
  });

  it('keeps the row of a weaker line while another is chosen', () => {
    const weaker = placed.weaker[1]!.key;
    const opened = choiceOf(placed, weaker, NO_CHOICE);
    expect(opened).toEqual({ chosen: weaker, weaker });
    expect(choiceOf(placed, keyAt(2), opened)).toEqual({ chosen: keyAt(2), weaker });
  });
});

describe('why the chosen line is not seen as it is said', () => {
  const both = placed.rows[1]!;
  const stands = (from: string, to?: string) => new Map([['capability:cart', from], ...(to ? [['capability:checkout', to] as const] : [])]);

  it('says one thing: no line, both in one disc, or the end that is inside another', () => {
    expect(standNote(placed.rows[0]!, new Map())).toEqual({ kind: 'why' });
    expect(standNote(both, stands('domain:order', 'domain:order'))).toEqual({ kind: 'sameDisc', disc: 'domain:order' });
    expect(standNote(both, stands('domain:order', 'domain:pay'))).toEqual({ kind: 'folded', end: 'from', disc: 'domain:order' });
    expect(standNote(both, stands('capability:cart', 'domain:pay'))).toEqual({ kind: 'folded', end: 'to', disc: 'domain:pay' });
  });

  it('says nothing while each stands on its own, or before the map told', () => {
    expect(standNote(both, stands('capability:cart', 'capability:checkout'))).toBeNull();
    expect(standNote(both, new Map())).toBeNull();
    expect(standNote(placed.rows[2]!, stands('capability:cart'))).toBeNull();
  });
});

describe('a press on a disc', () => {
  const rows = [...placed.rows, placedRow(placed.weaker[0]!, nodes)];

  it('chooses the first line that ends there, also where the disc holds the end', () => {
    expect(lineOnDisc(rows, keyAt(2), 'capability:checkout', new Map())).toBe(keyAt(1));
    expect(lineOnDisc(rows, keyAt(1), 'domain:sale', new Map([['capability:coupon', 'domain:sale']]))).toBe(placed.weaker[0]!.key);
  });

  it('is the map\'s own where one of its lines is chosen, or none ends there', () => {
    expect(lineOnDisc(rows, keyAt(2), 'capability:cart', new Map())).toBeNull();
    expect(lineOnDisc(rows, keyAt(1), 'capability:other', new Map())).toBeNull();
  });
});
