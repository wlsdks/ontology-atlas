import { act, fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PartPlace } from '@/shared/contract/tickets';
import { linesOf } from '@/shared/lib/tickets/relations/listed-lines';
import { outsideAnswers, type Told } from '@/tests/e2e/tickets/outside-answers';
import { renderInAppRouter } from '@/tests/helpers/app-router';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import type { LensRow, LensStand } from '../model/lens-stand';
import { OutsideLens, type OutsideLensProps } from './OutsideLens';

const NOW = Date.parse('2026-12-31T09:00:00.000Z');
const answers = outsideAnswers(NOW);
const placeName = (place: PartPlace) => (place.kind === 'concept' ? place.concept.slice(place.concept.indexOf('/') + 1) : place.folder);
const { numbered, weaker } = linesOf(answers.lines as Told);
const row = (line: (typeof numbered)[number]): LensRow => ({ line, isDrawn: line.from.kind === 'concept', isToOnMap: line.to.kind === 'concept' });
const rows = numbered.map(row);
const lines = (at = 0, weakerRow: LensRow | null = null, told = answers.lines as Told): LensStand => ({ kind: 'lines', told, rows, weaker: weakerRow, chosen: weakerRow ?? rows[at]! });
const saysTold = (told: Told): LensStand => ({ kind: 'told', told });

const presses = { onChoose: vi.fn(), onPoint: vi.fn(), onAgain: vi.fn(), onAllow: vi.fn(), onClose: vi.fn() };
const PLAIN: Omit<OutsideLensProps, 'stand'> = { isStale: false, note: null, pointedKey: null, placeName, isForOneLine: false, ...presses };

async function show(first: LensStand, props: Partial<OutsideLensProps> = {}, locale: 'en' | 'ja' = 'en') {
  let become = (_stand: LensStand, _more?: Partial<OutsideLensProps>) => {};
  function Stage() {
    const [now, setNow] = useState({ stand: first, ...props });
    become = (stand, more) => act(() => setNow({ ...props, ...more, stand }));
    return <IntlProvider locale={locale} messages={{ en, ja }[locale]} timeZone="UTC"><OutsideLens {...PLAIN} {...now} /></IntlProvider>;
  }
  const view = await renderInAppRouter(<Stage />);
  return { ...view, become };
}
const panel = () => screen.getByTestId('outside-lens');
const rowAt = (at: number) => within(panel()).getAllByRole('button').filter((each) => each.hasAttribute('data-relation'))[at]!;
const status = () => screen.getAllByRole('status')[0]!.textContent;
const see = () => new URL(screen.getByTestId<HTMLAnchorElement>('outside-lens-see').href);

afterEach(() => {
  vi.useRealTimers();
  Object.values(presses).forEach((press) => press.mockReset());
});

describe('the list of lines', () => {
  it('says each line whole to a voice, what of it the map cannot draw, and the chosen one below', async () => {
    await show(lines(2));
    expect(panel().textContent).toContain('Scopes tickets often went beyondFrom 432 tickets merged in the last 90 days');
    expect(rowAt(2).getAttribute('aria-label')).toBe('3. 49 of the 62 tickets with “cart” as their scope also changed “stock-reservation”');
    expect([0, 1, 2].map((at) => rowAt(at).textContent)).toEqual(['1checkout7 of 8src/mail/not on the map', '2src/orders/8 of 10src-api/routes/order-status/scope not on the map', '3cart49 of 62stock-reservation']);
    expect(rowAt(2).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('outside-lens-sentence').textContent).toBe('49 of the 62 tickets with “cart” as their scope also changed “stock-reservation”');
    expect(Object.fromEntries(see().searchParams)).toEqual({ tab: 'relations', line: numbered[2]!.key });
  });

  it('shows in each row the ticket somebody made for it', async () => {
    const since = { kind: 'since', ticket: 'T-19', changed: 1, of: 5, untold: 0, barred: null } as const;
    const ticketed = rows.slice(0, 3).map((each, at) => (at === 1 ? each : { ...each, line: { ...each.line, work: since } }));
    await show({ kind: 'lines', told: answers.lines as Told, rows: ticketed, weaker: null, chosen: ticketed[1]! });
    expect([0, 1, 2].map((at) => rowAt(at).textContent)).toEqual(['1checkout7 of 8src/mail/not on the mapT-19', '2src/orders/8 of 10src-api/routes/order-status/scope not on the map', '3cart49 of 62stock-reservationT-19']);
  });

  it('chooses by a press, points by the pointer and the keyboard, and shows what the map points at', async () => {
    const { become } = await show(lines());
    fireEvent.click(rowAt(3));
    expect(presses.onChoose).toHaveBeenCalledWith(numbered[3]!.key);
    fireEvent.pointerEnter(rowAt(1));
    fireEvent.pointerLeave(rowAt(1));
    act(() => rowAt(4).focus());
    expect(presses.onPoint.mock.calls.flat()).toEqual([numbered[1]!.key, null, numbered[4]!.key]);
    const before = rowAt(1).className;
    become(lines(), { pointedKey: numbered[1]!.key });
    expect(rowAt(1).className).not.toBe(before);
  });

  it('takes one Tab, from which the arrows lead through all of its rows', async () => {
    await show(lines(2, row(weaker[1]!)));
    const all = () => [0, 1, 2, 3, 4, 5].map(rowAt);
    expect(all().map((each) => each.tabIndex)).toEqual([-1, -1, -1, -1, -1, 0]);
    act(() => rowAt(5).focus());
    fireEvent.keyDown(rowAt(5), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowAt(5));
    fireEvent.keyDown(rowAt(5), { key: 'Home' });
    fireEvent.keyDown(rowAt(0), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowAt(1));
    expect(all().map((each) => each.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1]);
    fireEvent.keyDown(rowAt(1), { key: 'End' });
    expect(document.activeElement).toBe(rowAt(5));
    expect(presses.onChoose).not.toHaveBeenCalled();
  });

  it('says of the chosen line what came of it, and heads a calmer one as Tickets does', async () => {
    const since = (barred: 'too-few-since' | 'calmer') => ({ kind: 'since', ticket: 'T-19', changed: 1, of: barred === 'calmer' ? 9 : 5, untold: 0, barred }) as const;
    const { become } = await show(lines());
    expect(screen.queryByTestId('outside-lens-work')).toBeNull();
    become(lines(0, { ...row(weaker[1]!), line: { ...weaker[1]!, work: since('too-few-since') } }));
    expect(screen.getByTestId('outside-lens-work').textContent).toBe('Since T-19, 1 of 5');
    expect(within(panel()).getByRole('heading', { level: 3 }).textContent).toBe('Less often');
    become(lines(0, { ...row(weaker[1]!), line: { ...weaker[1]!, work: { ...since('too-few-since'), changed: 0, of: 0, untold: 8 } } }));
    expect(screen.getByTestId('outside-lens-work').textContent).toBe('Since T-19, cannot tell of 8');
    become(lines(0, { ...row(weaker[1]!), line: { ...weaker[1]!, work: since('calmer') } }));
    expect(within(panel()).getByRole('heading', { level: 3 }).textContent).toBe('Calmer now');
  });

  it('heads the weaker line it was opened for, which has no number', async () => {
    await show(lines(0, row(weaker[1]!)));
    expect(within(panel()).getByRole('heading', { level: 3 }).textContent).toBe('Less often');
    expect(within(screen.getByTestId('outside-lens-weaker')).getByRole('button').textContent).toMatch(/^refund20 of 34/);
  });

  it.each([
    [{ kind: 'why' } as const, 'The scope is not on the map, so there is no line.'],
    [{ kind: 'sameDisc', disc: 'Order' } as const, 'Both are inside “Order” on the map now. Zoom in to see the line.'],
    [{ kind: 'folded', end: 'cart', disc: 'Order' } as const, '“cart” is inside “Order” on the map now.'],
  ])('says why the map shows less, under the press: %o', async (note, said) => {
    await show(lines(), { note });
    expect(screen.getByTestId('outside-lens-note').textContent).toBe(said);
  });

  it('counts out what it left aside, in the grammar of the language', async () => {
    const told = { ...(answers.lines as Told), isKept: false };
    await show(lines(0, null, told), {}, 'ja');
    fireEvent.click(screen.getByTestId('outside-lens-how'));
    const how = panel().textContent!;
    expect(how).toContain(`${ja.tickets.relations.counts}${ja.topology.outside.order}`);
    expect(how).toContain('34');
    expect(how).toContain(ja.tickets.relations.notKept);
  });

  it('says beside an old answer that the last reading failed', async () => {
    await show(lines(), { isStale: true });
    expect(panel().textContent).toContain('The tickets could not be read just now. These are from before.');
  });
});

describe('where there is no line', () => {
  it.each<[string, LensStand, string[], string | null]>([
    ['few', saysTold(answers.few), ['Changed outside the scope', '5 tickets were merged in the last 90 days.', 'Once 8 tickets have the same place as their scope, Atlas shows whether other places often changed too. “order-cancel” has the most so far: 4.'], '?tab=relations'],
    ['no line', saysTold(answers['no-line']), ['From 432 tickets', 'No place outside a scope changed especially often'], null],
    ['too many without a scope', saysTold(answers['too-many-without-scope']), ['200 of 420 merged tickets have no scope to compare with', 'Too many are missing to tell'], null],
    ['none merged', saysTold(answers['none-merged']), ['Merge a ticket, and', '9 tickets are open'], null],
    ['none lately', saysTold(answers['none-lately']), ['No ticket was merged in the last 90 days', 'The last one was merged on August 2, 2026'], null],
    ['no repository', { kind: 'unread', why: 'no-repository' }, ['There is no place for tickets in this folder'], null],
    ['a folder that is gone', { kind: 'folder-gone', project: 'Shop' }, ['The tickets could not be read', 'The code folder connected to Shop is not where it was.'], null],
  ])('says so: %s', async (_, stand, said, address) => {
    await show(stand);
    for (const words of said) expect(panel().textContent).toContain(words);
    const link = screen.queryByTestId('outside-lens-see');
    expect(link && see().search).toBe(address);
    expect(screen.queryByTestId('outside-lens-again')).toBeNull();
  });

  it('offers the one press that helps', async () => {
    const { become } = await show({ kind: 'unread', why: 'not-granted' });
    fireEvent.click(screen.getByTestId('outside-lens-allow'));
    expect(presses.onAllow).toHaveBeenCalledTimes(1);
    become({ kind: 'unread', why: 'unreadable' });
    fireEvent.click(screen.getByTestId('outside-lens-again'));
    become({ kind: 'map-unread', told: answers.lines as Told });
    expect(panel().textContent).toContain('The map could not be read, so no lines can be drawn.');
    fireEvent.click(screen.getByTestId('outside-lens-again'));
    expect(presses.onAgain).toHaveBeenCalledTimes(2);
  });
});

describe('while the tickets are read', () => {
  const reading = (read = 0, of = 0): LensStand => ({ kind: 'reading', progress: { read, of } });
  const says = () => screen.queryByTestId('outside-lens-says')?.textContent ?? null;
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('says nothing of a short reading, and keeps what it said long enough to be read', async () => {
    const { become } = await show(reading(1_200, 30_000));
    expect(says()).toBeNull();
    become(lines());
    await pass(300);
    expect(panel().dataset.stand).toBe('lines');
    become(reading(1_200, 30_000));
    await pass(210);
    expect(says()).toBe('Reading the tickets1,200 of 30,000');
    become(lines());
    expect(panel().dataset.stand).toBe('reading');
    await pass(410);
    expect(panel().dataset.stand).toBe('lines');
  });

  it('names Git once the tickets are read, and gives no figure before they are counted', async () => {
    const { become } = await show(reading(9, 9));
    await pass(210);
    expect(says()).toBe('Asking Git what each ticket changed');
    become(reading());
    expect(says()).toBe('Reading the tickets');
  });
});

describe('the focus and the voice', () => {
  it('leads to the panel, or to the row the lens was opened for once it is there', async () => {
    const { become, unmount } = await show(lines());
    expect(document.activeElement).toBe(panel());
    expect(status()).toBe('Scopes tickets often went beyond, From 432 tickets merged in the last 90 days');
    become(lines(3));
    expect(status()).toBe('7 of the 10 tickets with src/orders/ as their scope also changed scripts/exports/');
    unmount();
    const later = await show({ kind: 'reading', progress: null }, { isForOneLine: true });
    expect(document.activeElement).toBe(document.body);
    later.become(lines(2), { isForOneLine: true });
    expect(document.activeElement).toBe(rowAt(2));
  });

  it('leaves a person who went elsewhere meanwhile where they are', async () => {
    const { become } = await show({ kind: 'reading', progress: null }, { isForOneLine: true });
    const elsewhere = document.body.appendChild(document.createElement('input'));
    fireEvent.pointerDown(elsewhere);
    elsewhere.focus();
    become(lines(2), { isForOneLine: true });
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('takes the focus from the title, which the app gives it on a new screen that is slow to fill', async () => {
    const { become } = await show({ kind: 'reading', progress: null }, { isForOneLine: true });
    const title = document.body.appendChild(document.createElement('h1'));
    title.tabIndex = -1;
    title.focus();
    become(lines(2), { isForOneLine: true });
    expect(document.activeElement).toBe(rowAt(2));
    title.remove();
  });
});
